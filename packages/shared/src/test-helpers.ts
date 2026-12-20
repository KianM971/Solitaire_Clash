import type { Card, Rank, Suit } from "./cards.ts";
import { createDeal } from "./deal.ts";
import { createRandom, type Seed } from "./random.ts";
import { applyMove, legalMoves, type Move } from "./rules.ts";
import { createGame, type GameState } from "./state.ts";

const SUIT_LETTERS: Record<string, Suit> = { C: "clubs", D: "diamonds", H: "hearts", S: "spades" };

/** "10H" is the ten of hearts, "1S" the ace of spades. */
export function card(text: string): Card {
  return { rank: Number(text.slice(0, -1)) as Rank, suit: SUIT_LETTERS[text.slice(-1)] as Suit };
}

export function cards(text: string): Card[] {
  return text.split(" ").filter(Boolean).map(card);
}

export function testSeed(number: number): Seed {
  return number.toString(16).padStart(64, "0");
}

interface Position {
  /** Each column as "face-down cards | face-up cards", bottom to top. */
  columns?: string[];
  foundations?: Partial<Record<Suit, number>>;
  stock?: string;
  waste?: string;
  drawCount?: 1 | 3;
}

export function position(options: Position): GameState {
  return {
    settings: { drawCount: options.drawCount ?? 1 },
    tableau: Array.from({ length: 7 }, (_, index) => {
      const [faceDown = "", faceUp = ""] = (options.columns?.[index] ?? "|").split("|");
      return { faceDown: cards(faceDown), faceUp: cards(faceUp) };
    }),
    foundations: { clubs: 0, diamonds: 0, hearts: 0, spades: 0, ...options.foundations },
    stock: cards(options.stock ?? ""),
    waste: cards(options.waste ?? ""),
    moveCount: 0,
  };
}

export function play(state: GameState, move: Move): GameState {
  const result = applyMove(state, move);
  if (!result.ok) throw new Error(`${JSON.stringify(move)} rejected: ${result.reason}`);
  return result.state;
}

export interface Step {
  before: GameState;
  move: Move;
  after: GameState;
  revealed: readonly Card[];
}

/** Plays random legal moves, preferring progress so that games reach deep positions. */
export function* randomGame(game: number, drawCount: 1 | 3, moves: number): Generator<Step> {
  let state = createGame(createDeal(testSeed(game)), { drawCount });
  const random = createRandom(testSeed(1_000_000 + game));
  for (let count = 0; count < moves; count++) {
    const legal = legalMoves(state);
    const good = legal.filter((move) => makesProgress(state, move));
    const pool = good.length > 0 && random() % 10 < 8 ? good : legal;
    const move = pool[random() % pool.length];
    if (move === undefined) return;
    const result = applyMove(state, move);
    if (!result.ok) throw new Error(`Legal move rejected: ${result.reason}`);
    yield { before: state, move, after: result.state, revealed: result.revealed };
    state = result.state;
  }
}

function makesProgress(state: GameState, move: Move): boolean {
  if (move.type !== "tableauToTableau") {
    return move.type.endsWith("ToFoundation") || move.type === "wasteToTableau";
  }
  const column = state.tableau[move.from];
  return column?.faceUp.length === move.count && column.faceDown.length > 0;
}
