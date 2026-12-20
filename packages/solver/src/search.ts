import { DECK_SIZE } from "@solitaire-clash/shared";
import {
  CompactGame,
  type CompactMove,
  drawsNeeded,
  type Layout,
  NOT_IN_TABLEAU,
  POSITION_WORDS,
  type Position,
} from "./compact.ts";

export type SearchResult =
  | { readonly outcome: "solved"; readonly line: CompactMove[]; readonly positions: number }
  /** Every reachable position was searched. */
  | { readonly outcome: "unsolvable"; readonly positions: number }
  /** The limit was reached first. */
  | { readonly outcome: "unknown"; readonly positions: number };

/**
 * How promising a position is, as a sum of costs. Lower is better. This only decides how fast a win
 * is found and how long it is, never whether the result is right.
 */
export interface Scoring {
  /** Per move made so far. Draws and recycles count too. */
  readonly move: number;
  readonly faceDownCard: number;
  readonly cardNotOnFoundation: number;
  readonly talonCard: number;
  /** Per card between the highest and the lowest foundation. */
  readonly unevenFoundations: number;
}

/**
 * Deals that one of these gets lost in are often easy for another. Out of 12 that were tried on 500
 * deals, these three together solved the most: 86%, against 76% for the best single one. All 12
 * together reached 87%.
 */
export const SCORINGS = [
  { move: 1, faceDownCard: 8, cardNotOnFoundation: 4, talonCard: 2, unevenFoundations: 5 },
  { move: 0, faceDownCard: 4, cardNotOnFoundation: 4, talonCard: 2, unevenFoundations: 2 },
  { move: 1, faceDownCard: 2, cardNotOnFoundation: 4, talonCard: 2, unevenFoundations: 5 },
] as const satisfies readonly Scoring[];

/** Costs from this number on share the last bucket. */
const BUCKETS = 2048;

/**
 * Best-first search: always continues from the most promising position found so far, and never
 * visits a position twice. Keeps its memory between searches, so use one instance for many deals.
 */
export class Search {
  private readonly maxPositions: number;
  private readonly positions: Uint32Array;
  private readonly parents: Int32Array;
  private readonly moves: Uint8Array;
  /** Real moves from the start, counting draws and recycles. */
  private readonly depths: Uint16Array;
  private readonly wasteSizes: Uint8Array;
  /** The next position in the same bucket, or -1. */
  private readonly nextInBucket: Int32Array;
  private readonly buckets = new Int32Array(BUCKETS);
  /** Hash table of position numbers + 1. 0 is a free slot. */
  private readonly table: Int32Array;
  private count = 0;

  constructor(maxPositions: number) {
    if (!Number.isInteger(maxPositions) || maxPositions < 1) {
      throw new Error("The position limit must be a whole number from 1");
    }
    this.maxPositions = maxPositions;
    this.positions = new Uint32Array((maxPositions + 1) * POSITION_WORDS);
    this.parents = new Int32Array(maxPositions);
    this.moves = new Uint8Array(maxPositions);
    this.depths = new Uint16Array(maxPositions);
    this.wasteSizes = new Uint8Array(maxPositions);
    this.nextInBucket = new Int32Array(maxPositions);
    this.table = new Int32Array(2 ** Math.ceil(Math.log2(maxPositions * 2)));
  }

