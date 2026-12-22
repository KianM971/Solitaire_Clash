import {
  type Card,
  type Move,
  type Seed,
  type Suit,
  toVisibleState,
  type VisibleState,
} from "@solitaire-clash/shared";
import { playMove, type SinglePlayerGame, startGame, undo } from "../single-player/game";

/**
 * The introduction's practice board: a real offline game in which only the move of the current step
 * is taken. The text always describes the board, however the player got there.
 */

/**
 * A deal that fits the steps: the first one is the only move on the board, after it only the stock
 * is left, and the stock's first card is an ace. Not one of the ghost race's deals.
 */
export const PRACTICE_SEED: Seed = (39693).toString(16).padStart(64, "0");

export type Spot =
  | { readonly pile: "tableau"; readonly column: number }
  | { readonly pile: "stock" }
  | { readonly pile: "waste" }
  | { readonly pile: "foundation"; readonly suit: Suit };

export interface Step {
  readonly text: string;
  /** What to do now, or one more line if there is nothing to do. */
  readonly detail?: string;
  readonly does:
    | { readonly type: "move"; readonly move: Move; readonly from: Spot; readonly to?: Spot }
    | { readonly type: "undo" }
    | { readonly type: "look"; readonly at: "opponent" | "clock" };
}

export const STEPS: readonly Step[] = [
  {
    text: "Build down, switching red and black.",
    detail: "Tap the 7 of diamonds, or drag it onto the 8 of spades.",
    does: {
      type: "move",
      move: { type: "tableauToTableau", from: 3, to: 4, count: 1 },
      from: { pile: "tableau", column: 3 },
      to: { pile: "tableau", column: 4 },
    },
  },
  {
    text: "No move? Draw a card.",
    detail: "Tap the stock at the top right.",
    does: { type: "move", move: { type: "draw" }, from: { pile: "stock" } },
  },
  {
    text: "Aces start the four piles at the top. Fill them to win.",
    detail: "Tap the Ace of hearts.",
    does: {
      type: "move",
      move: { type: "wasteToFoundation" },
      from: { pile: "waste" },
      to: { pile: "foundation", suit: "hearts" },
    },
  },
  {
    text: "Undo is free here. In Ranked it costs 2 seconds.",
    detail: "Tap Undo to take the ace back.",
    does: { type: "undo" },
  },
  {
    text: "This is your opponent, on the same deal. You never see their cards.",
    detail: "The bar grows with every card they put on the top piles.",
    does: { type: "look", at: "opponent" },
  },
  {
    text: "First to clear wins. Matches against others earn rewards.",
    does: { type: "look", at: "clock" },
  },
];

export interface Practice {
  readonly game: SinglePlayerGame;
  /** Index in `STEPS`. Equal to its length once the practice is over. */
  readonly step: number;
  /** Moves in this step that were legal, but not the one asked for. */
  readonly misses: number;
}

export function startPractice(): Practice {
  return { game: startGame(PRACTICE_SEED), step: 0, misses: 0 };
}

export function practiceView(practice: Practice): VisibleState {
  return toVisibleState(practice.game.state);
}

/** What the player tries on the board. `revealed` is null if the move was not taken. */
export function tryMove(
  practice: Practice,
  move: Move,
): { readonly practice: Practice; readonly revealed: readonly Card[] | null } {
  const does = STEPS[practice.step]?.does;
  if (does?.type === "move" && sameMove(does.move, move)) {
    // The practice has no clock.
    const result = playMove(practice.game, move, 0);
    if (result.ok) {
      return { practice: nextStep(practice, result.game), revealed: result.revealed };
    }
  }
  return { practice: { ...practice, misses: practice.misses + 1 }, revealed: null };
}

/** The button of the steps that are not a move: takes the last move back, or goes on. */
export function pressButton(practice: Practice): Practice {
  const does = STEPS[practice.step]?.does;
  if (does?.type === "look") return nextStep(practice, practice.game);
  if (does?.type !== "undo") return practice;
  const previous = undo(practice.game);
  return previous === null ? practice : nextStep(practice, previous);
}

function nextStep(practice: Practice, game: SinglePlayerGame): Practice {
  return { game, step: practice.step + 1, misses: 0 };
}

function sameMove(a: Move, b: Move): boolean {
  const fields = Object.entries(a);
  const other = new Map<string, unknown>(Object.entries(b));
  return fields.length === other.size && fields.every(([key, value]) => other.get(key) === value);
}

/** The second line on the screen: what to do, or a gentle reminder after a different move. */
export function detailOf(practice: Practice): string | undefined {
  const detail = STEPS[practice.step]?.detail;
  return practice.misses > 0 && detail !== undefined ? `Not that one yet. ${detail}` : detail;
}
