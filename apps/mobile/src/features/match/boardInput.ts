/**
 * Turns taps on the placeholder board into moves by looking them up in the engine's `legalMoves`.
 * No rules here: it only filters and orders what the engine says is legal.
 */
import {
  legalMoves,
  type Move,
  type PredictedState,
  type Suit,
  TABLEAU_COLUMNS,
  validateMove,
} from "@solitaire-clash/shared";

export type BoardSource =
  | { readonly kind: "stock" }
  | { readonly kind: "waste" }
  /** The top `count` face-up cards of a column. */
  | { readonly kind: "tableau"; readonly column: number; readonly count: number }
  | { readonly kind: "foundation"; readonly suit: Suit };

export type BoardTarget =
  { readonly kind: "tableau"; readonly column: number } | { readonly kind: "foundation" };

/** Every legal move that takes cards from this source. */
export function movesFrom(view: PredictedState, source: BoardSource): Move[] {
  return legalMoves(view).filter((move) => takesFrom(move, source));
}

function takesFrom(move: Move, source: BoardSource): boolean {
  switch (source.kind) {
    case "stock":
      return move.type === "draw" || move.type === "recycle";
    case "waste":
      return move.type === "wasteToFoundation" || move.type === "wasteToTableau";
    case "tableau":
      return (
        (move.type === "tableauToFoundation" &&
          source.count === 1 &&
          move.from === source.column) ||
        (move.type === "tableauToTableau" &&
          move.from === source.column &&
          move.count === source.count)
      );
    case "foundation":
      return move.type === "foundationToTableau" && move.suit === source.suit;
  }
}

/** The legal move from this source to this target, if there is one. */
export function moveTo(
  view: PredictedState,
  source: BoardSource,
  target: BoardTarget,
): Move | null {
  return (
    movesFrom(view, source).find((move) =>
      target.kind === "foundation"
        ? move.type === "wasteToFoundation" || move.type === "tableauToFoundation"
        : "to" in move && move.to === target.column,
    ) ?? null
  );
}

/**
 * The move a single tap plays: the stock draws or recycles, a card goes to its foundation if it
 * can, otherwise onto the first column that is not empty, otherwise onto an empty one. Cards on a
 * foundation move only by choosing a target, so a tap never undoes progress by accident.
 */
export function tapMove(view: PredictedState, source: BoardSource): Move | null {
  if (source.kind === "foundation") return null;
  const moves = movesFrom(view, source);
  const toFoundation = moves.find(
    (move) => move.type === "wasteToFoundation" || move.type === "tableauToFoundation",
  );
  const onto = (empty: boolean) =>
    moves.find((move) => "to" in move && (view.tableau[move.to]?.faceUp.length === 0) === empty);
  return toFoundation ?? onto(false) ?? onto(true) ?? moves[0] ?? null;
}

/**
 * What a tap can mean, best first: the legal move, or every move that depends on a card the server
 * has not named yet. The match client plays the first one that turns out to be legal.
 */
export function tapMoves(view: PredictedState, source: BoardSource): Move[] {
  const move = tapMove(view, source);
  if (move !== null) return [move];
  if (source.kind === "stock" || source.kind === "foundation") return [];
  const columns = Array.from({ length: TABLEAU_COLUMNS }, (_, to) => to);
  const { kind } = source;
  const candidates: Move[] =
    kind === "waste"
      ? [
          { type: "wasteToFoundation" },
          ...columns.map((to): Move => ({ type: "wasteToTableau", to })),
        ]
      : [
          ...(source.count === 1
            ? [{ type: "tableauToFoundation", from: source.column } as const]
            : []),
          ...columns
            .filter((to) => to !== source.column)
            .map(
              (to): Move => ({
                type: "tableauToTableau",
                from: source.column,
                to,
                count: source.count,
              }),
            ),
        ];
  return candidates.filter((candidate) => validateMove(view, candidate) === "pending");
}