  /** `prune: false` also tries moves known to be useless. Only for checking the pruning. */
  run(
    layout: Layout,
    start: Position,
    wasteSize: number,
    scoring: Scoring = SCORINGS[0],
    prune = true,
  ): SearchResult {
    const { buckets, positions } = this;
    const game = new CompactGame(layout);
    buckets.fill(-1);
    this.table.fill(0);
    positions.set(start);
    this.count = 0;
    this.addIfNew();
    this.parents[0] = -1;
    this.depths[0] = 0;
    this.wasteSizes[0] = wasteSize;
    this.nextInBucket[0] = -1;
    buckets[0] = 0;

    let lowest = 0;
    while (lowest < buckets.length) {
      const current = at(buckets, lowest);
      if (current === -1) {
        lowest++;
        continue;
      }
      buckets[lowest] = at(this.nextInBucket, current);
      game.load(positions, current * POSITION_WORDS);
      if (game.foundationCount === DECK_SIZE) {
        return { outcome: "solved", line: this.lineTo(current), positions: this.count };
      }
      game.findMoves(prune);
      for (const move of game.moves) {
        if (this.count === this.maxPositions) return { outcome: "unknown", positions: this.count };
        const child = this.count;
        game.play(move, positions, child * POSITION_WORDS);
        if (!this.addIfNew()) continue;

        const fromTalon = game.talon.indexOf(move >> 2);
        const depth = at(this.depths, current) + 1;
        let waste = at(this.wasteSizes, current);
        let draws = 0;
        if (fromTalon >= 0) {
          draws = drawsNeeded(fromTalon, waste, game.talon.length, layout.drawCount);
          waste = fromTalon;
        }
        this.parents[child] = current;
        this.moves[child] = move;
        this.depths[child] = depth + draws;
        this.wasteSizes[child] = waste;

        // The draws for this move count only for the positions after it. That solves a few more deals.
        const bucket = Math.min(
          scoring.move * depth + remainingCost(scoring, game, move, fromTalon >= 0),
          BUCKETS - 1,
        );
        this.nextInBucket[child] = at(buckets, bucket);
        buckets[bucket] = child;
        if (bucket < lowest) lowest = bucket;
      }
    }
    return { outcome: "unsolvable", positions: this.count };
  }

  /** Keeps the position written after the last one, unless it was seen before. */
  private addIfNew(): boolean {
    const { positions, table } = this;
    const offset = this.count * POSITION_WORDS;
    const a = at(positions, offset);
    const b = at(positions, offset + 1);
    const c = at(positions, offset + 2);
    const d = at(positions, offset + 3);
    let hash = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77);
    hash = Math.imul(hash ^ (hash >>> 15), 0xc2b2ae3d) ^ Math.imul(c, 0x27d4eb2f);
    hash = Math.imul(hash ^ (hash >>> 13), 0x165667b1) ^ Math.imul(d, 0x9e3779b1);
    hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
    hash ^= hash >>> 13;

    const mask = table.length - 1;
    for (let slot = hash & mask; ; slot = (slot + 1) & mask) {
      const entry = at(table, slot);
      if (entry === 0) {
        table[slot] = ++this.count;
        return true;
      }
      const other = (entry - 1) * POSITION_WORDS;
      if (
        at(positions, other) === a &&
        at(positions, other + 1) === b &&
        at(positions, other + 2) === c &&
        at(positions, other + 3) === d
      ) {
        return false;
      }
    }
  }

  private lineTo(position: number): CompactMove[] {
    const line: CompactMove[] = [];
    for (let step = position; step > 0; step = at(this.parents, step)) {
      line.push(at(this.moves, step));
    }
    return line.reverse();
  }
}

/** The part of a position's cost that does not depend on the moves made to reach it. */
function remainingCost(
  scoring: Scoring,
  game: CompactGame,
  move: CompactMove,
  fromTalon: boolean,
): number {
  const playedSuit = (move & 3) === NOT_IN_TABLEAU ? (move >> 2) & 3 : -1;
  let lowest = 13;
  let highest = 0;
  let total = 0;
  for (let suit = 0; suit < 4; suit++) {
    const count = at(game.foundations, suit) + (suit === playedSuit ? 1 : 0);
    lowest = Math.min(lowest, count);
    highest = Math.max(highest, count);
    total += count;
  }
  return (
    scoring.faceDownCard * (game.faceDownCount - (game.turnsCard(move) ? 1 : 0)) +
    scoring.cardNotOnFoundation * (DECK_SIZE - total) +
    scoring.talonCard * (game.talon.length - (fromTalon ? 1 : 0)) +
    scoring.unevenFoundations * (highest - lowest)
  );
}

function at(numbers: Uint32Array | Int32Array | Uint16Array | Uint8Array, index: number): number {
  return numbers[index] as number;
}
