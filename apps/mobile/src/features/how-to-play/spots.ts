import type { PredictedState } from "@solitaire-clash/shared";
import {
  type BoardLayout,
  cardRect,
  foundationRect,
  type Rect,
  stockRect,
  tableauCardY,
  wasteRect,
} from "../board/layout";
import type { Spot } from "./practice";

/** Where a spot is on the board. In a column that is its top card. */
export function spotRect(layout: BoardLayout, view: PredictedState, spot: Spot): Rect {
  switch (spot.pile) {
    case "stock":
      return stockRect(layout);
    case "waste":
      return wasteRect(layout);
    case "foundation":
      return foundationRect(layout, spot.suit);
    case "tableau": {
      const down = view.tableau[spot.column]?.faceDownCount ?? 0;
      const up = view.tableau[spot.column]?.faceUp.length ?? 0;
      const y = tableauCardY(layout, down, up, Math.max(down + up - 1, 0));
      return cardRect(layout, layout.columnX[spot.column] ?? 0, y);
    }
  }
}
