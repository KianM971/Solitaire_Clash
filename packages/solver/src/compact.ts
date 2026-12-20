/**
 * A compact form of the game for the search. It holds no rules of its own that count: every winning
 * line is replayed through the shared engine (see solve.ts), and compact.test.ts checks that both
 * allow the same moves.
 *
 * Three ideas make it small and fast:
 *
 * 1. Drawing is not a move. With unlimited passes the player can always draw on to any reachable
 *    card of the talon (stock and waste together), so the search plays talon cards directly.
 * 2. A face-up card can only be in one of three places in the tableau: at the base of a column, or
 *    on one of the two cards of the next rank and the other color. So two bits per card describe
 *    the whole tableau. Which column is which does not matter for solving.
 * 3. All other cards are on the foundations, face down or in the talon, which follows from the
 *    foundation counts and the starting position.
 *
 * A position is therefore exactly 128 bits. Two positions with the same bits really are the same,
 * so a search that runs out of positions is a proof and not just very likely right.
 */
import type { Card, GameState, Rank, Suit } from "@solitaire-clash/shared";

/** (rank - 1) * 4 + suit, with the suits ordered as below. */
export type CardId = number;

/** Black suits are 0 and 1, red ones 2 and 3: `suit ^ 1` has the same color, `suit ^ 2` the other. */
const COMPACT_SUITS: readonly Suit[] = ["clubs", "spades", "diamonds", "hearts"];
const NO_CARD = -1;
const CARDS = 52;
const FIRST_KING = CARDS - 4;

/** Where a face-up tableau card lies. `ON_FIRST + n` is on the card of suit n of the other color. */
export const NOT_IN_TABLEAU = 0;
export const AT_BASE = 1;
export const ON_FIRST = 2;

/**
 * A card and where it goes: `card * 4 + place`. As a destination, `NOT_IN_TABLEAU` means the
 * foundation and `AT_BASE` an empty column. Cards lying on a tableau card move along with it.
 */
export type CompactMove = number;

/**
 * The 128 bits of a position. Words 0 to 2 and the low byte of word 3: two bits per card. Then in
 * word 3: the foundation counts (4 bits each) and a last byte, see `lastByte`.
 */
export type Position = Uint32Array;
export const POSITION_WORDS = 4;
const FOUNDATION_SHIFT = 8;
const LAST_BYTE = 2 ** 24;

/** What never changes during a game. */
export interface Layout {
  readonly drawCount: number;
  /** The face-down card directly under each card at the start, or NO_CARD. */
  readonly under: Int8Array;
  /** Waste from bottom to top, then stock in draw order: the order in which cards are drawn. */
  readonly talon: readonly CardId[];
}

export function toCardId(card: Card): CardId {
  return (card.rank - 1) * 4 + COMPACT_SUITS.indexOf(card.suit);
}

export function fromCardId(card: CardId): Card {
  return { suit: COMPACT_SUITS[card & 3] as Suit, rank: ((card >> 2) + 1) as Rank };
}

export function createLayout(state: GameState): Layout {
  const under = new Int8Array(CARDS).fill(NO_CARD);
  for (const { faceDown, faceUp } of state.tableau) {
    const cards = [...faceDown, ...faceUp.slice(0, 1)].map(toCardId);
    for (const [index, card] of cards.entries()) under[card] = cards[index - 1] ?? NO_CARD;
  }
  return {
    drawCount: state.settings.drawCount,
    under,
    talon: [...state.waste, ...[...state.stock].reverse()].map(toCardId),
  };
}

/** The position of a game that started with this layout. */
export function toPosition(state: GameState, layout: Layout): Position {
  const position = new Uint32Array(POSITION_WORDS);
  for (const { faceUp } of state.tableau) {
    for (const [index, card] of faceUp.entries()) {
      const parent = faceUp[index - 1];
      const place = parent === undefined ? AT_BASE : ON_FIRST + (toCardId(parent) & 1);
      flipPlace(position, toCardId(card), place);
    }
  }
  for (const [suit, name] of COMPACT_SUITS.entries()) {
    position[3] = at(position, 3) + (state.foundations[name] << (FOUNDATION_SHIFT + 4 * suit));
  }
  const talonSize = state.waste.length + state.stock.length;
  const waste = sameWaste(state.waste.length, talonSize, layout.drawCount);
  position[3] = at(position, 3) + lastByte(layout.drawCount, waste, NO_CARD) * LAST_BYTE;
  return position;
}

