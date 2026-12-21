import { type Card, isRed, KING, type Rank, SUITS, type Suit } from "./cards.ts";
import {
  type ClientCard,
  type Foundations,
  type GameState,
  isCleared,
  isPending,
  type PredictedState,
  TABLEAU_COLUMNS,
  type TableauColumn,
  type VisibleState,
} from "./state.ts";

/** Columns are numbered 0 to 6 from the left. */
export type Move =
  | { readonly type: "draw" }
  /** Turns the waste back into the stock. Only possible when the stock is empty. */
  | { readonly type: "recycle" }
  | { readonly type: "wasteToFoundation" }
  | { readonly type: "wasteToTableau"; readonly to: number }
  | { readonly type: "tableauToFoundation"; readonly from: number }
  /** Moves the top `count` face-up cards of a column together. */
  | {
      readonly type: "tableauToTableau";
      readonly from: number;
      readonly to: number;
      readonly count: number;
    }
  | { readonly type: "foundationToTableau"; readonly suit: Suit; readonly to: number };

export type MoveRejection =
  /** Not a well-formed move. */
  | "malformed"
  /** There is no such card to move, or nothing to draw or recycle. */
  | "noCard"
  /** Recycling while the stock still has cards. */
  | "stockNotEmpty"
  /** The card may not be placed there. */
  | "doesNotFit";

export type MoveResult =
  | {
      readonly ok: true;
      readonly state: GameState;
      /** Cards this move turned face up, in the order they were turned. Send these to the player. */
      readonly revealed: readonly Card[];
    }
  | { readonly ok: false; readonly reason: MoveRejection };

/** Checks the shape of untrusted input. It does not check whether the move is legal. */
export function isMove(value: unknown): value is Move {
  if (typeof value !== "object" || value === null) return false;
  const move = value as Record<string, unknown>;
  const fieldCount = Object.keys(move).length;
  switch (move.type) {
    case "draw":
    case "recycle":
    case "wasteToFoundation":
      return fieldCount === 1;
    case "wasteToTableau":
      return fieldCount === 2 && isColumn(move.to);
    case "tableauToFoundation":
      return fieldCount === 2 && isColumn(move.from);
    case "tableauToTableau":
      return (
        fieldCount === 4 &&
        isColumn(move.from) &&
        isColumn(move.to) &&
        Number.isInteger(move.count) &&
        (move.count as number) >= 1 &&
        (move.count as number) <= KING
      );
    case "foundationToTableau":
      return fieldCount === 3 && SUITS.includes(move.suit as Suit) && isColumn(move.to);
    default:
      return false;
  }
}

/**
 * Returns why a move is not allowed, or null if it is legal.
 *
 * Legality depends only on what the player can see, so client and server get the same answer and a
 * rejection never gives away a hidden card.
 *
 * "pending" means the client cannot tell yet, because the card to move or the card to put it on is
 * still a `PendingCard`. Ask again once `fillRevealed` has filled it in.
 */
export function validateMove(state: GameState | VisibleState, move: Move): MoveRejection | null;
export function validateMove(
  state: GameState | PredictedState,
  move: Move,
): MoveRejection | "pending" | null;
export function validateMove(
  state: GameState | PredictedState,
  move: Move,
): MoveRejection | "pending" | null {
  if (!isMove(move)) return "malformed";
  switch (move.type) {
    case "draw":
      return stockSize(state) > 0 ? null : "noCard";
    case "recycle":
      if (stockSize(state) > 0) return "stockNotEmpty";
      return state.waste.length > 0 ? null : "noCard";
    case "wasteToFoundation":
      return checkFoundation(state, state.waste.at(-1));
    case "wasteToTableau":
      return checkTableau(state, state.waste.at(-1), move.to);
    case "tableauToFoundation":
      return checkFoundation(state, columnAt(state, move.from).faceUp.at(-1));
    case "tableauToTableau":
      return checkTableau(state, columnAt(state, move.from).faceUp.at(-move.count), move.to);
    case "foundationToTableau":
      return checkTableau(state, foundationTop(state.foundations, move.suit), move.to);
  }
}

