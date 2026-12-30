import { logger } from "@colyseus/core";
import type { EconomyEvent } from "@solitaire-clash/shared";
import { isTemporary, type RewardRequest } from "../economy/index.ts";
import { withRetries } from "./retry.ts";
import type {
  MatchEndRecord,
  MatchServices,
  MatchStartRecord,
  MoveRecord,
  SeriesEndRecord,
} from "./services.ts";

/** Far more than a real game has. Only an outage or a player who cheats can reach it. */
const MAX_WAITING_MOVES = 5_000;

export interface RecorderOptions {
  readonly services: Pick<MatchServices, "store" | "economy">;
  /** See `MatchConfig`. */
  readonly saveRetryMs: number;
  /** Called for every reward that was paid. */
  readonly onReward: (playerId: string, event: EconomyEvent) => void;
}

/**
 * Saves one match with all its games, and then pays for it. Each match in a room has a recorder of
 * its own, so they never wait for each other. The players never wait for it at all.
 *
 * Everything happens one at a time and in order. During an outage it waits and tries again: without
 * an end while the match runs, and for `saveRetryMs` after it.
 */
export class MatchRecorder {
  readonly #options: RecorderOptions;
  /** Never rejects. */
  #queue: Promise<void> = Promise.resolve();
  #waitingMoves = 0;
  /** The game whose moves are not saved any more, because too many were waiting. */
  #cutOffMatchId: string | null = null;
  /** Of the series and of all its games. */
  readonly #ids = new Set<string>();
  /** The games whose start is saved, and those whose end is saved too. */
  readonly #started = new Set<string>();
  readonly #ended = new Set<string>();
  /** What each player was paid, for those who were not connected when it happened. */
  readonly #paid = new Map<string, EconomyEvent>();
  #givesUpAt = Number.POSITIVE_INFINITY;
  #hasGivenUp = false;

  constructor(options: RecorderOptions) {
    this.#options = options;
  }

  matchStarted(record: MatchStartRecord): void {
    const { matchId, seriesId } = record;
    this.#ids.add(matchId);
    if (seriesId !== null) this.#ids.add(seriesId);
    this.#add(async () => {
      const { store } = this.#options.services;
      if (await this.#save(`match ${matchId}`, () => store.matchStarted(record))) {
        this.#started.add(matchId);
      }
    });
  }

  moveAccepted(record: MoveRecord): void {
    const { matchId } = record;
    if (matchId === this.#cutOffMatchId) return;
    if (this.#waitingMoves === MAX_WAITING_MOVES) {
      // Without the later ones too, what is saved can still be played back up to here.
      this.#cutOffMatchId = matchId;
      logger.error(`Too many moves are waiting, so match ${matchId} is saved without the rest`);
      return;
    }
    this.#waitingMoves++;
    this.#add(async () => {
      this.#waitingMoves--;
      if (!this.#started.has(matchId)) return; // That is logged already.
      const { store } = this.#options.services;
      await this.#save(`a move of match ${matchId}`, () => store.moveAccepted(record));
    });
  }

  matchEnded(record: MatchEndRecord): void {
    const { matchId } = record;
    this.#add(async () => {
      if (!this.#started.has(matchId)) return;
      const { store } = this.#options.services;
      if (await this.#save(`the end of match ${matchId}`, () => store.matchEnded(record))) {
        this.#ended.add(matchId);
      }
    });
  }

  seriesEnded(record: SeriesEndRecord): void {
    this.#add(async () => {
      if (this.#started.size === 0) return;
      const { store } = this.#options.services;
      await this.#save(`the end of series ${record.seriesId}`, () => store.seriesEnded(record));
    });
  }

  /**
   * Call this last, also after an aborted match. Resolves when everything is saved and paid, or
   * given up. Never rejects.
   */
  finish(rewards: readonly RewardRequest[]): Promise<void> {
    this.#givesUpAt = Date.now() + this.#options.saveRetryMs;
    this.#add(async () => {
      // Side by side, so that a problem with one reward does not affect the other.
      await Promise.all(rewards.map((reward) => this.#pay(reward)));
      this.#options.services.store.forget([...this.#ids]);
    });
    return this.#queue;
  }

  /** The reward of this player, or null if it is not paid (yet). Never pays anything. */
  rewardOf(playerId: string): EconomyEvent | null {
    return this.#paid.get(playerId) ?? null;
  }

  #add(step: () => Promise<void>): void {
    this.#queue = this.#queue.then(step).catch((error: unknown) => {
      logger.error("Could not record a match", error);
    });
  }

  /** False if this will never be saved. */
  async #save(what: string, write: () => Promise<void>): Promise<boolean> {
    // Trying everything else that is waiting would only take long.
    if (this.#hasGivenUp) return false;
    try {
      await this.#repeat(what, write);
      return true;
    } catch (error) {
      this.#hasGivenUp = isTemporary(error);
      logger.error(`Could not save ${what}`, error);
      return false;
    }
  }

  async #pay(reward: RewardRequest): Promise<void> {
    const { playerId, matchId, rewardId } = reward;
    const what = `player ${playerId} for match ${matchId} (${rewardId})`;
    if (matchId === null || !this.#ended.has(matchId)) {
      // The ledger refers to the match. With these IDs, the reward can still be given by hand.
      logger.error(`Did not reward ${what}, because the match could not be saved`);
      return;
    }
    try {
      const { economy } = this.#options.services;
      // If only the answer got lost, the next attempt finds the reward and returns the same event.
      const { event } = await this.#repeat(`the reward of ${what}`, () =>
        economy.grantReward(reward),
      );
      this.#paid.set(playerId, event);
      this.#options.onReward(playerId, event);
    } catch (error) {
      if (isAccountGone(error)) {
        logger.warn("A reward came too late: the player has deleted the account");
        return;
      }
      // Whoever pays by hand must not pay twice.
      const advice = isTemporary(error) ? ", or got no answer. Check the ledger first" : "";
      logger.error(`Could not reward ${what}${advice}`, error);
    }
  }

  #repeat<T>(what: string, work: () => Promise<T>): Promise<T> {
    return withRetries(work, {
      givesUpAt: () => this.#givesUpAt,
      onDelay: (error) => logger.warn(`Will try again to save ${what}`, error),
    });
  }
}

/** The ledger found no such player. Their id must then not be kept anywhere, not in a log either. */
function isAccountGone(error: unknown): boolean {
  return (
    error instanceof Error &&
    "constraint" in error &&
    error.constraint === "ledger_player_id_profiles_id_fk"
  );
}