/**
 * How many draws and recycles it takes until the talon card at `index` is on top of the waste.
 * The card must be reachable.
 */
export function drawsNeeded(
  index: number,
  wasteSize: number,
  talonSize: number,
  drawCount: number,
): number {
  const target = index + 1;
  if (target === wasteSize) return 0;
  const ahead = target - wasteSize;
  if (ahead > 0 && (ahead % drawCount === 0 || target === talonSize)) {
    return Math.ceil(ahead / drawCount);
  }
  return Math.ceil((talonSize - wasteSize) / drawCount) + 1 + Math.ceil(target / drawCount);
}

/**
 * Waste sizes from which the same cards can be reached get the same number. With draw-1 that is
 * every size, with draw-3 those a fresh pass also stops at.
 */
function sameWaste(wasteSize: number, talonSize: number, drawCount: number): number {
  return wasteSize % drawCount === 0 || wasteSize === talonSize ? 0 : wasteSize;
}

/**
 * The last byte of a position. Draw-1: `mustUse` (see `CompactGame`), as the waste size does not
 * matter. Draw-3: the waste size, and the suit of `mustUse`, which is then always a card just taken
 * back from its foundation.
 */
function lastByte(drawCount: number, wasteSize: number, mustUse: CardId): number {
  if (drawCount === 1) return mustUse + 1;
  return wasteSize * 8 + (mustUse === NO_CARD ? 0 : (mustUse & 3) + 1);
}

/** One position, unpacked: lists its moves and plays them. Reused for speed. */
export class CompactGame {
  /** Moves found by the last `findMoves`. */
  readonly moves: CompactMove[] = [];
  /** Cards left in the talon, in draw order. */
  readonly talon: CardId[] = [];
  faceDownCount = 0;
  foundationCount = 0;

  private readonly layout: Layout;
  private readonly position: Position = new Uint32Array(POSITION_WORDS);
  private readonly places = new Uint8Array(CARDS);
  /** 1 for face-up cards with another card on them. */
  private readonly covered = new Uint8Array(CARDS);
  /** Cards per suit, in the order of `CardId`. */
  readonly foundations = new Uint8Array(4);
  private emptyColumns = 0;
  private wasteSize = 0;
  /**
   * The card that the last move was for, or NO_CARD. The next move must put a card on it, play it
   * to its foundation or take back a card from a foundation. See `cardToUse`.
   */
  private mustUse = NO_CARD;

  constructor(layout: Layout) {
    this.layout = layout;
  }

  /** Loads the position that starts at `offset` in `positions`. */
  load(positions: Uint32Array, offset = 0): void {
    const { position, places, covered, foundations, talon } = this;
    for (let word = 0; word < POSITION_WORDS; word++) position[word] = at(positions, offset + word);

    const last = at(position, 3);
    this.foundationCount = 0;
    for (let suit = 0; suit < 4; suit++) {
      const count = (last >>> (FOUNDATION_SHIFT + 4 * suit)) & 15;
      foundations[suit] = count;
      this.foundationCount += count;
    }
    const tail = last >>> 24;
    this.wasteSize = 0;
    this.mustUse = tail - 1;
    if (this.layout.drawCount > 1) {
      const suit = (tail & 7) - 1;
      this.wasteSize = tail >> 3;
      this.mustUse = suit === -1 ? NO_CARD : at(foundations, suit) * 4 + suit;
    }

    covered.fill(0);
    this.emptyColumns = 7;
    let faceUpCount = 0;
    for (let card = 0; card < CARDS; card++) {
      const place = (at(position, card >> 4) >>> ((card & 15) * 2)) & 3;
      places[card] = place;
      if (place === NOT_IN_TABLEAU) continue;
      faceUpCount++;
      if (place === AT_BASE) this.emptyColumns--;
      else covered[parentOf(card, place)] = 1;
    }

    talon.length = 0;
    for (const card of this.layout.talon) if (this.isUnplayed(card)) talon.push(card);
    this.faceDownCount = CARDS - this.foundationCount - faceUpCount - talon.length;
  }