/** Every legal move. Use it for tap-to-move, hints and the solver. */
export function legalMoves(state: GameState | PredictedState): Move[] {
  const columns = Array.from({ length: TABLEAU_COLUMNS }, (_, index) => index);
  const candidates: Move[] = [
    { type: "draw" },
    { type: "recycle" },
    { type: "wasteToFoundation" },
    ...columns.map((from): Move => ({ type: "tableauToFoundation", from })),
    ...columns.map((to): Move => ({ type: "wasteToTableau", to })),
    ...columns.flatMap((from) =>
      columnAt(state, from).faceUp.flatMap((_, index) =>
        columns.map((to): Move => ({ type: "tableauToTableau", from, to, count: index + 1 })),
      ),
    ),
    ...SUITS.flatMap((suit) =>
      columns.map((to): Move => ({ type: "foundationToTableau", suit, to })),
    ),
  ];
  return candidates.filter((move) => validateMove(state, move) === null);
}

/** Plays a move on the full game. Used by the server, and by the client for offline games. */
export function applyMove(state: GameState, move: Move): MoveResult {
  const reason = validateMove(state, move);
  if (reason !== null) return { ok: false, reason };

  const flipped = flippedColumn(state, move);
  let stock = state.stock;
  let revealed: readonly Card[] = [];
  if (move.type === "draw") {
    const left = state.stock.length - revealCount(state, move);
    revealed = state.stock.slice(left).reverse();
    stock = state.stock.slice(0, left);
  } else if (move.type === "recycle") {
    stock = [...state.waste].reverse();
  } else if (flipped !== null) {
    revealed = columnAt(state, flipped).faceDown.slice(-1);
  }

  const faceUp = faceUpAfter(state, move);
  return {
    ok: true,
    revealed,
    state: {
      settings: state.settings,
      tableau: state.tableau.map((column, index) =>
        index === flipped
          ? { faceDown: column.faceDown.slice(0, -1), faceUp: revealed }
          : { faceDown: column.faceDown, faceUp: faceUp[index] ?? [] },
      ),
      foundations: foundationsAfter(state, move),
      stock,
      waste: wasteAfter(state, move, revealed),
      moveCount: state.moveCount + 1,
    },
  };
}

/**
 * True once `nextAutoMove` is certain to clear the deal: nothing is face down in the tableau. With
 * Draw-3 the order of the stock can still block it, so then the stock and waste must be empty too.
 */
export function canAutoComplete(view: PredictedState): boolean {
  return (
    !isCleared(view) &&
    view.tableau.every((column) => column.faceDownCount === 0) &&
    (view.settings.drawCount === 1 || view.stockCount + view.waste.length === 0)
  );
}

/**
 * The next move of an auto-complete: a card to a foundation if one fits, otherwise the next card
 * from the stock. Null if there is none, or if it depends on a card that is still pending.
 */
export function nextAutoMove(view: PredictedState): Move | null {
  const candidates: Move[] = [
    ...view.tableau.map((_, from): Move => ({ type: "tableauToFoundation", from })),
    { type: "wasteToFoundation" },
    { type: "draw" },
    { type: "recycle" },
  ];
  for (const move of candidates) {
    const verdict = validateMove(view, move);
    if (verdict === null) return move;
    if (verdict === "pending") return null;
  }
  return null;
}

/** How many cards the server will reveal if this legal move is played. */
export function revealCount(state: GameState | PredictedState, move: Move): number {
  if (move.type === "draw") return Math.min(state.settings.drawCount, stockSize(state));
  return flippedColumn(state, move) === null ? 0 : 1;
}

