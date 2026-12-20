import type { Move } from "@solitaire-clash/shared";
import type { HapticName, SoundName } from "../../lib/feedbackNames";

export interface Feedback {
  readonly sounds: readonly SoundName[];
  readonly haptic: HapticName;
}

/** The sound and haptic for a move the player just made. */
export function feedbackForMove(move: Move, revealedCount: number, cleared: boolean): Feedback {
  if (cleared) return { sounds: ["foundation", "win"], haptic: "win" };
  switch (move.type) {
    case "draw":
      return { sounds: ["flip"], haptic: "draw" };
    case "recycle":
      return { sounds: ["drop"], haptic: "draw" };
    case "wasteToFoundation":
    case "tableauToFoundation":
      return {
        sounds: revealedCount > 0 ? ["foundation", "flip"] : ["foundation"],
        haptic: "foundation",
      };
    default:
      return { sounds: revealedCount > 0 ? ["drop", "flip"] : ["drop"], haptic: "place" };
  }
}

export const INVALID_FEEDBACK: Feedback = { sounds: ["invalid"], haptic: "invalid" };
export const PICKUP_FEEDBACK: Feedback = { sounds: ["pickup"], haptic: "pickup" };
