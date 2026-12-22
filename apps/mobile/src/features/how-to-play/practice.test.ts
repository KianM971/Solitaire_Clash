import {
  createDeal,
  createGame,
  foundationCount,
  legalMoves,
  type Move,
  toVisibleState,
} from "@solitaire-clash/shared";
import { describe, expect, it } from "vitest";
import { GHOST_RACE_SEEDS } from "../../net/ghostRace.ts";
import { cardName } from "../board/cardFace.ts";
import { stockTapMoves, tapMoves } from "../board/moveIntents.ts";
import type { CardSource } from "../board/placements.ts";
import {
  detailOf,
  PRACTICE_SEED,
  type Practice,
  practiceView,
  pressButton,
  type Spot,
  STEPS,
  startPractice,
  tryMove,
} from "./practice.ts";

/** Does what each step asks, up to `step`. */
function practiceAt(step: number): Practice {
  let practice = startPractice();
  while (practice.step < step) {
    const does = STEPS[practice.step]?.does;
    practice =
      does?.type === "move" ? tryMove(practice, does.move).practice : pressButton(practice);
  }
  return practice;
}

/** The moves a tap on the highlighted spot can mean. */
function tapOn(practice: Practice, spot: Spot): readonly Move[] {
  const view = practiceView(practice);
  if (spot.pile === "stock") return stockTapMoves(view);
  const source: CardSource =
    spot.pile === "tableau"
      ? { ...spot, index: (view.tableau[spot.column]?.faceUp.length ?? 0) - 1 }
      : spot;
  return tapMoves(view, source);
}

describe("the practice deal", () => {
  it("is not a deal of the first race", () => {
    expect(GHOST_RACE_SEEDS).not.toContain(PRACTICE_SEED);
  });

  it("allows every step, and a tap on the highlighted spot does it", () => {
    let practice = startPractice();
    STEPS.forEach(({ does }, index) => {
      expect(practice.step).toBe(index);
      if (does.type === "move") {
        expect(tapOn(practice, does.from)).toEqual([does.move]);
        const result = tryMove(practice, does.move);
        expect(result.revealed).not.toBeNull();
        practice = result.practice;
      } else {
        practice = pressButton(practice);
      }
    });
    expect(practice.step).toBe(STEPS.length);
  });

  it("matches the texts", () => {
    const start = practiceView(startPractice());
    const names = [3, 4].map((column) => cardName(start.tableau[column]?.faceUp[0] as never));
    for (const name of names) expect(STEPS[0]?.detail).toContain(name);

    // "No move?" is true, and the card drawn is the ace the next step names.
    expect(legalMoves(practiceView(practiceAt(1)))).toEqual([{ type: "draw" }]);
    const ace = practiceView(practiceAt(2)).waste.at(-1);
    expect(STEPS[2]?.detail).toContain(cardName(ace as never));
  });
});

describe("the practice", () => {
  it("takes no other legal move, says so, and goes on after the right one", () => {
    const start = startPractice();
    const { practice, revealed } = tryMove(start, { type: "draw" });
    expect(revealed).toBeNull();
    expect(practice.game).toBe(start.game);
    expect(practice.step).toBe(0);
    expect(detailOf(practice)).toBe(`Not that one yet. ${STEPS[0]?.detail}`);

    const move = STEPS[0]?.does;
    if (move?.type !== "move") throw new Error("The first step is a move");
    const after = tryMove(practice, move.move).practice;
    expect(after.step).toBe(1);
    expect(detailOf(after)).toBe(STEPS[1]?.detail);
  });

  it("cannot get stuck: in every step each legal move is either the step's or changes nothing", () => {
    for (let step = 0; step < STEPS.length; step++) {
      const practice = practiceAt(step);
      const does = STEPS[step]?.does;
      for (const move of legalMoves(practiceView(practice))) {
        const next = tryMove(practice, move).practice;
        const wanted = does?.type === "move" && JSON.stringify(move) === JSON.stringify(does.move);
        expect(next.step).toBe(wanted ? step + 1 : step);
        if (!wanted) expect(next.game).toBe(practice.game);
      }
    }
  });

  it("really takes the ace back", () => {
    const before = practiceAt(3);
    expect(foundationCount(before.game.state)).toBe(1);
    const after = pressButton(before);
    expect(foundationCount(after.game.state)).toBe(0);
    expect(after.game.state).toEqual(practiceAt(2).game.state);
  });

  it("ignores the button while a move is asked for", () => {
    const start = startPractice();
    expect(pressButton(start)).toBe(start);
  });

  it("is a real deal", () => {
    expect(practiceView(startPractice())).toEqual(
      toVisibleState(createGame(createDeal(PRACTICE_SEED))),
    );
  });
});
