import { SOLO_ROUND_SECONDS } from "./gameFlow";
import type { HoldCaptureTiming } from "./longestHoldCapture";

// Capture eligibility is separate from pose scoring: an early completed trick or
// broken hold can still be scored, but only from a full, timer-completed round.
export function isCompleteSoloRound(
  timing: HoldCaptureTiming | null | undefined,
  durationMs?: number,
): boolean {
  if (!timing || timing.capped !== true || timing.elapsedSeconds !== SOLO_ROUND_SECONDS ||
    !Number.isFinite(timing.cueVideoMs) || timing.cueVideoMs < 0 ||
    !Number.isFinite(timing.cueUncertaintyMs) || timing.cueUncertaintyMs < 0 || timing.cueUncertaintyMs > 750) return false;
  return durationMs === undefined || Number.isFinite(durationMs) &&
    durationMs >= timing.cueVideoMs + SOLO_ROUND_SECONDS * 1000;
}
