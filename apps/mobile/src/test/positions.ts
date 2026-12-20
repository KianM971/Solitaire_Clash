import type { Card, GameState, Rank, Suit } from "@solitaire-clash/shared";

const SUIT_LETTERS: Record<string, Suit> = { C: "clubs", D: "diamonds", H: "hearts", S: "spades" };

/** "10H" is the ten of hearts, "1S" the ace of spades. */
export function card(text: string): Card {
  return { rank: Number(text.slice(0, -1)) as Rank, suit: SUIT_LETTERS[text.slice(-1)] as Suit };
}

export function cards(text: string): Card[] {
  return text.split(" ").filter(Boolean).map(card);
}

export function testSeed(number: number): string {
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

/** Builds a test position. It does not check that the position could happen in a real game. */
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
