import { type Card, isRed, KING, type Rank, SUITS, type Suit } from "./cards.ts";
import {
  type Foundations,
  type GameState,
  TABLEAU_COLUMNS,
  type TableauColumn,
  type VisibleColumn,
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
 */
export function validateMove(state: GameState | VisibleState, move: Move): MoveRejection | null {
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
export function legalMoves(state: GameState | VisibleState): Move[] {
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

/** How many cards the server will reveal if this legal move is played. */
export function revealCount(state: GameState | VisibleState, move: Move): number {
  if (move.type === "draw") return Math.min(state.settings.drawCount, stockSize(state));
  return flippedColumn(state, move) === null ? 0 : 1;
}

/**
 * Plays a legal move on the client's view of the game.
 *
 * If `revealCount` is 0, call it at once without `revealed`. Otherwise call it with the cards from
 * the server's `cardRevealed` message. Throws if the move is illegal or the number of cards is wrong.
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

function stockSize(state: GameState | VisibleState): number {
  return "stock" in state ? state.stock.length : state.stockCount;
}

function columnAt(state: GameState, index: number): TableauColumn;
function columnAt(state: GameState | VisibleState, index: number): TableauColumn | VisibleColumn;
function columnAt(state: GameState | VisibleState, index: number): TableauColumn | VisibleColumn {
  const column = state.tableau[index];
  if (column === undefined) throw new Error(`No tableau column ${index}`);
  return column;
}

function foundationTop(foundations: Foundations, suit: Suit): Card | undefined {
  const rank = foundations[suit];
  return rank === 0 ? undefined : { suit, rank: rank as Rank };
}

function checkFoundation(
  state: GameState | VisibleState,
  card: Card | undefined,
): MoveRejection | null {
  if (card === undefined) return "noCard";
  return card.rank === state.foundations[card.suit] + 1 ? null : "doesNotFit";
}

function checkTableau(
  state: GameState | VisibleState,
  card: Card | undefined,
  to: number,
): MoveRejection | null {
  if (card === undefined) return "noCard";
  const target = columnAt(state, to).faceUp.at(-1);
  const fits =
    target === undefined
      ? card.rank === KING
      : card.rank === target.rank - 1 && isRed(card.suit) !== isRed(target.suit);
  return fits ? null : "doesNotFit";
}

/** The column whose top face-down card is turned over by this move, or null. */
function flippedColumn(state: GameState | VisibleState, move: Move): number | null {
  if (move.type !== "tableauToFoundation" && move.type !== "tableauToTableau") return null;
  const column = columnAt(state, move.from);
  const count = move.type === "tableauToTableau" ? move.count : 1;
  const hidden = "faceDown" in column ? column.faceDown.length : column.faceDownCount;
  return hidden > 0 && column.faceUp.length === count ? move.from : null;
}

/** Every column's face-up cards after a legal move, before any face-down card is turned over. */
function faceUpAfter(state: GameState | VisibleState, move: Move): readonly (readonly Card[])[] {
  const columns = state.tableau.map((column) => column.faceUp);
  const take = (from: number, count: number) => {
    const cards = columns[from] ?? [];
    columns[from] = cards.slice(0, -count);
    return cards.slice(-count);
  };
  const put = (to: number, cards: readonly (Card | undefined)[]) => {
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
      put(move.to, [foundationTop(state.foundations, move.suit)]);
      break;
  }
  return columns;
}

function foundationsAfter(state: GameState | VisibleState, move: Move): Foundations {
  const { foundations } = state;
  if (move.type === "foundationToTableau") {
    return { ...foundations, [move.suit]: foundations[move.suit] - 1 };
  }
  let card: Card | undefined;
  if (move.type === "wasteToFoundation") card = state.waste.at(-1);
  if (move.type === "tableauToFoundation") card = columnAt(state, move.from).faceUp.at(-1);
  return card === undefined ? foundations : { ...foundations, [card.suit]: card.rank };
}

function wasteAfter(
  state: GameState | VisibleState,
  move: Move,
  revealed: readonly Card[],
): readonly Card[] {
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