/**
 * Plays a legal move on the client's view of the game, with the `revealed` cards from the server's
 * `moveAccepted`. Throws if the move is illegal or the number of cards is wrong.
 *
 * To show a move before the server has answered, use `predictMove`.
 */
export function applyMoveToView(
  view: VisibleState,
  move: Move,
  revealed: readonly Card[] = [],
): VisibleState {
  const reason = validateMove(view, move);
  if (reason !== null) throw new Error(`Illegal move: ${reason}`);
  if (revealed.length !== revealCount(view, move)) {
    throw new Error(`Expected ${revealCount(view, move)} revealed cards, got ${revealed.length}`);
  }

  return playOnView(view, move, revealed);
}

/**
 * Plays a legal move on the client's view at once, without waiting for the server. Cards it turns
 * over are `PendingCard`s until `fillRevealed` replaces them. Throws if `validateMove` does not
 * return null.
 */
export function predictMove(view: PredictedState, move: Move): PredictedState {
  const reason = validateMove(view, move);
  if (reason !== null) throw new Error(`Illegal move: ${reason}`);
  const pendingSeq = view.moveCount;
  const pending = Array.from({ length: revealCount(view, move) }, (_, index) => ({
    pendingSeq,
    index,
  }));
  return playOnView<ClientCard>(view, move, pending);
}

/**
 * Replaces the pending cards of the move `seq` with the `revealed` cards of its `moveAccepted`.
 * Returns the same view if it has none, for example because they were recycled or undone. Views
 * kept for undo can have pending cards too, so fill in those as well.
 */
export function fillRevealed(
  view: PredictedState,
  seq: number,
  revealed: readonly Card[],
): PredictedState {
  const isMine = (card: ClientCard) => isPending(card) && card.pendingSeq === seq;
  const fill = (cards: readonly ClientCard[]) =>
    cards.map((card) => {
      if (!isPending(card) || card.pendingSeq !== seq) return card;
      const known = revealed[card.index];
      if (known === undefined) throw new Error(`No card ${card.index} revealed by move ${seq}`);
      return known;
    });
  if (!view.waste.some(isMine) && !view.tableau.some((column) => column.faceUp.some(isMine))) {
    return view;
  }
  return {
    ...view,
    tableau: view.tableau.map((column) => ({ ...column, faceUp: fill(column.faceUp) })),
    waste: fill(view.waste),
  };
}

/** `VisibleState` and `PredictedState` differ only in what a face-up card can be. */
interface View<C extends ClientCard> extends Omit<PredictedState, "tableau" | "waste"> {
  readonly tableau: readonly { readonly faceDownCount: number; readonly faceUp: readonly C[] }[];
  readonly waste: readonly C[];
}

function playOnView<C extends ClientCard>(view: View<C>, move: Move, revealed: readonly C[]) {
  const flipped = flippedColumn(view, move);
  const faceUp = faceUpAfter(view, move);
  let stockCount = view.stockCount;
  if (move.type === "draw") stockCount -= revealed.length;
  if (move.type === "recycle") stockCount = view.waste.length;

  return {
    settings: view.settings,
    tableau: view.tableau.map((column, index) =>
      index === flipped
        ? { faceDownCount: column.faceDownCount - 1, faceUp: revealed }
        : { faceDownCount: column.faceDownCount, faceUp: faceUp[index] ?? [] },
    ),
    foundations: foundationsAfter(view, move),
    stockCount,
    waste: wasteAfter(view, move, revealed),
    moveCount: view.moveCount + 1,
  };
}

function isColumn(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < TABLEAU_COLUMNS;
}

function stockSize(state: GameState | PredictedState): number {
  return "stock" in state ? state.stock.length : state.stockCount;
}

type ClientColumn = PredictedState["tableau"][number];

