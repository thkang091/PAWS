import type { DogPoseInput, DogPoseSource } from "../../dog-perception/types";

import { classifyDogPosture, type DogHoldPosture as LongestHoldStance } from "../../dog-perception/posture";
import { createDogStationaryTracker } from "../../dog-perception/motion";
import { DEFAULT_DOG_POSE_SOURCE, isSupportedDogPoseSource, normalizeDogPoseAnalysis } from "../../dog-perception/provider";
export { createDogStationaryTracker as createHoldMotionCheck } from "../../dog-perception/motion";
export { classifyLongestPose } from "./longestPoseClassifier";
export type { LongestHoldStance, LongestPose } from "./longestPoseClassifier";
export const LONGEST_HOLD_RULES_VERSION = "longest-hold-side-view-v4";
export type LongestHoldRulesVersion = "longest-hold-side-view-v1" | "longest-hold-side-view-v2" | "longest-hold-side-view-v3" | typeof LONGEST_HOLD_RULES_VERSION;
export const LONGEST_HOLD_METHOD = "On-device posture check";
export const LONGEST_HOLD_SOURCE = DEFAULT_DOG_POSE_SOURCE;
const CONFIRM_HOLD_MS = 600;
const CONFIRM_BREAK_MS = 300;
// A natural rise can be ambiguous between two clear poses. Never count this
// interval: require a promptly observed, sustained non-target pose after it.
const MAX_TRANSITION_MS = 500;

export type LongestHoldCompletionReason = "posture_break" | "cap_reached" | "recording_ended" | "visibility_lost";
type ReasonCode = LongestHoldCompletionReason | "invalid_analysis" | "invalid_timeline" |
  "unclear_pose" | "short_break" | "no_confirmed_pose" | "unfinished_hold" | "movement_observed";
export type LongestHoldVerification = Readonly<{
  status: "verified" | "unclear" | "not_performed";
  stance: LongestHoldStance;
  heldMs: number | null;
  startMs: number | null;
  endMs: number | null;
  capped: boolean;
  reason: string;
  reasonCode: ReasonCode;
  method: typeof LONGEST_HOLD_METHOD;
  rulesVersion: typeof LONGEST_HOLD_RULES_VERSION;
  source: DogPoseSource;
  nativeVersion: 1;
  evidence: Readonly<{
    cueVideoMs: number;
    requestedEndVideoMs: number;
    videoDurationMs: number;
    sampleIntervalMs: number;
    targetFrameCount: number;
    breakVideoMs: number | null;
  }>;
}>;

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const verifiedResults = new WeakSet<object>();

