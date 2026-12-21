/**
 * Optimistic moves and undo for server matches, as pure functions.
 *
 * - Every legal move is shown at once with the contract's `predictMove` and sent. Cards it turns
 *   over are `PendingCard`s until `moveAccepted` names them.
 * - A move that depends on a pending card waits: `validateMove` answers "pending", because legality
 *   is never guessed. What the player does after it waits too, so the order is kept.
 * - An undo goes back to the kept earlier view at once. After a reconnect or a rejection there are
 *   no earlier views, only the server's `undoCount`: then the undo waits for `undoAccepted`.
 * - On `moveRejected` the server's state replaces ours, and unconfirmed and waiting actions go.
 */
import {
  addToHistory,
  type ClientCard,
  fillRevealed,
  type GameHistory,
  type Move,
  type MoveAcceptedMessage,
  type MoveMessage,
  type MoveRejectedMessage,
  type PredictedState,
  predictMove,
  type Rank,
  startHistory,
  type UndoAcceptedMessage,
  type UndoMessage,
  undoLast,
  type VisibleState,
  validateMove,
} from "@solitaire-clash/shared";
import { cardId, NO_VIEW_KEYS, type ViewKeys, viewKey } from "../board/cardFace.ts";

/** Actions kept while they wait for a card or a state. More than this is a stuck connection, not fast play. */
export const MAX_BUFFERED_ACTIONS = 8;

/** A `move` or an `undo` message. */
export type SentAction = MoveMessage | UndoMessage;

interface WaitingMove {
  /** Best first. The first legal one is played. */
  readonly options: readonly Move[];
  /**
   * View key of the card the player touched, null for the stock. Moves name places, not cards: if
   * another card is there by then, for example after a second tap, the move is dropped.
   */
  readonly touched: string | null;
}

export interface OptimisticState {
  /** What the player sees, unconfirmed moves included, and the earlier views an undo goes back to. */
  readonly history: GameHistory<PredictedState>;
  /** Undos the server allows beyond the kept views: moves from before its state replaced ours. */
  readonly earlierUndos: number;
  /** The server's total. `shownPenaltyMs` adds the undos it has not answered yet. */
  readonly penaltyMs: number;
  /** Applied and sent, but not yet proven accepted. */
  readonly unconfirmed: readonly SentAction[];
  /** Sent without a kept view to go back to. Waiting for the server's state. */
  readonly pendingUndo: UndoMessage | null;
  /** Waiting for a card or for `pendingUndo`, so not sent yet. Undos always come before moves. */
  readonly buffered: readonly (WaitingMove | "undo")[];
  /** Seqs sent since the server's state last replaced ours. A rejection must name one of them. */
  readonly sentSeqs: readonly number[];
  /** For the board, so a card that was shown before we knew it keeps its view. */
  readonly viewKeys: ViewKeys;
}

export type PlayOutcome = "applied" | "buffered" | "illegal";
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
export function fromServerState(
  { state, undoCount, penaltyMs }: ServerGame,
  /** From the state it replaces, so the cards on the board keep their views. */
  viewKeys: ViewKeys = NO_VIEW_KEYS,
): OptimisticState {
  return {
    history: startHistory<PredictedState>(state),
    earlierUndos: undoCount,
    penaltyMs,
    unconfirmed: [],
    pendingUndo: null,
    buffered: [],
    sentSeqs: [],
    viewKeys,
  };
}

/**
 * Plays the first legal move of `options`. One that depends on a card we do not know yet waits; its
 * alternatives count only then, once the card is known (a tap on a pending card, for example).
 */
export function playMove(state: OptimisticState, options: readonly Move[]): Step<PlayOutcome> {
  const view = state.history.state;
  if (state.pendingUndo === null && state.buffered.length === 0) {
    const verdicts = options.map((move) => validateMove(view, move));
    const move = options[verdicts.indexOf(null)];
    if (move !== undefined) {
      const message: MoveMessage = { seq: view.moveCount, move };
      return {
        state: {
          ...state,
          history: addToHistory(state.history, predictMove(view, move)),
          unconfirmed: [...state.unconfirmed, message],
          sentSeqs: [...state.sentSeqs, message.seq],
        },
        send: [message],
        outcome: "applied",
      };
    }
    if (!verdicts.includes("pending")) return { state, send: [], outcome: "illegal" };
  }
  if (state.buffered.length >= MAX_BUFFERED_ACTIONS) return { state, send: [], outcome: "illegal" };
  return {
    state: {
      ...state,
      buffered: [...state.buffered, { options, touched: touchedCard(state, options) }],
    },
    send: [],
    outcome: "buffered",
  };
}

