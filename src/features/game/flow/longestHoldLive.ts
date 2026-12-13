import type { DogPoseFrame as HoldPoseFrame } from "../../dog-perception/types";
import { classifyDogPosture, type DogHoldPosture as LongestHoldStance } from "../../dog-perception/posture";
import { createDogStationaryTracker } from "../../dog-perception/motion";

export type LongestHoldLiveState = "waiting" | "holding" | "changed" | "unclear";
const HOLD_CONFIRM_MS = 600;
const CHANGE_CONFIRM_MS = 500;
const MAX_SAMPLE_GAP_MS = 500;

/** UI estimates only. Saved records are independently checked from the recorded video. */
export function createLongestHoldLive(initialStance: LongestHoldStance) {
  let stance = initialStance;
  let status: LongestHoldLiveState = "waiting";
  let latestTimestamp: number | null = null;
  let streak: "target" | "non-target" | null = null;
  let streakStartedAt = 0;
  let hasHeld = false;
  const motion = createDogStationaryTracker();

  const clearStreak = () => { streak = null; streakStartedAt = 0; };
  const reset = (nextStance: LongestHoldStance = stance): LongestHoldLiveState => {
    stance = nextStance;
    status = "waiting";
    latestTimestamp = null;
    hasHeld = false;
    motion.reset();
    clearStreak();
    return status;
  };
  const accept = (frame: HoldPoseFrame): LongestHoldLiveState => {
    const timestamp = frame?.timestampMs;
    if (typeof timestamp !== "number" || !Number.isFinite(timestamp) || timestamp < 0 ||
        (latestTimestamp !== null && timestamp <= latestTimestamp)) {
      // Keep the high-water mark: an old arrival must not move the next streak
      // into the past or extend it using time spent in the JS event queue.
      clearStreak();
      status = "unclear";
      return status;
    }
    const gap = latestTimestamp === null ? 0 : timestamp - latestTimestamp;
    latestTimestamp = timestamp;
    if (gap > MAX_SAMPLE_GAP_MS) {
      clearStreak();
      status = "unclear";
      return status;
    }
    const pose = classifyDogPosture(frame);
    if (pose === "unknown") {
      clearStreak();
      status = "unclear";
      return status;
    }
    const nextStreak = pose === stance ? "target" : "non-target";
    if (nextStreak === "target") {
      const movement = motion.accept(frame);
      if (movement !== "still") {
        // Before a hold is confirmed the dog may still be settling into place.
        // Match the recorded verifier's fresh-anchor policy, without adding the
        // displaced sample to the next 600ms confirmation interval.
        if (!hasHeld) motion.reset();
        clearStreak(); status = movement === "moving" && hasHeld ? "changed" : "unclear";
        return status;
      }
    } else motion.reset();
    if (streak !== nextStreak) { streak = nextStreak; streakStartedAt = timestamp; }
    const duration = timestamp - streakStartedAt;
    if (streak === "target" && duration >= HOLD_CONFIRM_MS) {
      hasHeld = true;
      status = "holding";
    } else if (streak === "non-target" && hasHeld && duration >= CHANGE_CONFIRM_MS) {
      status = "changed";
    } else {
      // A first known non-target frame must immediately remove "holding".
      status = "waiting";
    }
    return status;
  };
  const interrupt = (): LongestHoldLiveState => {
    clearStreak();
    status = "unclear";
    return status;
  };
  return { reset, accept, interrupt, getSnapshot: () => status };
}
