import type { MatchFormat } from "@solitaire-clash/shared";
import type { modeColors } from "../../ui/theme";

export type ModeId = keyof typeof modeColors;

export interface Mode {
  readonly id: ModeId;
  readonly name: string;
  /** What it is, in one short line. */
  readonly detail: string;
  /** Against someone else. Null for a game alone. */
  readonly format: MatchFormat | null;
  /** False shows "Coming soon": the mode can be selected and read about, but not played. */
  readonly ready: boolean;
}

/** From left to right in the dock. 1v1 has a neighbor on both sides, so it shows there is more. */
export const MODES: readonly Mode[] = [
  {
    id: "bestOf3",
    name: "Best of 3",
    detail: "First to win 2 games",
    format: "bestOf3",
    ready: false,
  },
  {
    id: "oneVsOne",
    name: "1v1",
    detail: "Race someone on the same deal",
    format: "single",
    ready: true,
  },
  {
    id: "timeLimit",
    name: "2-minute",
    detail: "Get the most cards home in time",
    format: "timeLimit",
    ready: false,
  },
  {
    id: "solo",
    name: "Solo",
    detail: "Practice at your own pace",
    format: null,
    ready: true,
  },
];

export const FIRST_SELECTED = MODES.findIndex((mode) => mode.id === "oneVsOne");
