import {
  applyMove,
  type Card,
  type GameState,
  isCleared,
  type Move,
} from "@solitaire-clash/shared";
import {
  AT_BASE,
  type CompactMove,
  createLayout,
  fromCardId,
  NOT_IN_TABLEAU,
  parentOf,
  toCardId,
  toPosition,
} from "./compact.ts";
import { SCORINGS, Search } from "./search.ts";

/** `positions` is how many positions were found, over all searches of the deal together. */
export type SolveResult =
  /**
   * `moves` wins the game: it was replayed through the shared rules engine. It is a reasonably
   * short line, NOT the shortest one.
   */
  | { readonly outcome: "solvable"; readonly moves: readonly Move[]; readonly positions: number }
  /** Proven: every position that can be reached was searched. */
  | { readonly outcome: "unsolvable"; readonly positions: number }
  /** The search limit was reached first. NEVER treat this as solvable. */
  | { readonly outcome: "unknown"; readonly positions: number };

export interface Solver {
  /** Solves the game from this state on, which may be the start or any later position. */
  solve(state: GameState): SolveResult;
}

export const DEFAULT_MAX_POSITIONS = 30_000;

/**
 * Creates a solver. It searches a deal up to three times, each time looking for a win in another
 * way, and each search gives up after finding `maxPositions` different positions.
 *
 * It uses about 40 bytes per position and keeps that memory, so use one solver for many deals.
 */
export function createSolver(maxPositions: number = DEFAULT_MAX_POSITIONS): Solver {
  const search = new Search(maxPositions);
  return {
    solve(state) {
      const layout = createLayout(state);
      const start = toPosition(state, layout);
      let positions = 0;
      for (const scoring of SCORINGS) {
        const result = search.run(layout, start, state.waste.length, scoring);
        positions += result.positions;
        if (result.outcome === "unsolvable") return { outcome: "unsolvable", positions };
        if (result.outcome === "solved") {
          return { outcome: "solvable", moves: toSharedMoves(state, result.line), positions };
        }
      }
      return { outcome: "unknown", positions };
    },
  };
}

/**
 * Plays the line on the shared rules engine, adding the draws and recycles. Throws unless every
 * move is legal and the game ends cleared, so a fault in the search can never let a deal through.
 */
export function toSharedMoves(start: GameState, line: readonly CompactMove[]): Move[] {
  const moves: Move[] = [];
  let state = start;
  const play = (move: Move) => {
    const result = applyMove(state, move);
    if (!result.ok) throw new Error(`The solver played an illegal move: ${result.reason}`);
    state = result.state;
    moves.push(move);
  };
  for (const compactMove of line) {
    const card = fromCardId(compactMove >> 2);
    const inTalon = (cards: readonly Card[]) => cards.some((other) => isSame(card, other));
    if (inTalon(state.stock) || inTalon(state.waste)) {
      const latest = moves.length + 2 * (state.stock.length + state.waste.length) + 1;
      while (!isSame(card, state.waste.at(-1))) {
        if (moves.length > latest) throw new Error("The solver played an unreachable card");
        play({ type: state.stock.length > 0 ? "draw" : "recycle" });
      }
    }
    play(toSharedMove(state, card, compactMove & 3));
  }
  if (!isCleared(state)) throw new Error("The solver's line does not clear the game");
  return moves;
}

/** `place` is the destination as in `CompactMove`. */
function toSharedMove(state: GameState, card: Card, place: number): Move {
  const from = state.tableau.findIndex(({ faceUp }) => faceUp.some((other) => isSame(card, other)));
  const fromWaste = isSame(card, state.waste.at(-1));
  if (place === NOT_IN_TABLEAU) {
    return fromWaste ? { type: "wasteToFoundation" } : { type: "tableauToFoundation", from };
  }
  const parent = place === AT_BASE ? undefined : fromCardId(parentOf(toCardId(card), place));
  const to = state.tableau.findIndex(({ faceUp }) =>
    parent === undefined ? faceUp.length === 0 : isSame(parent, faceUp.at(-1)),
  );
  if (fromWaste) return { type: "wasteToTableau", to };
  const column = state.tableau[from]?.faceUp;
  if (column === undefined) return { type: "foundationToTableau", suit: card.suit, to };
  const count = column.length - column.findIndex((other) => isSame(card, other));
  return { type: "tableauToTableau", from, to, count };
}

function isSame(a: Card, b: Card | undefined): boolean {
  return a.suit === b?.suit && a.rank === b.rank;
}