  /**
   * Lists the moves worth trying. With `prune` off it lists every legal move that does something.
   *
   * Pruning never loses a win: if the position can be won, it can be won in the fewest moves with a
   * line that has none of the pruned moves. The reasons are given at each rule.
   */
  findMoves(prune = true): void {
    const { moves, talon, places, layout } = this;
    moves.length = 0;
    if (prune && this.mustUse === NO_CARD && this.findSafeMove()) return;

    const onlyOnto = prune ? this.mustUse : NO_CARD;

    for (let card = 0; card < CARDS; card++) {
      const place = at(places, card);
      if (place === NOT_IN_TABLEAU) continue;
      if (at(this.covered, card) === 0 && this.isNextOnFoundation(card)) {
        if (onlyOnto === NO_CARD || onlyOnto === card) moves.push(card * 4 + NOT_IN_TABLEAU);
      }
      if (place !== AT_BASE && prune && !this.isUncoveringUseful(card, place)) continue;
      // A king moves to an empty column only to turn over the card under it. Without one the
      // position would stay the same.
      const toEmpty = place === AT_BASE && this.coversFaceDown(card);
      this.addTableauMoves(card, place, toEmpty, onlyOnto);
    }

    const { drawCount } = layout;
    for (let index = 0; index < talon.length; index++) {
      const target = index + 1;
      const reachable =
        target % drawCount === 0 ||
        target === talon.length ||
        (target >= this.wasteSize && (target - this.wasteSize) % drawCount === 0);
      if (!reachable) continue;
      const card = talon[index] as CardId;
      if (onlyOnto === NO_CARD && this.isNextOnFoundation(card)) {
        moves.push(card * 4 + NOT_IN_TABLEAU);
      }
      if (prune && drawCount === 1 && !this.canBeCovered(card)) continue;
      this.addTableauMoves(card, NOT_IN_TABLEAU, true, onlyOnto);
    }

    for (let suit = 0; suit < 4; suit++) {
      const rank = at(this.foundations, suit);
      if (rank === 0 || (prune && this.isSafe(suit, rank))) continue;
      const card = (rank - 1) * 4 + suit;
      if (prune && !this.canBeCovered(card)) continue;
      this.addTableauMoves(card, NOT_IN_TABLEAU, true, NO_CARD);
    }
  }

  /** Writes the position after `move` to `target` at `offset`. */
  play(move: CompactMove, target: Uint32Array, offset = 0): void {
    const card = move >> 2;
    const destination = move & 3;
    const place = at(this.places, card);
    const foundationBit = 2 ** (FOUNDATION_SHIFT + 4 * (card & 3));
    for (let word = 0; word < POSITION_WORDS; word++) {
      target[offset + word] = at(this.position, word);
    }
    const last = offset + 3;
    let waste = this.wasteSize;
    if (place !== NOT_IN_TABLEAU) {
      if (this.turnsCard(move)) flipPlace(target, at(this.layout.under, card), AT_BASE, offset);
    } else if (this.isUnplayed(card)) {
      const index = this.talon.indexOf(card);
      waste = sameWaste(index, this.talon.length - 1, this.layout.drawCount);
    } else {
      target[last] = at(target, last) - foundationBit;
    }
    flipPlace(target, card, place ^ destination, offset);
    if (destination === NOT_IN_TABLEAU) target[last] = at(target, last) + foundationBit;
    const tail = lastByte(this.layout.drawCount, waste, this.cardToUse(move));
    target[last] = (at(target, last) % LAST_BYTE) + tail * LAST_BYTE;
  }

  /**
   * Some moves are never urgent, because the card stays available: taking a card back from a
   * foundation, taking one from the talon to the tableau (draw-1), and moving a card from one
   * tableau card to another. They only prepare the next use of one card: the one that was put
   * down, or in the last case the one that was uncovered. So they can wait until just before that
   * use. Taking back cards may come in between, to reach a lower one that is needed.
   *
   * With draw-3 the talon does change what can be reached, and there is no room to store the
   * uncovered card, so only the first kind counts.
   */
  private cardToUse(move: CompactMove): CardId {
    const card = move >> 2;
    const place = at(this.places, card);
    if ((move & 3) === NOT_IN_TABLEAU || place === AT_BASE) return NO_CARD;
    if (place === NOT_IN_TABLEAU) {
      return this.layout.drawCount === 1 || !this.isUnplayed(card) ? card : NO_CARD;
    }
    return this.layout.drawCount === 1 ? parentOf(card, place) : NO_CARD;
  }

