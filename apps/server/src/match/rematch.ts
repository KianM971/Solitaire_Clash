import type { RematchState, ServerTime } from "@solitaire-clash/shared";

export interface RematchOptions {
  /** The match that just ended. In a series, its last game. */
  readonly matchId: string;
  readonly playerIds: readonly [string, string];
  readonly expiresAt: ServerTime;
}

/**
 * Whether two players play again after a match. Knows nothing about the network, and has no timers.
 * Every method that can change something returns whether it did, so that the players hear about it.
 */
export class Rematch {
  readonly #options: RematchOptions;
  readonly #wantedBy: string[] = [];
  #closed: RematchState["closed"] = null;

  constructor(options: RematchOptions) {
    this.#options = options;
  }

  /** What the players are told. */
  get state(): RematchState {
    const { matchId, expiresAt } = this.#options;
    return { matchId, wantedBy: [...this.#wantedBy], expiresAt, closed: this.#closed };
  }

  /** Both want it. It can still be closed until the new match starts. */
  get isAgreed(): boolean {
    return this.#closed === null && this.#wantedBy.length === this.#options.playerIds.length;
  }

  /** Handles a `rematch` message. `payload` is untrusted: it can be anything. */
  answer(playerId: string, payload: unknown, now: ServerTime): boolean {
    if (typeof payload !== "object" || payload === null) return false;
    const { matchId, wanted } = payload as Record<string, unknown>;
    if (matchId !== this.#options.matchId || typeof wanted !== "boolean") return false;
    if (this.#closed !== null || !this.#options.playerIds.includes(playerId)) return false;

    // The timer can fire a little late. The clock decides, not the timer.
    if (!this.isAgreed && now >= this.#options.expiresAt) return this.close("expired");
    if (!wanted) return this.close("declined");
    if (this.#wantedBy.includes(playerId)) return false;
    this.#wantedBy.push(playerId);
    return true;
  }

  /** There can be no rematch any more. The first reason stays. */
  close(reason: NonNullable<RematchState["closed"]>): boolean {
    if (this.#closed !== null) return false;
    this.#closed = reason;
    return true;
  }
}
