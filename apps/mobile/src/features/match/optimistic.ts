/**
 * Optimistic moves for server matches, as pure functions.
 *
 * The contract's `applyMoveToView` needs the revealed cards, and only the server knows them. So:
 * - A move that reveals nothing (`revealCount` 0) is applied at once and sent.
 * - A move that reveals cards (every draw, every column flip) is sent at once and applied when its
 *   `moveAccepted` arrives. The UI can start the motion and the face-down half of the flip from
 *   `pendingReveal` meanwhile.
 * - Moves played while a reveal is pending are buffered in order and replayed through the normal
 *   path when it arrives. Legality is never guessed on an unknown card.
 * - On `moveRejected` the server's state replaces ours, and unconfirmed and buffered moves go.
 *
 * Every accepted move is answered with `moveAccepted`, which confirms it and the moves before it.
 *
 * Kept in one module on purpose: the contract now has placeholder cards (`predictMove` and
 * `fillRevealed`), which can replace the buffering here. Then only this file changes.
 */
import {
  applyMoveToView,
  type Move,
  type MoveAcceptedMessage,
  type MoveMessage,
  type MoveRejectedMessage,
  revealCount,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";

/** Inputs kept while a reveal is pending. More than this is a stuck connection, not fast play. */
export const MAX_BUFFERED_MOVES = 8;

export interface PendingReveal extends MoveMessage {
  /** How many cards the server will turn over, so the UI knows what to animate. */
  readonly count: number;
}

export interface OptimisticState {
  /** What the player sees: every applied move, unconfirmed ones included. */
  readonly view: VisibleState;
  /** Applied and sent, but not yet proven accepted. */
  readonly unconfirmed: readonly MoveMessage[];
  /** Sent and waiting for its cards. It is not in `view` yet. */
  readonly pendingReveal: PendingReveal | null;
  /** Played while a reveal was pending. Not sent yet. */
  readonly buffered: readonly Move[];
  /** Seqs sent since the server's state last replaced ours. A rejection must name one of them. */
  readonly sentSeqs: readonly number[];
}

export type PlayOutcome = "applied" | "awaitingReveal" | "buffered" | "illegal";

export interface Step<Outcome> {
  readonly state: OptimisticState;
  /** Move messages to send, in order. */
  readonly send: readonly MoveMessage[];
  readonly outcome: Outcome;
}

/** Starts over from a state the server sent (match start, reconnect, rejection). */
export function fromServerState(view: VisibleState): OptimisticState {
  return { view, unconfirmed: [], pendingReveal: null, buffered: [], sentSeqs: [] };
}

/** Plays a move the player chose. Moves come from `legalMoves`; illegal ones are refused. */
export function playMove(state: OptimisticState, move: Move): Step<PlayOutcome> {
  if (state.pendingReveal !== null) {
    if (state.buffered.length >= MAX_BUFFERED_MOVES) return { state, send: [], outcome: "illegal" };
    return {
      state: { ...state, buffered: [...state.buffered, move] },
      send: [],
      outcome: "buffered",
    };
  }
  if (validateMove(state.view, move) !== null) return { state, send: [], outcome: "illegal" };

  const message: MoveMessage = { seq: state.view.moveCount, move };
  const sentSeqs = [...state.sentSeqs, message.seq];
  const count = revealCount(state.view, move);
  if (count > 0) {
    return {
      state: { ...state, pendingReveal: { ...message, count }, sentSeqs },
      send: [message],
      outcome: "awaitingReveal",
    };
  }
  return {
    state: {
      ...state,
      view: applyMoveToView(state.view, move),
      unconfirmed: [...state.unconfirmed, message],
      sentSeqs,
    },
    send: [message],
    outcome: "applied",
  };
}

/**
 * Fills in the cards of the pending move, then replays buffered moves. A reveal that does not
 * match the pending move (late or repeated) is ignored. "desync" means the cards did not fit: ask
 * the server for a fresh snapshot.
 */
export function receiveReveal(
  state: OptimisticState,
  message: MoveAcceptedMessage,
): Step<"applied" | "ignored" | "desync"> {
  if (state.unconfirmed.some(({ seq }) => seq === message.seq)) {
    const unconfirmed = state.unconfirmed.filter(({ seq }) => seq > message.seq);
    return { state: { ...state, unconfirmed }, send: [], outcome: "applied" };
  }
  const pending = state.pendingReveal;
  if (pending === null || pending.seq !== message.seq)
    return { state, send: [], outcome: "ignored" };

  let view: VisibleState;
  try {
    view = applyMoveToView(state.view, pending.move, message.revealed);
  } catch {
    return { state, send: [], outcome: "desync" };
  }

  // The server played this seq, so it accepted every move before it too.
  let next: OptimisticState = {
    view,
    unconfirmed: [],
    pendingReveal: null,
    buffered: [],
    sentSeqs: state.sentSeqs.filter((seq) => seq > message.seq),
  };
  const send: MoveMessage[] = [];
  for (const move of state.buffered) {
    const step = playMove(next, move);
    next = step.state;
    send.push(...step.send);
  }
  return { state: next, send, outcome: "applied" };
}

/** Replaces our state with the server's, unless the rejection is for a move we did not send. */
export function receiveRejection(
  state: OptimisticState,
  message: MoveRejectedMessage,
): Step<"rolledBack" | "ignored"> {
  if (!state.sentSeqs.includes(message.seq)) return { state, send: [], outcome: "ignored" };
  return { state: fromServerState(message.state), send: [], outcome: "rolledBack" };
}
