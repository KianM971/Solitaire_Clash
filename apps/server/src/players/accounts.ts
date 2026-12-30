import { ErrorCode, logger, ServerError } from "@colyseus/core";
import type { ErrorReason, PlayerProfile } from "@solitaire-clash/shared";
import { withLimit, withRetries } from "../match/retry.ts";
import type { LoginCheck } from "./login.ts";

/** Who is who: checks logins and deletes users. In production that is Supabase Auth. */
export interface AuthProvider {
  readonly checkToken: LoginCheck;
  /**
   * Deletes the user, and with them everything that belongs to them. A user who is already gone is
   * no error. Rejects if it did not work or nobody knows.
   */
  deleteUser(playerId: string): Promise<void>;
}

export interface StoredProfile {
  readonly displayName: string;
  /** False once the player has used their one name change. */
  readonly canChangeName: boolean;
}

/** Where profiles are kept. A lost connection rejects with an error that `isTemporary` recognizes. */
export interface ProfileStore {
  /** Null if the account was deleted. */
  find(playerId: string): Promise<StoredProfile | null>;
  /**
   * The same, but creates the profile and its wallet if this is the player's first login. Any number
   * of calls at once give one profile.
   */
  findOrCreate(playerId: string): Promise<StoredProfile | null>;
  /**
   * Uses the player's one name change, in one atomic step. True also if this already is the name,
   * which uses nothing up. False if the change is used up. Rejects if there is no such player.
   */
  changeName(playerId: string, displayName: string): Promise<boolean>;
}

export interface PlayerIdentity {
  readonly playerId: string;
  readonly displayName: string;
  /** For example "Grandmaster". */
  readonly title: string | null;
  /** As the login token says. A guest who adds a way to sign in gets a new token. */
  readonly isGuest: boolean;
}

/** What a room does when something happens to the account of a player in it. */
export interface PlayerRoom {
  /** Anything that starts from now on uses the new name. */
  onNameChange(displayName: string): void;
  /**
   * The account is about to be deleted. Takes the player out of everything at once, for good.
   * Resolves when what they played is saved, and never rejects.
   */
  leaveMatches(): Promise<void>;
  /** The account is gone. */
  onDeleted(): void;
}

export interface AccountsOptions {
  readonly auth: AuthProvider;
  readonly profiles: ProfileStore;
  /**
   * How long a player waits for the database until they are refused. The default leaves time for a
   * second attempt after a connection that went silent, which `createDatabase` drops after 5 s.
   */
  readonly databaseWaitMs?: number;
  /** How long a deletion waits until the player's last match is saved. */
  readonly saveWaitMs?: number;
}

/**
 * The players' accounts. Every way into a room goes through `logIn` and then `enter`, so everyone
 * in a room has a profile. Works inside one server process only, like the matches.
 */
export class Accounts {
  readonly #auth: AuthProvider;
  readonly #profiles: ProfileStore;
  readonly #databaseWaitMs: number;
  readonly #saveWaitMs: number;
  /** The rooms of each player. */
  readonly #rooms = new Map<string, Set<PlayerRoom>>();
  /** Nobody can enter while their account is being deleted. */
  readonly #deletions = new Map<string, Promise<void>>();
  /**
   * Accounts deleted since the server started. The database refuses them too. This is for a player
   * whose login was checked just before the deletion and who enters after it.
   */
  readonly #deleted = new Set<string>();

  constructor({ auth, profiles, databaseWaitMs = 8_000, saveWaitMs = 10_000 }: AccountsOptions) {
    this.#auth = auth;
    this.#profiles = profiles;
    this.#databaseWaitMs = databaseWaitMs;
    this.#saveWaitMs = saveWaitMs;
  }

  /**
   * Who sent this token. Creates the profile on the first login. Null if the token is not valid, or
   * its account was deleted. Rejects if that cannot be checked right now.
   */
  async logIn(token: string): Promise<PlayerIdentity | null> {
    const login = await this.#auth.checkToken(token);
    if (!login.ok) {
      if (login.reason === "keysUnavailable") throw new Error("Could not load the signing keys");
      return null;
    }
    const { playerId, isGuest } = login;
    this.#checkOpen(playerId);
    const profile = await this.#soon(() => this.#profiles.findOrCreate(playerId));
    if (profile === null) {
      // Normal now and then. If it happens to everyone, the database is from another project.
      logger.warn("A valid login was refused, because the database has no such user");
      return null;
    }
    return { playerId, displayName: profile.displayName, title: null, isGuest };
  }