export function verifyLongestHold(input: {
  stance: LongestHoldStance;
  cueVideoMs: number;
  endVideoMs: number;
  capped: boolean;
  /** Explicitly allow a user-ended, fully observed hold as a right-censored minimum. */
  allowTruncatedHold?: boolean;
  analysis: DogPoseInput;
}): LongestHoldVerification {
  const { stance, cueVideoMs, endVideoMs, analysis } = input;
  let targetFrameCount = 0;
  const result = (status: LongestHoldVerification["status"], reasonCode: ReasonCode, reason: string,
    startMs: number | null = null, endMs: number | null = null, capped = false, breakVideoMs: number | null = null): LongestHoldVerification => {
    const value: LongestHoldVerification = Object.freeze({
      status, stance, heldMs: status === "verified" && startMs !== null && endMs !== null ? Math.floor(endMs - startMs) : null,
      startMs, endMs, capped, reason, reasonCode, method: LONGEST_HOLD_METHOD,
      rulesVersion: LONGEST_HOLD_RULES_VERSION, source: analysis?.source ?? LONGEST_HOLD_SOURCE, nativeVersion: 1,
      evidence: Object.freeze({ cueVideoMs, requestedEndVideoMs: endVideoMs,
        videoDurationMs: analysis?.durationMs, sampleIntervalMs: analysis?.sampleIntervalMs, targetFrameCount, breakVideoMs }),
    });
    if (status === "verified") verifiedResults.add(value);
    return value;
  };
  if ((stance !== "sit" && stance !== "down") || !analysis || analysis.version !== 1 || !isSupportedDogPoseSource(analysis.source) ||
      !finite(analysis.durationMs) || analysis.durationMs <= 0 || !finite(analysis.sampleIntervalMs) ||
      analysis.sampleIntervalMs < 25 || analysis.sampleIntervalMs > 250 || !Array.isArray(analysis.frames) || analysis.frames.length < 2) {
    return result("unclear", "invalid_analysis", "The video did not provide usable on-device pose evidence. Please record again.");
  }
  const maxGap = Math.max(100, analysis.sampleIntervalMs * 1.75);
  if (!finite(cueVideoMs) || !finite(endVideoMs) || cueVideoMs < 0 || endVideoMs <= cueVideoMs ||
      endVideoMs > analysis.durationMs + maxGap || typeof input.capped !== "boolean" ||
      (input.allowTruncatedHold !== undefined && typeof input.allowTruncatedHold !== "boolean")) {
    return result("unclear", "invalid_timeline", "The cue and video timing could not be matched. Please record again.");
  }
  let previous = -1;
  for (const frame of analysis.frames) {
    if (!frame || !finite(frame.timestampMs) || frame.timestampMs < 0 || frame.timestampMs <= previous || frame.timestampMs > analysis.durationMs + 1) {
      return result("unclear", "invalid_timeline", "The video frame timing was incomplete. No record was saved.");
    }
    previous = frame.timestampMs;
  }
  const observations = normalizeDogPoseAnalysis(analysis);
  if (!observations) return result("unclear", "invalid_analysis", "The video used unsupported or invalid dog-pose evidence.");
  const frames = observations.frames.filter(frame => frame.timestampMs >= cueVideoMs && frame.timestampMs <= endVideoMs);
  if (!frames.length || frames[0].timestampMs - cueVideoMs > maxGap) {
    return result("unclear", "invalid_timeline", "The start of the round was not visible in the video. Please record again.");
  }
  if (frames.some(frame => frame.frameWidth !== frames[0].frameWidth || frame.frameHeight !== frames[0].frameHeight)) {
    return result("unclear", "invalid_timeline", "The video orientation changed during the hold, so this check could not be completed.");
  }
  if (frames.some(frame => !Number.isInteger(frame.animalCount) || frame.animalCount < 0 || frame.animalCount > 1)) {
    return result("unclear", "unclear_pose", "The round did not consistently identify one dog. No hold record was saved.");
  }
  let candidateStart: number | null = null, confirmedStart: number | null = null;
  let lastTarget: number | null = null, breakStart: number | null = null;
  const observedMinimum = () => confirmedStart !== null && lastTarget !== null && lastTarget - confirmedStart >= CONFIRM_HOLD_MS
    ? result("verified", "visibility_lost", "Only the uninterrupted, clearly observed part of the hold was counted. Uncertain time was excluded.", confirmedStart, lastTarget, true)
    : result("unclear", "unclear_pose", "There was not enough continuous visible posture to save a hold.");
  let transitionPending = false;
  let sawUnknown = false;
  const motion = createDogStationaryTracker();
  let motionStarted: number | null = null;
  previous = frames[0].timestampMs;
  for (const frame of frames) {
    if (frame.timestampMs - previous > maxGap) {
      return result("unclear", "invalid_timeline", "There was a gap in the video evidence. No hold time was estimated.");
    }
    previous = frame.timestampMs;
    const pose = classifyDogPosture(frame);
    if (pose === "unknown") {
      sawUnknown = true;
      if (confirmedStart !== null) {
        if (frame.animalCount !== 1 || lastTarget === null) {
          return result("unclear", "unclear_pose", "The posture became unclear during the hold. There was not enough visible evidence to continue the check.");
        }
        if (frame.timestampMs - lastTarget > MAX_TRANSITION_MS) return observedMinimum();
        transitionPending = true;
        breakStart = null;
        continue;
      }
      candidateStart = null;
      motion.reset(); motionStarted = null;
      targetFrameCount = 0;
      continue;
    }
    if (pose === stance) {
      const still = motion.accept(frame);
      if (still === "unknown") {
        if (confirmedStart !== null) return result("unclear", "unclear_pose", "The paws were not visible enough to distinguish a held posture from movement.");
        sawUnknown = true; candidateStart = null; targetFrameCount = 0; motion.reset(); motionStarted = null;
        continue;
      }
      if (still === "moving") {
        // Reaching the requested pose is not yet a hold; let the dog settle.
        if (confirmedStart === null) { candidateStart = null; targetFrameCount = 0; motion.reset(); motionStarted = null; continue; }
        if (motionStarted === null) motionStarted = frame.timestampMs;
        if (frame.timestampMs - motionStarted >= 125) return result("unclear", "movement_observed", "The image shifted during the apparent hold. This check could not separate camera movement from dog movement.");
        continue;
      }
      // A displaced sample is not silently counted even if it returns quickly.
      if (motionStarted !== null) return result("unclear", "movement_observed", "A brief image shift made the hold unclear. No time was added across it.");
      if (transitionPending) return observedMinimum();
      if (breakStart !== null) return result("unclear", "short_break", "A brief posture change could not be confirmed. Please try again.");
      if (candidateStart === null) candidateStart = frame.timestampMs;
      targetFrameCount += 1;
      lastTarget = frame.timestampMs;
      if (confirmedStart === null && frame.timestampMs - candidateStart >= CONFIRM_HOLD_MS) confirmedStart = candidateStart;
    } else if (confirmedStart === null) {
      candidateStart = null;
      motion.reset(); motionStarted = null;
      targetFrameCount = 0;
    } else {
      if (transitionPending) {
        if (lastTarget === null || frame.timestampMs - lastTarget > MAX_TRANSITION_MS) {
          return result("unclear", "unclear_pose", "The posture change was not observed closely enough to confirm the hold.");
        }
        transitionPending = false;
      }
      if (breakStart === null) breakStart = frame.timestampMs;
      if (frame.timestampMs - breakStart >= CONFIRM_BREAK_MS) {
        return result("verified", "posture_break", "Checked from the first confirmed pose to the last visible frame before the posture changed.",
          confirmedStart, lastTarget, false, breakStart);
      }
    }
  }
  if (confirmedStart === null) return result(sawUnknown ? "unclear" : "not_performed", "no_confirmed_pose",
    sawUnknown ? "The video did not show enough clear posture evidence to confirm a hold."
      : "No continuous hold of the selected posture was confirmed.");
  if (motionStarted !== null) return result("unclear", "movement_observed", "The recording ended before the apparent movement could be checked.");
  if (transitionPending) return observedMinimum();
  if (breakStart !== null) return result("unclear", "short_break", "The video ended before the posture change could be confirmed.");
  const last = frames[frames.length - 1].timestampMs;
  if ((input.capped || input.allowTruncatedHold === true) && endVideoMs - last <= maxGap &&
      analysis.durationMs + 1 >= endVideoMs && lastTarget !== null) {
    return result("verified", input.capped ? "cap_reached" : "recording_ended", input.capped
      ? "The hold continued to the time limit. This is a minimum observed hold time."
      : "The recording ended while the posture was still held. This is a minimum observed hold time.", confirmedStart, lastTarget, true);
  }
  return result("unclear", "unfinished_hold", "The video ended while the posture was still held. Complete the round to check a record.");
}

/** Only an original, immutable result from this native-evidence verifier can be saved. */
export function isVerifiedLongestHoldResult(value: LongestHoldVerification): boolean {
  return !!value && verifiedResults.has(value) && value.status === "verified" &&
    isSupportedDogPoseSource(value.source) && value.nativeVersion === 1 && value.rulesVersion === LONGEST_HOLD_RULES_VERSION &&
    finite(value.heldMs) && value.heldMs >= CONFIRM_HOLD_MS && finite(value.startMs) && finite(value.endMs) &&
    value.heldMs === Math.floor(value.endMs - value.startMs) && value.startMs >= value.evidence.cueVideoMs &&
    value.endMs <= value.evidence.videoDurationMs;
}
