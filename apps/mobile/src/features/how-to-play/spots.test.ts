import { expect, it } from "vitest";
import { computeLayout } from "../board/layout.ts";
import { computePlacements } from "../board/placements.ts";
import { practiceView, startPractice, tryMove } from "./practice.ts";
import { spotRect } from "./spots.ts";

const layout = computeLayout(393, 560);

it("frames the top card of a column and of the waste, where the board draws them", () => {
  const start = startPractice();
  const moved = tryMove(start, { type: "tableauToTableau", from: 3, to: 4, count: 1 }).practice;
  const drawn = tryMove(moved, { type: "draw" }).practice;
  for (const practice of [start, drawn]) {
    const view = practiceView(practice);
    const placements = computePlacements(view, layout);
    view.tableau.forEach((column, index) => {
      const top = placements.find(
        ({ source }) =>
          source?.pile === "tableau" &&
          source.column === index &&
          source.index === column.faceUp.length - 1,
      );
      expect(spotRect(layout, view, { pile: "tableau", column: index })).toMatchObject({
        x: top?.x,
        y: top?.y,
      });
    });
  }
  const view = practiceView(drawn);
  const waste = computePlacements(view, layout).find(({ source }) => source?.pile === "waste");
  expect(spotRect(layout, view, { pile: "waste" })).toMatchObject({ x: waste?.x, y: waste?.y });
});