  /** Whether the move turns over a face-down card. */
  turnsCard(move: CompactMove): boolean {
    const card = move >> 2;
    return at(this.places, card) === AT_BASE && this.coversFaceDown(card);
  }

  /**
   * Finds one move to the foundation that can only help, and lists just that one.
   *
   * A card is safe if every lower card that could ever need a place on it can go straight to the
   * foundation instead. Any win from before the move then works after it too, skipping the moves
   * of such cards. With draw-3, taking a card from the talon changes which others can be reached,
   * so there only tableau cards qualify.
   */
  private findSafeMove(): boolean {
    for (let suit = 0; suit < 4; suit++) {
      const rank = at(this.foundations, suit) + 1;
      if (rank > 13 || !this.isSafe(suit, rank)) continue;
      const card = (rank - 1) * 4 + suit;
      const available =
        at(this.places, card) !== NOT_IN_TABLEAU
          ? at(this.covered, card) === 0
          : this.layout.drawCount === 1 && this.talon.includes(card);
      if (!available) continue;
      this.moves.push(card * 4 + NOT_IN_TABLEAU);
      return true;
    }
    return false;
  }

  private isSafe(suit: number, rank: number): boolean {
    const { foundations } = this;
    return (
      at(foundations, suit ^ 2) >= rank - 2 &&
      at(foundations, suit ^ 3) >= rank - 2 &&
      at(foundations, suit ^ 1) >= rank - 3
    );
  }

  /**
   * Moving a card from one tableau card to another only helps if the uncovered card is used: it
   * goes to the foundation, or the other card that fits on it goes there. The move can wait while
   * neither is possible because that other card is still face down.
   */
  private isUncoveringUseful(card: CardId, place: number): boolean {
    return this.isNextOnFoundation(parentOf(card, place)) || !this.isFaceDown(card ^ 1);
  }

  /** Whether one of the two cards that fit on this card is not face down. */
  private canBeCovered(card: CardId): boolean {
    const suit = (card & 2) ^ 2;
    const rankBelow = (card >> 2) - 1;
    return (
      rankBelow >= 0 &&
      !(this.isFaceDown(rankBelow * 4 + suit) && this.isFaceDown(rankBelow * 4 + suit + 1))
    );
  }

  private isFaceDown(card: CardId): boolean {
    return this.isUnplayed(card) && !this.talon.includes(card);
  }

  private addTableauMoves(card: CardId, from: number, toEmpty: boolean, onlyOnto: CardId): void {
    if (card >= FIRST_KING) {
      if (toEmpty && onlyOnto === NO_CARD && this.emptyColumns > 0) {
        this.moves.push(card * 4 + AT_BASE);
      }
      return;
    }
    for (let place = ON_FIRST; place < ON_FIRST + 2; place++) {
      const parent = parentOf(card, place);
      if (place === from || at(this.places, parent) === NOT_IN_TABLEAU) continue;
      if (at(this.covered, parent) === 1) continue;
      if (onlyOnto === NO_CARD || onlyOnto === parent) this.moves.push(card * 4 + place);
    }
  }

  private isNextOnFoundation(card: CardId): boolean {
    return at(this.foundations, card & 3) === card >> 2;
  }

  /** Whether the card is face down or in the talon. Once it has been played it never returns. */
  private isUnplayed(card: CardId): boolean {
    return at(this.places, card) === NOT_IN_TABLEAU && at(this.foundations, card & 3) <= card >> 2;
  }

  private coversFaceDown(base: CardId): boolean {
    const under = at(this.layout.under, base);
    return under !== NO_CARD && this.isUnplayed(under);
  }
}

/** The card that a card with this place lies on. */
export function parentOf(card: CardId, place: number): CardId {
  const otherColor = (card & 2) ^ 2;
  return ((card >> 2) + 1) * 4 + otherColor + place - ON_FIRST;
}

/** Changes the two place bits of a card. */
function flipPlace(position: Uint32Array, card: CardId, bits: number, offset = 0): void {
  const word = offset + (card >> 4);
  position[word] = at(position, word) ^ (bits << ((card & 15) * 2));
}

function at(numbers: Uint32Array | Uint8Array | Int8Array, index: number): number {
  return numbers[index] as number;
}
