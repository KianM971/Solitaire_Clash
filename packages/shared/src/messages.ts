import type { Card } from "./cards.ts";
import type { EconomyEvent } from "./economy.ts";
import type { Move, MoveRejection } from "./rules.ts";
import type { BoardShape, VisibleState } from "./state.ts";

/** Modes with a public queue. Other modes are added here once their rules are decided. */
export type QueueMode = "ranked" | "bestOf3" | "casual" | "arcade";
export type MatchMode = QueueMode | "friend";

/** What is allowed in a match. Read this instead of deciding it from the mode. */
export interface MatchRules {
  readonly rated: boolean;
  readonly undo: boolean;
  /**
   * How far each undo moves the player's own clock ahead. A player's clock is the server time plus
   * their `penaltyMs`. It counts for everything: when they cleared the deal, when they reached a
   * number of foundation cards, and when their time is up. The opponent's clock does not change.
   */
  readonly undoPenaltyMs: number;
  readonly powerUps: boolean;
}

export const MATCH_RULES: Readonly<Record<MatchMode, MatchRules>> = {
  ranked: { rated: true, undo: true, powerUps: false, undoPenaltyMs: 2_000 },
  bestOf3: { rated: true, undo: true, powerUps: false, undoPenaltyMs: 2_000 },
  casual: { rated: false, undo: true, powerUps: false, undoPenaltyMs: 0 },
  arcade: { rated: false, undo: true, powerUps: true, undoPenaltyMs: 0 },
  friend: { rated: false, undo: true, powerUps: false, undoPenaltyMs: 0 },
};

/**
 * How a match is played. Separate from the mode: a friend match in the format "bestOf3" is still in
 * the mode "friend", so it is unrated and undo is free. Only the mode "bestOf3" is rated.
 */
export type MatchFormat = "single" | "bestOf3" | "timeLimit";

export interface FormatRules {
  /** Wins that decide the series early. */
  readonly winsNeeded: 1 | 2;
  readonly maxGames: 1 | 3;
  /** For each game. Null: the server's normal limit for this kind of match. */
  readonly timeLimitMs: number | null;
}

export const MATCH_FORMATS: Readonly<Record<MatchFormat, FormatRules>> = {
  single: { winsNeeded: 1, maxGames: 1, timeLimitMs: null },
  bestOf3: { winsNeeded: 2, maxGames: 3, timeLimitMs: null },
  timeLimit: { winsNeeded: 1, maxGames: 1, timeLimitMs: 120_000 },
};

/**
 * What the host chooses: `client.create(FRIEND_MATCH_ROOM, options)`. The server does not trust it
 * and plays "single" if it is missing or unknown. The friend cannot change it.
 */
export interface FriendMatchOptions {
  readonly format: MatchFormat;
}

/**
 * The Colyseus room for a friend match. The host calls
 * `client.create(FRIEND_MATCH_ROOM, options)` (see `FriendMatchOptions`) and gets `inviteCreated`; the friend calls `client.joinById(code)`. The match starts once both are in.
 */
export const FRIEND_MATCH_ROOM = "friendMatch";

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

/**
 * An opponent's progress. Contains no card identities, because both players have the same deal.
 * Changes to `board` arrive about once a second, so that single moves cannot be told apart.
 */
export interface OpponentProgress {
  readonly playerId: string;
  readonly board: BoardShape;
  /** False while the opponent is in the reconnect grace period. */
  readonly connected: boolean;
  /** When the opponent loses if they do not come back. Null while they are connected. */
  readonly graceEndsAt: ServerTime | null;
  /**
   * When the opponent cleared the deal, on the opponent's clock. Null if they have not. The match
   * goes on while the player can still be faster: until their own clock gets to this time.
   */
  readonly clearedAt: ServerTime | null;
}

