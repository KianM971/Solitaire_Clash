import {
  MATCH_FORMATS,
  type MatchEndMessage,
  type MatchFormat,
  type MatchMode,
  type MatchSnapshot,
  type PlayerInfo,
  type SeriesState,
  type ServerTime,
} from "@solitaire-clash/shared";
import { Match, type MatchOptions } from "./match.ts";
import type { FinishedMatch } from "./rewards.ts";

export interface SeriesOptions {
  readonly seriesId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  /** They keep this order in every game, because the database stores results by seat. */
  readonly players: readonly [PlayerInfo, PlayerInfo];
  /** The time between the end of a game and `matchFound` for the next one. */
  readonly breakMs: number;
}

/** What is different in each game. */
export type GameOptions = Pick<MatchOptions, "matchId" | "deck" | "startsAt" | "endsAt">;

/**
 * All games between two players in one format, the score and the result. A format with a single
 * game is a series of one. Knows nothing about the network, and has no timers.
 */
export class Series {
  readonly #options: SeriesOptions;
  readonly #games: Match[] = [];
  /** How many of the games are over and part of the score. */
  #countedGames = 0;
  /** In the order of the players. */
  readonly #wins: [number, number] = [0, 0];
  #nextGameAt: ServerTime | null = null;
  #result: SeriesState["result"] = null;

  constructor(options: SeriesOptions, firstGame: GameOptions) {
    this.#options = options;
    this.startGame(firstGame);
  }

  /** All games so far. The last one is the running game, or the latest one between games. */
  get games(): readonly Match[] {
    return this.#games;
  }

  get match(): Match {
    return this.#games.at(-1) as Match;
  }

  /** Null while the series is not over. Never changes once set. */
  get result(): SeriesState["result"] {
    return this.#result;
  }

  /** Whether the players may play again: not after a rated match, and not after an aborted one. */
  get allowsRematch(): boolean {
    return this.#result !== null && this.#result.reason !== "aborted" && !this.match.rules.rated;
  }

  get isBetweenGames(): boolean {
    return this.#nextGameAt !== null;
  }

  /** What the players are told about the series. Null if the format has only one game. */
  get state(): SeriesState | null {
    if (!this.#hasSeveralGames) return null;
    return {
      seriesId: this.#options.seriesId,
      gameNumber: this.#games.length,
      wins: this.#options.players.map(({ playerId }, seat) => ({
        playerId,
        wins: this.#wins[seat] as number,
      })),
      nextGameAt: this.#nextGameAt,
      result: this.#result,
    };
  }

  /** What the rewards depend on. Null until the series and its last game are over. */
  get finished(): FinishedMatch | null {
    const { match } = this;
    const result = this.#result;
    if (result === null || match.result === null) return null;
    const { mode, format, players } = this.#options;
    const loser = players.find(({ playerId }) => playerId !== result.winnerId);
    const leftSeries = result.reason === "forfeit" ? (loser?.playerId ?? null) : null;
    return {
      matchId: match.matchId,
      mode,
      format,
      result,
      // In a series, a game can be given up without giving up the series.
      forfeitedBy: this.#hasSeveralGames ? leftSeries : (match.result.forfeit?.playerId ?? null),
      players: players.map(({ playerId }) => ({
        playerId,
        keptMoves: this.#games.reduce((sum, game) => sum + game.keptMoves(playerId), 0),
      })),
    };
  }

  startGame(game: GameOptions): void {
    if (this.#games.length > 0 && !this.isBetweenGames) throw new Error("No game is due");
    const { mode, format, players } = this.#options;
    this.#games.push(new Match({ ...game, mode, format, players }));
    this.#nextGameAt = null;
  }

  /** Adds the last game to the score once, as soon as it has a result. */
  countGame(now: ServerTime): void {
    const { result } = this.match;
    if (result === null || this.#countedGames === this.#games.length) return;
    this.#countedGames = this.#games.length;
    const winner = this.#options.players.findIndex(({ playerId }) => playerId === result.winnerId);
    if (winner !== -1) this.#wins[winner as 0 | 1]++;
    this.#result ??= result.reason === "aborted" ? ABORTED : this.#resultByScore();
    this.#nextGameAt = this.#result === null ? now + this.#options.breakMs : null;
  }

  /**
   * The player left the room or did not come back in time. That loses the running game and the
   * whole series. With only one game, the result of the game is all that matters.
   */
  leave(playerId: string, kind: "quit" | "disconnect", now: ServerTime): void {
    // The timer that ends a game can fire a little late. A game that was over before the player
    // left still counts, and it may even have decided the series.
    this.match.settle(now);
    this.countGame(now);
    if (this.#hasSeveralGames) {
      const opponent = this.#options.players.find((player) => player.playerId !== playerId);
      this.#endEarly({ winnerId: opponent?.playerId ?? null, reason: "forfeit" });
    }
    this.match.forfeit(playerId, kind, now);
    this.countGame(now);
  }

  /** The server cannot go on. Nobody wins or loses. */
  abort(now: ServerTime): void {
    this.match.abort(now);
    this.countGame(now);
    this.#endEarly(ABORTED);
  }

  /**
   * The next game is due, but someone is disconnected. It starts when they come back, which is at
   * the latest when their grace period ends. False if that is not news.
   */
  waitForPlayers(): boolean {
    const graceEnds = this.#options.players.map(
      ({ playerId }) => this.match.progress(playerId).graceEndsAt ?? 0,
    );
    const nextGameAt = Math.max(...graceEnds);
    if (!this.isBetweenGames || nextGameAt === 0 || nextGameAt === this.#nextGameAt) return false;
    this.#nextGameAt = nextGameAt;
    return true;
  }

  /** The last game as this player may see it, with the series as it is now. */
  snapshot(playerId: string): MatchSnapshot {
    const snapshot = this.match.snapshot(playerId);
    return { ...snapshot, series: this.state, result: this.endMessage() };
  }

  /** The result of the last game, or null while it is running. */
  endMessage(): MatchEndMessage | null {
    const message = this.match.endMessage();
    return message === null ? null : { ...message, series: this.state };
  }

  get #hasSeveralGames(): boolean {
    return MATCH_FORMATS[this.#options.format].maxGames > 1;
  }

  #endEarly(result: SeriesState["result"]): void {
    this.#result ??= result;
    this.#nextGameAt = null;
  }

  /** Null if another game is needed. */
  #resultByScore(): SeriesState["result"] {
    const { winsNeeded, maxGames } = MATCH_FORMATS[this.#options.format];
    const [a, b] = this.#wins;
    const [first, second] = this.#options.players;
    const winnerId = a === b ? null : (a > b ? first : second).playerId;
    if (Math.max(a, b) >= winsNeeded) return { winnerId, reason: "wins" };
    return this.#games.length === maxGames ? { winnerId, reason: "gamesPlayed" } : null;
  }
}

const ABORTED = { winnerId: null, reason: "aborted" } as const;
