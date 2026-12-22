import { modeColors } from "../../ui/theme";

export interface ModePage {
  readonly name: string;
  readonly color: string;
  /** On the chip. Only a picture: the name stands below it. */
  readonly mark: string;
  /** Take this line out once the mode can be played. */
  readonly comingSoon?: true;
  readonly lines: readonly string[];
}

/** What is different in each mode, in a few short lines. */
export const MODE_PAGES: readonly ModePage[] = [
  {
    name: "1v1",
    color: modeColors.oneVsOne,
    mark: "1v1",
    lines: [
      "One race on the same deal. First to clear it wins.",
      "Against a friend you have 10 minutes. If time runs out, the most cards on the foundations wins.",
      "If that is equal too, whoever got there first wins.",
    ],
  },
  {
    name: "Best of 3",
    color: modeColors.bestOf3,
    mark: "3",
    comingSoon: true,
    lines: [
      "Up to three games against a friend, with a new deal each time. Two wins take the series.",
      "You have 10 minutes per game and 10 seconds between games.",
      "A draw counts for nobody. After game 3, more wins takes the series.",
      "Resigning gives up one game. Leaving loses the series.",
    ],
  },
  {
    name: "2-minute",
    color: modeColors.timeLimit,
    mark: "2:00",
    comingSoon: true,
    lines: [
      "Two minutes, against a friend or alone.",
      "Few players clear a deal that fast, so the most cards on the foundations usually wins.",
      "Alone you try to beat your own best.",
    ],
  },
  {
    name: "Solo",
    color: modeColors.solo,
    mark: "\u2660\uFE0E",
    lines: [
      "No opponent and no time limit. Works offline.",
      "Undo as often as you like.",
      "Solo games do not earn rewards.",
    ],
  },
];