/** Several games between the same players. Each game is a match with its own `matchId` and deal. */
export interface SeriesState {
  readonly seriesId: string;
  /** The running game, or the last one between games. Starts at 1. */
  readonly gameNumber: number;
  /** One for each player. A drawn game counts for nobody. */
  readonly wins: readonly { readonly playerId: string; readonly wins: number }[];
  /**
   * When `matchFound` for the next game is due. It can come later if someone is disconnected. Null
   * while a game runs and once the series is over.
   */
  readonly nextGameAt: ServerTime | null;
  /** Null while the series is not over. */
  readonly result: {
    /** Null means a draw, or no result if the reason is "aborted". */
    readonly winnerId: string | null;
    /**
     * "wins": reached the wins needed. "gamesPlayed": all games are played, and more wins decide.
     * "forfeit": someone left or did not come back. Resigning gives up only the running game.
     */
    readonly reason: "wins" | "gamesPlayed" | "forfeit" | "aborted";
  } | null;
}

/** Everything the client needs to show a match, at the start or after a reconnect. */
export interface MatchSnapshot {
  readonly matchId: string;
  readonly mode: MatchMode;
  readonly format: MatchFormat;
  /** Null unless the format has more than one game. */
  readonly series: SeriesState | null;
  readonly rules: MatchRules;
  readonly you: PlayerInfo;
  readonly opponents: readonly PlayerInfo[];
  readonly progress: readonly OpponentProgress[];
  readonly state: VisibleState;
  /** How many times the player can undo from here, also without knowing the earlier states. */
  readonly undoCount: number;
  /** The total for the player's undos so far. See `MatchRules.undoPenaltyMs`. */
  readonly penaltyMs: number;
  /** Moves are accepted from this time on. */
  readonly startsAt: ServerTime;
  /** When a player's own clock runs out. Null if the mode has no time limit. */
  readonly endsAt: ServerTime | null;
  /** Null while the match is not over. */
  readonly result: MatchEndMessage | null;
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
  /**
   * The match this belongs to. The server ignores a message for any other match, so one that arrives
   * late cannot count in the next game of a series. Optional only for apps from before it existed.
   */
  readonly matchId?: string;
}

/** Takes back the last move that is not undone yet. It can be repeated back to the deal. */
export interface UndoMessage {
  /** Like in `MoveMessage`. An undo uses up a number too, so `moveCount` goes up by one. */
  readonly seq: number;
  /** Like in `MoveMessage`. */
  readonly matchId?: string;
}

/** The answer to an accepted `move`. Every accepted move gets one, in order. */
export interface MoveAcceptedMessage {
  readonly seq: number;
  /** The cards this move turned over, often none. Pass them to `fillRevealed`. */
  readonly revealed: readonly Card[];
}

/** The answer to an accepted `undo`. */
export interface UndoAcceptedMessage {
  readonly seq: number;
  /** The state right after the undo. Only needed if the client did not keep the earlier state. */
  readonly state: VisibleState;
  readonly undoCount: number;
  /** The total for the player's undos so far. See `MatchRules.undoPenaltyMs`. */
  readonly penaltyMs: number;
}

/** The answer to a `move` or `undo` that is not allowed. */
export interface MoveRejectedMessage {
  readonly seq: number;
  readonly reason:
    | MoveRejection
    | "matchNotRunning"
    /** This player has cleared the deal or used up their time, but the opponent plays on. */
    | "finished"
    | "nothingToUndo"
    | "undoNotAllowed";
  /** The real state. Replace the local one with it and drop any moves not yet confirmed. */
  readonly state: VisibleState;
  readonly undoCount: number;
  /** The total for the player's undos so far. See `MatchRules.undoPenaltyMs`. */
  readonly penaltyMs: number;
}

/** How a player did, for the result screen. */
export interface FinalStanding {
  readonly playerId: string;
  readonly foundationCount: number;
  /**
   * When the player reached that count, on their own clock, so penalties are included. The earlier
   * one wins if both have the same count. Null for 0 cards.
   */
  readonly foundationCountSince: ServerTime | null;
  readonly penaltyMs: number;
  /** Accepted moves and undos. */
  readonly moveCount: number;
}

