import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { type Client, CloseCode, ErrorCode, logger, Room, ServerError } from "@colyseus/core";
import {
  createDeal,
  DEAL_TRANSFORMS,
  type DealTransform,
  type PlayerInfo,
  type ServerMessages,
} from "@solitaire-clash/shared";
import type { MatchConfig } from "./config.ts";
import { Match } from "./match.ts";
import type { Deal, MatchServices, PlayerIdentity } from "./services.ts";

interface Player {
  readonly sessionId: string;
  readonly info: PlayerInfo;
  /** The player who created the match and shares the invite. */
  readonly isHost: boolean;
  connected: boolean;
}

/**
 * The room for a 1v1 between friends. One player creates it, and the room ID is the secret invite
 * code for the other.
 *
 * The room has no synchronized state: everything goes through the messages in /packages/shared.
 * Colyseus answers a `room.request()` with the handler's return value, so handlers return nothing.
 */
export function createFriendMatchRoom(services: MatchServices, config: MatchConfig) {
  return class FriendMatchRoom extends Room {
    readonly #players = new Map<string, Player>();
    #match: Match | null = null;
    #resultSent = false;
    #deal: Deal | null = null;
    #takingDeal = false;
    #closing = false;
    /** Waiting, playing and finished each have one deadline, and only one applies at a time. */
    #deadline: NodeJS.Timeout | undefined;
    #inviteEndsAt = 0;
    #writes: Promise<void> = Promise.resolve();

    static override async onAuth(token: string | undefined): Promise<PlayerIdentity> {
      let identity: PlayerIdentity | null = null;
      try {
        if (token !== undefined) identity = await services.authenticate(token);
      } catch (error) {
        logger.error("Login check failed", error);
      }
      if (identity === null) throw new ServerError(ErrorCode.AUTH_FAILED, "Not logged in");
      return identity;
    }

    /** The client's options are never read: nothing about a match is up to the client. */
    override onCreate(): void {
      this.roomId = randomBytes(16).toString("base64url");
      this.maxClients = 2;
      this.maxMessagesPerSecond = config.maxMessagesPerSecond;
      // Found only by its ID, never by `join` or `joinOrCreate`.
      void this.setPrivate();

      this.onMessage("move", (client, payload: unknown) => {
        this.#onMove(client, payload);
      });
      this.onMessage("clockSync", (client, payload: unknown) => {
        const clientSentAt = field(payload, "clientSentAt");
        if (typeof clientSentAt !== "number" || !Number.isFinite(clientSentAt)) return;
        this.#send(client.sessionId, "clockSync", { clientSentAt, serverTime: Date.now() });
      });
      this.onMessage("reconnect", (client, payload: unknown) => {
        if (this.#match === null || field(payload, "matchId") !== this.#match.matchId) return;
        this.#sendSnapshot(client.sessionId, "reconnect");
      });
      // Anything else is ignored. Without this, Colyseus would disconnect the client.
      this.onMessage("*", () => {});

      this.#inviteEndsAt = Date.now() + config.inviteLifetimeMs;
      this.#setDeadline(config.inviteLifetimeMs, () => this.#close());
    }

    override onJoin(client: Client): void {
      const identity = client.auth as PlayerIdentity | undefined;
      if (identity === undefined) throw new ServerError(ErrorCode.AUTH_FAILED, "Not logged in");
      const players = [...this.#players.values()];
      if (this.#match !== null || players.length >= 2) {
        throw new ServerError(ErrorCode.MATCHMAKE_INVALID_ROOM_ID, "This match is full");
      }
      if (players.some(({ info }) => info.playerId === identity.playerId)) {
        throw new ServerError(ErrorCode.APPLICATION_ERROR, "You are already in this match");
      }
      this.#players.set(client.sessionId, {
        sessionId: client.sessionId,
        info: {
          playerId: identity.playerId,
          displayName: identity.displayName,
          title: identity.title,
          rating: null, // Friend matches are unrated.
          isGhost: false,
        },
        isHost: players.length === 0,
        connected: true,
      });
      void this.#startWhenReady();
    }

    /** The connection was lost. Keeps the seat, then Colyseus calls onReconnect or onLeave. */
    override onDrop(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined || this.#closing) return;
      this.#setConnected(player, false);
      // Sharing the invite usually means leaving the app, so a waiting host gets longer.
      const holdMs =
        this.#match === null && player.isHost
          ? Math.max(this.#inviteEndsAt - Date.now(), 0)
          : config.reconnectGraceMs;
      // Rejects if the player does not come back. Colyseus then calls onLeave by itself.
      this.allowReconnection(client, holdMs / 1000).catch(() => {});
    }

    override onReconnect(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined) return;
      this.#setConnected(player, true);
      if (this.#match === null) {
        void this.#startWhenReady();
      } else if (this.#match.moveCount(player.info.playerId) === 0) {
        // `matchFound` may have been lost, and without it the client cannot send `reconnect`.
        this.#sendSnapshot(player.sessionId, "matchFound");
      }
    }

    /** The player quit, or did not come back in time. */
    override onLeave(client: Client): void {
      const player = this.#players.get(client.sessionId);
      if (player === undefined || this.#closing) return;
      if (this.#match !== null) {
        this.#match.forfeit(player.info.playerId);
        this.#finishIfDecided();
        return;
      }
      this.#players.delete(player.sessionId);
      if (player.isHost) this.#close();
    }

    /** The server is restarting. That is nobody's fault, so the match ends without a result. */
    override onBeforeShutdown(): void {
      this.#closing = true;
      super.onBeforeShutdown();
    }

    override onDispose(): Promise<void> {
      clearTimeout(this.#deadline);
      return this.#writes;
    }

    async #startWhenReady(): Promise<void> {
      if (this.#takingDeal || !this.#isReady()) return;
      this.#takingDeal = true;
      try {
        this.#deal ??= await services.deals.take();
      } catch (error) {
        logger.error("No deal available", error);
        this.#close(CloseCode.WITH_ERROR);
        return;
      } finally {
        this.#takingDeal = false;
      }
      // Someone may have left while the deal was loading. If so, the next player starts the match.
      if (this.#isReady()) this.#start(this.#deal);
    }

    #isReady(): boolean {
      const players = [...this.#players.values()];
      return (
        this.#match === null &&
        !this.#closing &&
        players.length === 2 &&
        players.every(({ connected }) => connected)
      );
    }

    #start({ dealId, seed }: Deal): void {
      // Nobody else may join from now on, even after a player leaves.
      void this.lock();
      const transform = DEAL_TRANSFORMS[randomInt(DEAL_TRANSFORMS.length)] as DealTransform;
      const [host, friend] = [...this.#players.values()] as [Player, Player];
      const startsAt = Date.now() + config.startDelayMs;
      const endsAt = config.timeLimitMs === null ? null : startsAt + config.timeLimitMs;
      const match = new Match({
        matchId: randomUUID(),
        mode: "friend",
        players: [host.info, friend.info],
        deck: createDeal(seed, transform),
        startsAt,
        endsAt,
      });
      this.#match = match;

      clearTimeout(this.#deadline);
      if (endsAt !== null) {
        this.#setDeadline(endsAt - Date.now(), () => {
          match.timeOut();
          this.#finishIfDecided();
        });
      }
      this.#record(() =>
        services.store.matchStarted({
          matchId: match.matchId,
          mode: match.mode,
          playerIds: [host.info.playerId, friend.info.playerId],
          dealId,
          transform,
          startsAt,
          endsAt,
        }),
      );
      for (const sessionId of this.#players.keys()) this.#sendSnapshot(sessionId, "matchFound");
    }

    #onMove(client: Client, payload: unknown): void {
      const player = this.#players.get(client.sessionId);
      const match = this.#match;
      if (player === undefined || match === null) return;

      const { playerId } = player.info;
      const now = Date.now();
      const played = match.play(playerId, payload, now);
      if (played.type === "rejected") {
        this.#send(player.sessionId, "moveRejected", played.message);
      }
      if (played.type === "accepted") {
        const { seq, move, revealed } = played;
        const record = { matchId: match.matchId, playerId, seq, move, playedAt: now };
        this.#record(() => services.store.moveAccepted(record));
        if (revealed !== null) this.#send(player.sessionId, "cardRevealed", revealed);
        this.#sendProgress(player);
      }
      this.#finishIfDecided();
    }

    #setConnected(player: Player, connected: boolean): void {
      player.connected = connected;
      if (this.#match === null) return;
      this.#match.setConnected(player.info.playerId, connected);
      this.#sendProgress(player);
    }

    /** Ends the match once, as soon as it has a result. */
    #finishIfDecided(): void {
      const match = this.#match;
      if (match === null || match.result === null || this.#resultSent) return;
      this.#resultSent = true;
      const { winnerId, reason } = match.result;
      const record = { matchId: match.matchId, winnerId, reason, endedAt: Date.now() };
      this.#record(() => services.store.matchEnded(record));
      for (const sessionId of this.#players.keys()) this.#sendMatchEnd(sessionId);
      // Stay open a little, so a player who is disconnected right now can still see the result.
      this.#setDeadline(config.reconnectGraceMs, () => this.#close());
    }

    #sendSnapshot(sessionId: string, type: "matchFound" | "reconnect"): void {
      const player = this.#players.get(sessionId);
      if (player === undefined || this.#match === null) return;
      this.#send(sessionId, type, this.#match.snapshot(player.info.playerId));
      this.#sendMatchEnd(sessionId);
    }

    #sendMatchEnd(sessionId: string): void {
      if (this.#match === null || this.#match.result === null) return;
      const { matchId, result } = this.#match;
      this.#send(sessionId, "matchEnd", { matchId, ...result, rating: null });
    }

    /** Tells the opponent about this player's progress. */
    #sendProgress(player: Player): void {
      if (this.#match === null) return;
      const progress = this.#match.progress(player.info.playerId);
      for (const sessionId of this.#players.keys()) {
        if (sessionId !== player.sessionId) this.#send(sessionId, "opponentProgress", progress);
      }
    }

    /** The only way messages leave this room. Does nothing while the player is disconnected. */
    #send<T extends keyof ServerMessages>(
      sessionId: string,
      type: T,
      message: ServerMessages[T],
    ): void {
      this.clients.get(sessionId)?.send(type, message);
    }

    /** Writes one at a time and in order. The match goes on if a write fails. */
    #record(write: () => Promise<void>): void {
      this.#writes = this.#writes.then(write).catch((error: unknown) => {
        logger.error(`Could not save match ${this.#match?.matchId}`, error);
      });
    }

    #setDeadline(delayMs: number, onDeadline: () => void): void {
      clearTimeout(this.#deadline);
      this.#deadline = setTimeout(onDeadline, delayMs);
    }

    #close(code: number = CloseCode.CONSENTED): void {
      if (this.#closing) return;
      this.#closing = true;
      void this.disconnect(code);
    }
  };
}

function field(payload: unknown, name: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[name]
    : undefined;
}
