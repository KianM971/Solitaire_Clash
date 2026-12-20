import {
  applyMove,
  createDeal,
  createGame,
  createRandom,
  type GameState,
  legalMoves,
  type Move,
  type Seed,
} from "@solitaire-clash/shared";

/** An obviously artificial seed. Never use a real one in a test: this repo is public. */
export function testSeed(number: number): Seed {
  return number.toString(16).padStart(64, "0");
}

export function testGame(number: number, drawCount: 1 | 3 = 1): GameState {
  return createGame(createDeal(testSeed(number)), { drawCount });
}

export function play(state: GameState, move: Move): GameState {
  const result = applyMove(state, move);
  if (!result.ok) throw new Error(`${JSON.stringify(move)} rejected: ${result.reason}`);
  return result.state;
}

/** Plays random legal moves, mostly useful ones so that games get far. */
export function* randomGame(
  game: number,
  drawCount: 1 | 3,
  moves: number,
): Generator<{ before: GameState; move: Move; after: GameState }> {
  let before = testGame(game, drawCount);
  const random = createRandom(testSeed(1_000_000 + game));
  for (let count = 0; count < moves; count++) {
    const legal = legalMoves(before);
    const good = legal.filter((move) => isUseful(before, move));
    const pool = good.length > 0 && random() % 10 < 8 ? good : legal;
    const move = pool[random() % pool.length];
    if (move === undefined) return;
    const after = play(before, move);
    yield { before, move, after };
    before = after;
  }
}

function isUseful(state: GameState, move: Move): boolean {
  if (move.type !== "tableauToTableau") {
    return move.type.endsWith("ToFoundation") || move.type === "wasteToTableau";
  }
  const column = state.tableau[move.from];
  return column?.faceUp.length === move.count && column.faceDown.length > 0;
}