export interface MatchEndMessage {
  readonly matchId: string;
  /** Null means a draw, or no result if the reason is "aborted". */
  readonly winnerId: string | null;
  /** "aborted" means the server had to stop the match. It counts for nobody. */
  readonly reason: "cleared" | "timeout" | "forfeit" | "aborted";
  /** Who lost by leaving, and how. Null unless the reason is "forfeit". */
  readonly forfeit: {
    readonly playerId: string;
    /** "disconnect": did not come back within the grace period. */
    readonly kind: "quit" | "disconnect";
  } | null;
  readonly endedAt: ServerTime;
  /** The series including this game. Null unless the format has more than one game. */
  readonly series: SeriesState | null;
  /** One for each player. */
  readonly standings: readonly FinalStanding[];
  /** The player's own rating. Null in unrated matches. */
  readonly rating: {
    /** Null until the placement matches are done. The same goes for `after`. */
    readonly before: number | null;
    readonly after: number | null;
    /** 0 once the player has a rating. */
    readonly placementMatchesLeft: number;
  } | null;
}

/**
 * Whether the two players of a finished match play again. Sent right after the final `matchEnd`,
 * after every change, and again after a reconnect. Never sent in rated matches (`MatchRules.rated`)
 * or after an aborted match. The client offers a rematch only once this has arrived.
 */
export interface RematchState {
  /** The match that just ended. In a series, its last game. */
  readonly matchId: string;
  /** Who asked. Once both did, `matchFound` for the new match follows. */
  readonly wantedBy: readonly string[];
  /** Until when players can ask. */
  readonly expiresAt: ServerTime;
  /** Set once there can be no rematch any more. Whoever asked then goes back to Home. */
  readonly closed: "declined" | "left" | "expired" | null;
}

/** Sent to the host of a friend match, and again after the host reconnects. */
export interface InviteCreatedMessage {
  readonly code: string;
  readonly expiresAt: ServerTime;
}

export type ErrorReason =
  /** The login is missing or not valid. */
  | "unauthorized"
  /** The app could not prove that it is genuine. Rated play only. */
  | "attestationFailed"
  /** Not enough coins for this table. */
  | "insufficientFunds"
  | "alreadyInMatch"
  /** The invite has been used by someone else. */
  | "matchFull"
  | "inviteExpired"
  /** The app must be updated first. */
  | "versionTooOld"
  | "internal";

/** Messages the client sends, by name: `room.send(name, payload)`. */
export interface ClientMessages {
  readonly joinQueue: JoinQueueMessage;
  readonly leaveQueue: Record<string, never>;
  readonly move: MoveMessage;
  readonly undo: UndoMessage;
  /**
   * Loses the match at once. The player stays connected and gets `matchEnd`. In a series this gives
   * up only the running game; leaving the room loses the series. `matchId` is like in `MoveMessage`.
   */
  readonly resign: { readonly matchId?: string };
  /**
   * True asks for a rematch or accepts one. False declines, or gives up waiting. False is final:
   * the rematch is closed for both players. `matchId` is the one in `RematchState`, and the server
   * ignores any other.
   */
  readonly rematch: { readonly matchId: string; readonly wanted: boolean };
  /** Arcade only. */
  readonly powerUpUsed: { readonly powerUpId: string };
  readonly clockSync: { readonly clientSentAt: number };
  /**
   * Asks for a fresh snapshot after the connection was lost. In a series, the id of any of its
   * games works, and the answer is always the current game. After a rematch, the id of an earlier
   * match works too.
   */
  readonly reconnect: { readonly matchId: string };
}

/** Messages the server sends, by name: `room.onMessage(name, handler)`. */
export interface ServerMessages {
  /** The player is in the queue. */
  readonly queued: { readonly mode: QueueMode; readonly since: ServerTime };
  readonly inviteCreated: InviteCreatedMessage;
  readonly matchFound: MatchSnapshot;
  readonly moveAccepted: MoveAcceptedMessage;
  readonly undoAccepted: UndoAcceptedMessage;
  readonly moveRejected: MoveRejectedMessage;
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
  /**
   * The series changed between two games: someone left, so it is over, or the next game has to
   * wait for a disconnected player. All other changes come with `matchFound` and `matchEnd`.
   */
  readonly seriesUpdate: SeriesState;
  readonly rematchUpdate: RematchState;
  readonly reconnect: MatchSnapshot;
  readonly economyEvent: EconomyEvent;
  /**
   * Something went wrong. If `fatal`, the server closes the room right after. Whoever is refused
   * while joining gets no message: the join fails with an error whose `message` is the reason.
   */
  readonly error: { readonly reason: ErrorReason; readonly fatal: boolean };
}
