/**
 * Optimistic moves and undo for server matches, as pure functions.
 *
 * The contract's `applyMoveToView` needs the revealed cards, and only the server knows them. So:
 * - A move that reveals nothing (`revealCount` 0) is applied at once and sent.
 * - A move that reveals cards (every draw, every column flip) is sent at once and applied when its
 *   `moveAccepted` arrives. The UI can start the motion and the face-down half of the flip from
 *   `pendingReveal` meanwhile.
 * - An undo goes back to the kept earlier view at once. After a reconnect or a rejection there are
 *   no earlier views, only the server's `undoCount`: then the undo waits for `undoAccepted`.
 * - What the player does while an answer is awaited is buffered in order and replayed when it
 *   arrives. Legality is never guessed on an unknown card.
 * - On `moveRejected` the server's state replaces ours, and unconfirmed and buffered actions go.
 */
import {
  addToHistory,
  applyMoveToView,
  type GameHistory,
  type Move,
  type MoveAcceptedMessage,
  type MoveMessage,
  type MoveRejectedMessage,
  revealCount,
  startHistory,
  type UndoAcceptedMessage,
  type UndoMessage,
  undoLast,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";

/** Inputs kept while an answer is awaited. More than this is a stuck connection, not fast play. */
export const MAX_BUFFERED_ACTIONS = 8;

export interface PendingReveal extends MoveMessage {
  /** How many cards the server will turn over, so the UI knows what to animate. */
  readonly count: number;
}

/** A `move` or an `undo` message. */
export type SentAction = MoveMessage | UndoMessage;

export interface OptimisticState {
  /** What the player sees, unconfirmed moves included, and the earlier views an undo goes back to. */
  readonly history: GameHistory<VisibleState>;
  /** Undos the server allows beyond the kept views: moves from before its state replaced ours. */
  readonly earlierUndos: number;
  /** The server's total. `shownPenaltyMs` adds the undos it has not answered yet. */
  readonly penaltyMs: number;
  /** Applied and sent, but not yet proven accepted. */
  readonly unconfirmed: readonly SentAction[];
  /** Sent and waiting for its cards. It is not in the view yet. */
  readonly pendingReveal: PendingReveal | null;
  /** Sent without a kept view to go back to. Waiting for the server's state. */
  readonly pendingUndo: UndoMessage | null;
  /** Done while an answer was awaited. Not sent yet. Undos always come before moves. */
  readonly buffered: readonly (Move | "undo")[];
  /** Seqs sent since the server's state last replaced ours. A rejection must name one of them. */
  readonly sentSeqs: readonly number[];
}

export type PlayOutcome = "applied" | "awaitingServer" | "buffered" | "illegal";
export type UndoOutcome = "applied" | "awaitingServer" | "buffered" | "nothingToUndo";

export interface Step<Outcome> {
  readonly state: OptimisticState;
  /** Messages to send, in order. */
  readonly send: readonly SentAction[];
  readonly outcome: Outcome;
}

/** The player's game as the server sends it: in a snapshot, `undoAccepted` and `moveRejected`. */
export interface ServerGame {
  readonly state: VisibleState;
  readonly undoCount: number;
  readonly penaltyMs: number;
}

/** Starts over from a state the server sent (match start, reconnect, rejection). */
export function fromServerState({ state, undoCount, penaltyMs }: ServerGame): OptimisticState {
  return {
    history: startHistory(state),
    earlierUndos: undoCount,
    penaltyMs,
    unconfirmed: [],
    pendingReveal: null,
    pendingUndo: null,
    buffered: [],
    sentSeqs: [],
  };
}

/** Plays a move the player chose. Moves come from `legalMoves`; illegal ones are refused. */
export function playMove(state: OptimisticState, move: Move): Step<PlayOutcome> {
  if (isAwaiting(state)) {
    if (state.buffered.length >= MAX_BUFFERED_ACTIONS) {
      return { state, send: [], outcome: "illegal" };
    }
    return {
      state: { ...state, buffered: [...state.buffered, move] },
      send: [],
      outcome: "buffered",
    };
  }
  const view = state.history.state;
  if (validateMove(view, move) !== null) return { state, send: [], outcome: "illegal" };

  const message: MoveMessage = { seq: view.moveCount, move };
  const sentSeqs = [...state.sentSeqs, message.seq];
  const count = revealCount(view, move);
  if (count > 0) {
    return {
      state: { ...state, pendingReveal: { ...message, count }, sentSeqs },
      send: [message],
      outcome: "awaitingServer",
    };
  }
  return {
    state: {
      ...state,
      history: addToHistory(state.history, applyMoveToView(view, move)),
      unconfirmed: [...state.unconfirmed, message],
      sentSeqs,
    },
    send: [message],
    outcome: "applied",
  };
}

/** Takes back the last thing the player did. A move that is only buffered is simply dropped. */
export function playUndo(state: OptimisticState): Step<UndoOutcome> {
  if (undosLeft(state) === 0) return { state, send: [], outcome: "nothingToUndo" };
  if (isAwaiting(state)) {
    const last = state.buffered.at(-1);
    if (last !== undefined && last !== "undo") {
      const buffered = state.buffered.slice(0, -1);
      return { state: { ...state, buffered }, send: [], outcome: "applied" };
    }
    if (state.buffered.length >= MAX_BUFFERED_ACTIONS) {
      return { state, send: [], outcome: "nothingToUndo" };
    }
    return {
      state: { ...state, buffered: [...state.buffered, "undo"] },
      send: [],
      outcome: "buffered",
    };
  }

  const message: UndoMessage = { seq: state.history.state.moveCount };
  const sentSeqs = [...state.sentSeqs, message.seq];
  const undone = undoLast(state.history);
  if (undone === null) {
    return {
      state: { ...state, pendingUndo: message, sentSeqs },
      send: [message],
      outcome: "awaitingServer",
    };
  }
  return {
    state: {
      ...state,
      history: undone,
      unconfirmed: [...state.unconfirmed, message],
      sentSeqs,
    },
    send: [message],
    outcome: "applied",
  };
}

/** How often the player can press undo from here. */
export function undosLeft(state: OptimisticState): number {
  const known = state.history.past.length + state.earlierUndos;
  const awaited = (state.pendingReveal === null ? 0 : 1) - (state.pendingUndo === null ? 0 : 1);
  const buffered = state.buffered.reduce((sum, action) => sum + (action === "undo" ? -1 : 1), 0);
  return Math.max(0, known + awaited + buffered);
}

/** The player's penalty, with undos the server has not answered yet. */
export function shownPenaltyMs(state: OptimisticState, undoPenaltyMs: number): number {
  const unanswered =
    state.unconfirmed.filter((action) => !("move" in action)).length +
    (state.pendingUndo === null ? 0 : 1);
  return state.penaltyMs + unanswered * undoPenaltyMs;
}

/**
 * Fills in the cards of the pending move, then replays buffered actions. A reveal that does not
 * match the pending move (late or repeated) is ignored. "desync" means the cards did not fit: ask
 * the server for a fresh snapshot.
 */
export function receiveReveal(
  state: OptimisticState,
  message: MoveAcceptedMessage,
): Step<"applied" | "ignored" | "desync"> {
  if (state.unconfirmed.some(({ seq }) => seq === message.seq)) {
    return { state: confirm(state, message.seq), send: [], outcome: "applied" };
  }
  const pending = state.pendingReveal;
  if (pending === null || pending.seq !== message.seq)
    return { state, send: [], outcome: "ignored" };

  let view: VisibleState;
  try {
    view = applyMoveToView(state.history.state, pending.move, message.revealed);
  } catch {
    return { state, send: [], outcome: "desync" };
  }
  return replay(
    {
      ...confirm(state, message.seq),
      history: addToHistory(state.history, view),
      pendingReveal: null,
    },
    state.buffered,
  );
}

/** Confirms an undo, and takes over the server's state if we had no earlier view to go back to. */
export function receiveUndo(
  state: OptimisticState,
  message: UndoAcceptedMessage,
): Step<"applied" | "ignored"> {
  if (state.pendingUndo?.seq === message.seq) {
    return replay(fromServerState(message), state.buffered);
  }
  if (!state.unconfirmed.some(({ seq }) => seq === message.seq)) {
    return { state, send: [], outcome: "ignored" };
  }
  return {
    state: { ...confirm(state, message.seq), penaltyMs: message.penaltyMs },
    send: [],
    outcome: "applied",
  };
}

/** Replaces our state with the server's, unless the rejection is for something we did not send. */
export function receiveRejection(
  state: OptimisticState,
  message: MoveRejectedMessage,
): Step<"rolledBack" | "ignored"> {
  if (!state.sentSeqs.includes(message.seq)) return { state, send: [], outcome: "ignored" };
  return { state: fromServerState(message), send: [], outcome: "rolledBack" };
}

function isAwaiting(state: OptimisticState): boolean {
  return state.pendingReveal !== null || state.pendingUndo !== null;
}

/** The server answered `seq`, so it accepted that and everything before it. */
function confirm(state: OptimisticState, seq: number): OptimisticState {
  return {
    ...state,
    unconfirmed: state.unconfirmed.filter((action) => action.seq > seq),
    sentSeqs: state.sentSeqs.filter((sent) => sent > seq),
  };
}

function replay(state: OptimisticState, actions: OptimisticState["buffered"]): Step<"applied"> {
  let next: OptimisticState = { ...state, buffered: [] };
  const send: SentAction[] = [];
  for (const action of actions) {
    const step = action === "undo" ? playUndo(next) : playMove(next, action);
    next = step.state;
    send.push(...step.send);
  }
  return { state: next, send, outcome: "applied" };
}