function columnAt(state: GameState, index: number): TableauColumn;
function columnAt(state: GameState | PredictedState, index: number): TableauColumn | ClientColumn;
function columnAt(state: GameState | PredictedState, index: number): TableauColumn | ClientColumn {
  const column = state.tableau[index];
  if (column === undefined) throw new Error(`No tableau column ${index}`);
  return column;
}

function foundationTop(foundations: Foundations, suit: Suit): Card | undefined {
  const rank = foundations[suit];
  return rank === 0 ? undefined : { suit, rank: rank as Rank };
}

function checkFoundation(
  state: GameState | PredictedState,
  card: ClientCard | undefined,
): MoveRejection | "pending" | null {
  if (card === undefined) return "noCard";
  if (isPending(card)) return "pending";
  return card.rank === state.foundations[card.suit] + 1 ? null : "doesNotFit";
}

function checkTableau(
  state: GameState | PredictedState,
  card: ClientCard | undefined,
  to: number,
): MoveRejection | "pending" | null {
  if (card === undefined) return "noCard";
  const target = columnAt(state, to).faceUp.at(-1);
  if (isPending(card) || (target !== undefined && isPending(target))) return "pending";
  const fits =
    target === undefined
      ? card.rank === KING
      : card.rank === target.rank - 1 && isRed(card.suit) !== isRed(target.suit);
  return fits ? null : "doesNotFit";
}

/** The column whose top face-down card is turned over by this move, or null. */
function flippedColumn(state: GameState | PredictedState, move: Move): number | null {
  if (move.type !== "tableauToFoundation" && move.type !== "tableauToTableau") return null;
  const column = columnAt(state, move.from);
  const count = move.type === "tableauToTableau" ? move.count : 1;
  const hidden = "faceDown" in column ? column.faceDown.length : column.faceDownCount;
  return hidden > 0 && column.faceUp.length === count ? move.from : null;
}

/** Every column's face-up cards after a legal move, before any face-down card is turned over. */
function faceUpAfter<C extends ClientCard>(
  state: Pick<View<C>, "foundations" | "waste"> & {
    readonly tableau: readonly { readonly faceUp: readonly C[] }[];
  },
  move: Move,
): readonly (readonly C[])[] {
  const columns = state.tableau.map((column) => column.faceUp);
  const take = (from: number, count: number) => {
    const cards = columns[from] ?? [];
    columns[from] = cards.slice(0, -count);
    return cards.slice(-count);
  };
  const put = (to: number, cards: readonly (C | undefined)[]) => {
    columns[to] = [...(columns[to] ?? []), ...cards.filter((card) => card !== undefined)];
  };
  switch (move.type) {
    case "tableauToFoundation":
      take(move.from, 1);
      break;
    case "tableauToTableau":
      put(move.to, take(move.from, move.count));
      break;
    case "wasteToTableau":
      put(move.to, [state.waste.at(-1)]);
      break;
    case "foundationToTableau":
      put(move.to, [foundationTop(state.foundations, move.suit) as C | undefined]);
      break;
  }
  return columns;
}

function foundationsAfter(state: GameState | PredictedState, move: Move): Foundations {
  const { foundations } = state;
  if (move.type === "foundationToTableau") {
    return { ...foundations, [move.suit]: foundations[move.suit] - 1 };
  }
  let card: ClientCard | undefined;
  if (move.type === "wasteToFoundation") card = state.waste.at(-1);
  if (move.type === "tableauToFoundation") card = columnAt(state, move.from).faceUp.at(-1);
  if (card === undefined || isPending(card)) return foundations;
  return { ...foundations, [card.suit]: card.rank };
}

function wasteAfter<C extends ClientCard>(
  state: { readonly waste: readonly C[] },
  move: Move,
  revealed: readonly C[],
): readonly C[] {
  switch (move.type) {
    case "draw":
      return [...state.waste, ...revealed];
    case "recycle":
      return [];
    case "wasteToFoundation":
    case "wasteToTableau":
      return state.waste.slice(0, -1);
    default:
      return state.waste;
  }
}
