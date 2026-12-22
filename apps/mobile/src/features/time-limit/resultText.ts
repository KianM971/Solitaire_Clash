import { DECK_SIZE } from "@solitaire-clash/shared";
import type { TimeLimitResult } from "../../lib/timeLimitStats";
import { formatRaceTime } from "../match/format.ts";

/** Large on the result screen. */
export function resultValue(result: TimeLimitResult): string {
  return result.cleared ? formatRaceTime(result.timeMs) : `${result.cards} / ${DECK_SIZE}`;
}

/** For an earlier result, inside a sentence. */
export function resultInWords(result: TimeLimitResult): string {
  return result.cleared
    ? `cleared in ${formatRaceTime(result.timeMs)}`
    : `${result.cards} of ${DECK_SIZE} cards`;
}