  /**
   * Call this when a player joins a room, because the account may have been deleted since the login.
   * Throws the refusal in that case. Returns what to call when the room has nothing more to do for
   * the player.
   */
  enter(playerId: string, room: PlayerRoom): () => void {
    this.#checkOpen(playerId);
    const rooms = this.#rooms.get(playerId) ?? new Set();
    this.#rooms.set(playerId, rooms.add(room));
    return () => {
      rooms.delete(room);
      if (rooms.size === 0 && this.#rooms.get(playerId) === rooms) this.#rooms.delete(playerId);
    };
  }

  async getProfile({ playerId, isGuest }: PlayerIdentity): Promise<PlayerProfile> {
    const profile = await this.#profiles.find(playerId);
    if (profile === null) throw new Error("This account does not exist any more");
    return { playerId, ...profile, isGuest };
  }

  /** `displayName` comes from `parsePlayerName`. False if the one change is used up. */
  async changeName(playerId: string, displayName: string): Promise<boolean> {
    if (!(await this.#profiles.changeName(playerId, displayName))) return false;
    // Also if it was the name already: the rooms missed it if only the last answer got lost.
    for (const room of this.#roomsOf(playerId)) room.onNameChange(displayName);
    return true;
  }

  /**
   * Deletes the account. Rejects if that did not work, and the player can then go on as before or
   * try again. Calling it twice does no harm.
   */
  deleteAccount(playerId: string): Promise<void> {
    if (this.#deleted.has(playerId)) return Promise.resolve();
    const running = this.#deletions.get(playerId);
    if (running !== undefined) return running;
    const deletion = this.#delete(playerId).finally(() => this.#deletions.delete(playerId));
    this.#deletions.set(playerId, deletion);
    return deletion;
  }

  async #delete(playerId: string): Promise<void> {
    await null; // So that `#deletions` keeps the player out before anything else happens.
    try {
      const leaving = this.#roomsOf(playerId).map((room) => room.leaveMatches());
      await withLimit(Promise.all(leaving), this.#saveWaitMs);
    } catch {
      // The database keeps matches without the player's name, so they can still be saved later.
      logger.warn("Deleting an account although its last match is not saved yet");
    }

    let problem: unknown = new Error("The user was deleted, but the profile is still there");
    try {
      await this.#auth.deleteUser(playerId);
    } catch (error) {
      problem = error;
    }
    // Only the database knows. The answer may have been lost, or have come from another project.
    if ((await this.#soon(() => this.#profiles.find(playerId))) !== null) throw problem;

    this.#deleted.add(playerId);
    for (const room of this.#roomsOf(playerId)) room.onDeleted();
  }

  #roomsOf(playerId: string): PlayerRoom[] {
    return [...(this.#rooms.get(playerId) ?? [])];
  }

  #checkOpen(playerId: string): void {
    if (this.#deleted.has(playerId)) throw refusal(ErrorCode.AUTH_FAILED, "unauthorized");
    // It may still fail, so the login is not said to be bad.
    if (this.#deletions.has(playerId)) throw refusal(ErrorCode.APPLICATION_ERROR, "internal");
  }

  /** Tries again after a lost connection, but not for long. */
  #soon<T>(work: () => Promise<T>): Promise<T> {
    const givesUpAt = Date.now() + this.#databaseWaitMs;
    return withLimit(withRetries(work, { givesUpAt: () => givesUpAt }), this.#databaseWaitMs);
  }
}

/** The login check of a room, for its `onAuth`. Refuses everyone whose login is not proven. */
export async function checkLogin(
  accounts: Accounts,
  token: string | undefined,
): Promise<PlayerIdentity> {
  let identity: PlayerIdentity | null = null;
  try {
    if (token !== undefined) identity = await accounts.logIn(token);
  } catch (error) {
    if (error instanceof ServerError) throw error;
    logger.error("Login check failed", error);
    // Not "unauthorized": the login may be fine, and the app must not throw it away.
    throw refusal(ErrorCode.APPLICATION_ERROR, "internal");
  }
  if (identity === null) throw refusal(ErrorCode.AUTH_FAILED, "unauthorized");
  return identity;
}

/** Refuses a player who wants to join. The app gets the reason as the error's `message`. */
export function refusal(code: number, reason: ErrorReason): ServerError {
  return new ServerError(code, reason);
}
