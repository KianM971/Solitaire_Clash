import { type Card, DECK_SIZE, SUITS, type Suit } from "./cards.ts";

export const TABLEAU_COLUMNS = 7;

export interface GameSettings {
  /** How many cards one draw turns over. Passes through the stock are unlimited. */
  readonly drawCount: 1 | 3;
}

export const DEFAULT_SETTINGS: GameSettings = { drawCount: 1 };

/** The rank on top of each foundation, which is also its number of cards. 0 means empty. */
export type Foundations = Readonly<Record<Suit, number>>;

/** Cards run from the bottom of the pile to the top, so the last one is the playable one. */
export interface TableauColumn {
  readonly faceDown: readonly Card[];
  /** Empty only if the whole column is empty: a face-down card on top is turned over at once. */
  readonly faceUp: readonly Card[];
}

/**
 * The complete game, including hidden cards. SERVER ONLY in matches: send `toVisibleState` instead.
 * The client may hold one only for offline single-player games.
 */
export interface GameState {
  readonly settings: GameSettings;
  readonly tableau: readonly TableauColumn[];
  readonly foundations: Foundations;
  /** The last card is drawn next. */
  readonly stock: readonly Card[];
  /** The last card is on top and is the only playable one. */
  readonly waste: readonly Card[];
  /** Accepted moves and undos so far, so it never goes down. Also the `seq` of the next one. */
  readonly moveCount: number;
}

export interface VisibleColumn {
  readonly faceDownCount: number;
  readonly faceUp: readonly Card[];
}

/** What a player may know about their own game. Hidden cards appear only as counts. */
export interface VisibleState {
  readonly settings: GameSettings;
  readonly tableau: readonly VisibleColumn[];
  readonly foundations: Foundations;
  readonly stockCount: number;
  /** Cards drawn since the last recycle. The player has seen all of them. */
  readonly waste: readonly Card[];
  readonly moveCount: number;
}

/**
 * A card the client knows is face up, but not yet which one: the server has not answered yet.
 * `pendingSeq` is the `seq` of the move that turned it over, `index` its place in `revealed`.
 */
export interface PendingCard {
  readonly pendingSeq: number;
  readonly index: number;
}

export type ClientCard = Card | PendingCard;

export function isPending(card: ClientCard): card is PendingCard {
  return "pendingSeq" in card;
}

/** The client's view while it plays ahead of the server. Every `VisibleState` is also one. */
export interface PredictedState extends Omit<VisibleState, "tableau" | "waste"> {
  readonly tableau: readonly {
    readonly faceDownCount: number;
    readonly faceUp: readonly ClientCard[];
  }[];
  readonly waste: readonly ClientCard[];
}

/**
 * What a player may know about an opponent's game. Both players have the same deal, so anything
 * that shows which move was played gives away hidden cards: "waste to column 4" tells what fits
 * there. That is why the face-up cards, the stock and the waste are not even counted here.
 */
export interface BoardShape {
  /** One total. Counts per suit would give away which cards the opponent has found. */
  readonly foundationCount: number;
  /** Face-down cards left in each column. */
  readonly faceDownCounts: readonly number[];
}

/** Deals a shuffled deck: column 1 gets one card, column 7 gets seven, the rest is the stock. */
export function createGame(
  deck: readonly Card[],
  settings: GameSettings = DEFAULT_SETTINGS,
): GameState {
  if (deck.length !== DECK_SIZE) throw new Error(`A deck needs ${DECK_SIZE} cards`);

  const columns: Card[][] = Array.from({ length: TABLEAU_COLUMNS }, () => []);
  let next = 0;
  for (let row = 0; row < TABLEAU_COLUMNS; row++) {
    for (const column of columns.slice(row)) column.push(deck[next++] as Card);
  }
  return {
    settings,
    tableau: columns.map((cards) => ({ faceDown: cards.slice(0, -1), faceUp: cards.slice(-1) })),
    foundations: { clubs: 0, diamonds: 0, hearts: 0, spades: 0 },
    stock: deck.slice(next).reverse(),
    waste: [],
    moveCount: 0,
  };
}

/** Lists every field on purpose, so a field added to GameState is never sent by accident. */
export function toVisibleState(state: GameState): VisibleState {
  return {
    settings: { drawCount: state.settings.drawCount },
    tableau: state.tableau.map((column) => ({
      faceDownCount: column.faceDown.length,
      faceUp: column.faceUp,
    })),
    foundations: state.foundations,
    stockCount: state.stock.length,
    waste: state.waste,
    moveCount: state.moveCount,
  };
}

export function toBoardShape(state: GameState): BoardShape {
  return {
    foundationCount: foundationCount(state),
    faceDownCounts: state.tableau.map((column) => column.faceDown.length),
  };
}

export function foundationCount(state: GameState | PredictedState): number {
  return SUITS.reduce((total, suit) => total + state.foundations[suit], 0);
}

export function isCleared(state: GameState | PredictedState): boolean {
  return foundationCount(state) === DECK_SIZE;
}