/** Takes back the last thing the player did. A move that still waits is simply dropped. */
export function playUndo(state: OptimisticState): Step<UndoOutcome> {
  if (undosLeft(state) === 0) return { state, send: [], outcome: "nothingToUndo" };
  const last = state.buffered.at(-1);
  if (last !== undefined && last !== "undo") {
    const buffered = state.buffered.slice(0, -1);
    return { state: { ...state, buffered }, send: [], outcome: "applied" };
  }
  if (state.pendingUndo !== null) {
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
  const awaited = state.pendingUndo === null ? 0 : -1;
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
 * Fills in the cards a move turned over, in the current view and in the kept ones, then plays what
 * waited for them. An answer to a move we did not send, or a repeated one, is ignored. "desync"
 * means the cards did not fit: ask the server for a fresh snapshot.
 */
export function receiveReveal(
  state: OptimisticState,
  { seq, revealed }: MoveAcceptedMessage,
): Step<"applied" | "ignored" | "desync"> {
  if (!state.unconfirmed.some((action) => action.seq === seq)) {
    return { state, send: [], outcome: "ignored" };
  }
  const { history } = state;
  try {
    const filled = {
      state: fillRevealed(history.state, seq, revealed),
      past: history.past.map((view) => fillRevealed(view, seq, revealed)),
    };
    const named = revealed.map((card, index) => [
      cardId(card),
      viewKey({ pendingSeq: seq, index }),
    ]);
    const viewKeys = { ...state.viewKeys, ...Object.fromEntries(named) };
    return replay({ ...confirm(state, seq), history: filled, viewKeys }, state.buffered);
  } catch {
    return { state, send: [], outcome: "desync" };
  }
}

/** Confirms an undo, and takes over the server's state if we had no earlier view to go back to. */
export function receiveUndo(
  state: OptimisticState,
  message: UndoAcceptedMessage,
): Step<"applied" | "ignored"> {
  if (state.pendingUndo?.seq === message.seq) {
    return replay(fromServerState(message, state.viewKeys), state.buffered);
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
  return { state: fromServerState(message, state.viewKeys), send: [], outcome: "rolledBack" };
}

/** The server answered `seq`, so it accepted that and everything before it. */
function confirm(state: OptimisticState, seq: number): OptimisticState {
  return {
    ...state,
    unconfirmed: state.unconfirmed.filter((action) => action.seq > seq),
    sentSeqs: state.sentSeqs.filter((sent) => sent > seq),
  };
}

/** The view key of the card these moves take. All options of one touch take the same card. */
function touchedCard(state: OptimisticState, [move]: readonly Move[]): string | null {
  const { waste, tableau, foundations } = state.history.state;
  let card: ClientCard | undefined;
  switch (move?.type) {
    case "wasteToFoundation":
    case "wasteToTableau":
      card = waste.at(-1);
      break;
    case "tableauToFoundation":
      card = tableau[move.from]?.faceUp.at(-1);
      break;
    case "tableauToTableau":
      card = tableau[move.from]?.faceUp.at(-move.count);
      break;
    case "foundationToTableau":
      card = { suit: move.suit, rank: foundations[move.suit] as Rank };
      break;
  }
  return card === undefined ? null : viewKey(card, state.viewKeys);
}

/** Plays waiting actions in order. The first one that still has to wait holds back the rest. */
function replay(state: OptimisticState, actions: OptimisticState["buffered"]): Step<"applied"> {
  let next: OptimisticState = { ...state, buffered: [] };
  const send: SentAction[] = [];
  for (const action of actions) {
    if (action !== "undo" && action.touched !== touchedCard(next, action.options)) continue;
    const step = action === "undo" ? playUndo(next) : playMove(next, action.options);
    next = step.state;
    send.push(...step.send);
  }
  return { state: next, send, outcome: "applied" };
}
