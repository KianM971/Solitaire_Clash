import type { Card } from "./cards.ts";
import type { EconomyEvent } from "./economy.ts";
import type { Move, MoveRejection } from "./rules.ts";
import type { BoardShape, VisibleState } from "./state.ts";

/** Modes with a public queue. Other modes are added here once their rules are decided. */
export type QueueMode = "ranked" | "bestOf3" | "casual" | "arcade";
export type MatchMode = QueueMode | "friend";

/** All times are server time: milliseconds since 1970. Use `clockSync` to convert. */
export type ServerTime = number;

export interface PlayerInfo {
  readonly playerId: string;
  readonly displayName: string;
  /** Rating in this match's mode. Null if the player has none yet. */
  readonly rating: number | null;
  /** For example "Grandmaster". */
  readonly title: string | null;
  /** True for a replay of an earlier game. Must be clearly labeled in the UI. */
  readonly isGhost: boolean;
}

/** An opponent's progress. Contains no card identities, because both players have the same deal. */
export interface OpponentProgress {
  readonly playerId: string;
  readonly board: BoardShape;
  /** False while the opponent is in the reconnect grace period. */
  readonly connected: boolean;
}

/** Everything the client needs to show a match, at the start or after a reconnect. */
export interface MatchSnapshot {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly you: PlayerInfo;
  readonly opponents: readonly PlayerInfo[];
  readonly progress: readonly OpponentProgress[];
  readonly state: VisibleState;
  /** Moves are accepted from this time on. */
  readonly startsAt: ServerTime;
  /** Null if the mode has no time limit. */
  readonly endsAt: ServerTime | null;
}

export type JoinQueueMessage =
  | { readonly mode: Exclude<QueueMode, "arcade"> }
  | {
      readonly mode: "arcade";
      /** The coin table to play at, or null for a match without an entry fee. */
      readonly tableId: string | null;
    };

export interface MoveMessage {
  /**
   * The `moveCount` of the state this move is played on. The server ignores any other number, so
   * moves sent after a rejected one, and moves sent twice, do nothing.
   */
  readonly seq: number;
  readonly move: Move;
}

export interface MoveRejectedMessage {
  readonly seq: number;
  readonly reason: MoveRejection | "matchNotRunning";
  /** The real state. Replace the local one with it and drop any moves not yet confirmed. */
  readonly state: VisibleState;
}

/** Sent for every accepted move that turns cards over. Other accepted moves get no answer. */
export interface CardRevealedMessage {
  /** The move that turned these cards over. */
  readonly seq: number;
  /** Pass these to `applyMoveToView`. */
  readonly cards: readonly Card[];
}

export interface MatchEndMessage {
  readonly matchId: string;
  /** Null means a draw. */
  readonly winnerId: string | null;
  /** "forfeit" covers quitting and not coming back within the grace period. */
  readonly reason: "cleared" | "timeout" | "forfeit";
  /** The player's own rating. Null in unrated matches. */
  readonly rating: { readonly before: number; readonly after: number } | null;
}

/** Messages the client sends, by name: `room.send(name, payload)`. */
export interface ClientMessages {
  readonly joinQueue: JoinQueueMessage;
  readonly move: MoveMessage;
  /** Arcade only. */
  readonly powerUpUsed: { readonly powerUpId: string };
  readonly clockSync: { readonly clientSentAt: number };
  /** Asks for a fresh snapshot after the connection was lost. */
  readonly reconnect: { readonly matchId: string };
}

/** Messages the server sends, by name: `room.onMessage(name, handler)`. */
export interface ServerMessages {
  readonly matchFound: MatchSnapshot;
  readonly moveRejected: MoveRejectedMessage;
  readonly cardRevealed: CardRevealedMessage;
  readonly opponentProgress: OpponentProgress;
  /** `clientSentAt` is echoed back so the client can measure the round trip. */
  readonly clockSync: { readonly clientSentAt: number; readonly serverTime: ServerTime };
  /** Sent to every player in the match. What each power-up does is not decided yet. */
  readonly powerUpUsed: {
    readonly playerId: string;
    readonly powerUpId: string;
    readonly usedAt: ServerTime;
  };
  readonly matchEnd: MatchEndMessage;
  readonly reconnect: MatchSnapshot;
  readonly economyEvent: EconomyEvent;
}
