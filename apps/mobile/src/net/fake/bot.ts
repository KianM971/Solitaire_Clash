import { legalMoves, type Move, type VisibleState } from "@solitaire-clash/shared";

/** Passes through the stock without any other move before the bot gives up. */
const MAX_IDLE_RECYCLES = 2;

export interface BotMemory {
  /** Recycles since the bot last made a move other than draw or recycle. */
  idleRecycles: number;
}

/**
 * Picks the scripted opponent's next move from the engine's legal moves. It looks only at what the
 * bot can see, never at its face-down cards. Returns null when it has nothing useful left to do.
 *
 * This is a stand-in opponent for the fake server, not a solver: it prefers foundations, then
 * moves that turn a card over, then the waste, then the stock.
 */
export function chooseBotMove(view: VisibleState, memory: BotMemory): Move | null {
  const moves = legalMoves(view);
  const pick = (test: (move: Move) => boolean) => moves.find(test) ?? null;

  const move =
    pick((m) => m.type === "tableauToFoundation" || m.type === "wasteToFoundation") ??
    pick((m) => m.type === "tableauToTableau" && turnsCardOver(view, m)) ??
    pick((m) => m.type === "wasteToTableau") ??
    pick((m) => m.type === "draw") ??
    (memory.idleRecycles < MAX_IDLE_RECYCLES ? pick((m) => m.type === "recycle") : null);

  if (move === null) return null;
  if (move.type === "recycle") memory.idleRecycles++;
  else if (move.type !== "draw") memory.idleRecycles = 0;
  return move;
}

function turnsCardOver(view: VisibleState, move: Move): boolean {
  if (move.type !== "tableauToTableau") return false;
  const column = view.tableau[move.from];
  return column !== undefined && column.faceDownCount > 0 && column.faceUp.length === move.count;
}
