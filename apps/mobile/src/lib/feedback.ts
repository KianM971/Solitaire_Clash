import type { Feedback } from "../features/board/feedback";
import { haptic } from "./haptics";
import { playSound } from "./sound";

export function giveFeedback(feedback: Feedback): void {
  haptic(feedback.haptic);
  for (const sound of feedback.sounds) playSound(sound);
}
