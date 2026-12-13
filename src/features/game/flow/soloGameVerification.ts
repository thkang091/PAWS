import type { DogPoseInput, DogPoseSource, DogPoseFrame as HoldPoseFrame } from "../../dog-perception/types";
import { classifyDogPosture } from "../../dog-perception/posture";
import { DEFAULT_DOG_POSE_SOURCE, isSupportedDogPoseSource, normalizeDogPoseAnalysis } from "../../dog-perception/provider";
import { DOG_SPATIAL_POLICY, getDogSpatialObservation, hasDogMotionDiscontinuity, hasDogMoved, type DogSpatialObservation as SpatialFrame } from "../../dog-perception/spatial";
import { redGreenLightAt } from "./redGreenLight";

export type SoloVerifiedGameId = "trick-combo" | "spot-sprint" | "red-light-green-light";
export type SoloTrick = "sit" | "down" | "stand";
export type SoloPoint = { x: number; y: number };
export type SoloGameConfig = {
  gameId: SoloVerifiedGameId;
  tricks?: readonly SoloTrick[];
  /** Four ordered corners in the native video's normalized, top-left coordinates. */
  targetPolygon?: readonly SoloPoint[];
  targetFrameSize?: Readonly<{ width: number; height: number }>;
};
export type SoloGameMetric = "combo_time" | "zone_hold" | "finish_time";
export const SOLO_GAME_RULES_VERSION = "solo-evidence-v3";
export const SOLO_GAME_SOURCE = DEFAULT_DOG_POSE_SOURCE;
export const SOLO_GAME_METHOD = "On-device game check";
export const SOLO_GAME_POLICY = Object.freeze({
  postureDwellMs: 400, zoneDwellMs: 400, finishDwellMs: 400, reactionGraceMs: 400,
  maximumTransitionMs: 600, ...DOG_SPATIAL_POLICY,
  maximumSampleGapMs: 250,
  redMotionTorsoRatio: 0.08, redMotionImageFloor: 0.012,
  minimumProgressTorsoRatio: 0.25, minimumProgressImageFloor: 0.03,
});
export type SoloGameReasonCode = "invalid_config" | "invalid_analysis" | "invalid_timeline" |
  "unclear_pose" | "wrong_order" | "combo_incomplete" | "combo_completed" |
  "zone_not_observed" | "zone_observed" | "motion_discontinuity" |
  "started_in_finish" | "moved_on_red" | "light_timing_uncertain" | "red_stop_not_completed" | "finish_not_reached" | "green_finish";
export type SoloGameVerification = Readonly<{
  status: "verified" | "unclear" | "not_performed";
  gameId: SoloVerifiedGameId;
  config: Readonly<SoloGameConfig>;
  scoreMs: number | null;
  startMs: number | null;
  endMs: number | null;
  /** Zone time is an observed lower bound, even if the recording ends while inside. */
  capped: boolean;
  reason: string;
  reasonCode: SoloGameReasonCode;
  rulesVersion: typeof SOLO_GAME_RULES_VERSION;
  source: DogPoseSource;
  nativeVersion: 1;
  method: typeof SOLO_GAME_METHOD;
  metric: SoloGameMetric;
  evidence: Readonly<{
    cueVideoMs: number; cueUncertaintyMs: number; requestedEndVideoMs: number; videoDurationMs: number; sampleIntervalMs: number;
    frameCount: number; targetFrameCount: number; unknownFrameCount: number;
    completedTricks: number; redCheckedFrameCount: number; completedRedStops: number;
  }>;
}>;

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const pointValid = (v: unknown): v is SoloPoint => record(v) && finite(v.x) && finite(v.y) &&
  v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1;
const cross = (a: SoloPoint, b: SoloPoint, c: SoloPoint) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const distance = (a: SoloPoint, b: SoloPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (points: readonly SoloPoint[]): SoloPoint => ({
  x: points.reduce((n, p) => n + p.x, 0) / points.length,
  y: points.reduce((n, p) => n + p.y, 0) / points.length,
});
const isTrick = (v: unknown): v is SoloTrick => v === "sit" || v === "down" || v === "stand";
const validTricks = (v: unknown): v is readonly SoloTrick[] => Array.isArray(v) && v.length === 3 &&
  v.every(isTrick) && v.every((trick, i) => i === 0 || trick !== v[i - 1]);

function validPolygon(value: unknown): value is readonly SoloPoint[] {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(pointValid)) return false;
  const turns = value.map((p, i) => cross(p, value[(i + 1) % 4], value[(i + 2) % 4]));
  if (!turns.every(v => v > 0.000001) && !turns.every(v => v < -0.000001)) return false;
  const area = Math.abs(value.reduce((sum, p, i) => sum + p.x * value[(i + 1) % 4].y - value[(i + 1) % 4].x * p.y, 0)) / 2;
  return area >= 0.0025 && value.every((p, i) => distance(p, value[(i + 1) % 4]) >= 0.02);
}

export function validateSoloGameConfig(value: unknown): { valid: boolean; reason: string | null } {
  if (!record(value) || !["trick-combo", "spot-sprint", "red-light-green-light"].includes(String(value.gameId))) {
    return { valid: false, reason: "Choose a supported Solo game." };
  }
  if (value.gameId === "trick-combo") return validTricks(value.tricks)
    ? { valid: true, reason: null }
    : { valid: false, reason: "Choose exactly three ordered Sit, Down or Stand tricks without adjacent repeats." };
  if (!validPolygon(value.targetPolygon)) return { valid: false, reason: "Mark four ordered corners of a clear target area in the camera image." };
  const size = value.targetFrameSize;
  return record(size) && finite(size.width) && finite(size.height) && Number.isInteger(size.width) && Number.isInteger(size.height) &&
    size.width > 0 && size.height > 0 ? { valid: true, reason: null }
    : { valid: false, reason: "Confirm the target in the current camera orientation." };
}
export function isSoloGameConfig(value: unknown): value is SoloGameConfig {
  return validateSoloGameConfig(value).valid;
}

/** Membership is affine-invariant, so native normalized coordinates preserve the polygon. */
export function isPointInsideSoloPolygon(point: SoloPoint, polygon: readonly SoloPoint[]): boolean {
  if (!pointValid(point) || !validPolygon(polygon)) return false;
  const values = polygon.map((p, i) => cross(p, polygon[(i + 1) % 4], point));
  return values.every(v => v >= -1e-9) || values.every(v => v <= 1e-9);
}

export function classifySoloTrick(frame: HoldPoseFrame): SoloTrick | "unknown" {
  return classifyDogPosture(frame);
}

type ComboProgress = { completed: number; endMs: number | null; unknown: number; targetFrames: number;
  error: "unclear_pose" | "wrong_order" | null };
function comboProgress(frames: readonly HoldPoseFrame[], tricks: readonly SoloTrick[]): ComboProgress {
  const result: ComboProgress = { completed: 0, endMs: null, unknown: 0, targetFrames: 0, error: null };
  let candidate: SoloTrick | null = null, candidateStart: number | null = null, unknownStart: number | null = null;
  for (const frame of frames) {
    if (frame.state !== "pose" || frame.animalCount !== 1) { result.unknown++; result.error = "unclear_pose"; break; }
    const pose = classifySoloTrick(frame);
    if (pose === "unknown") {
      result.unknown++; candidate = null; candidateStart = null;
      if (unknownStart === null) unknownStart = frame.timestampMs;
      if (frame.timestampMs - unknownStart > SOLO_GAME_POLICY.maximumTransitionMs) { result.error = "unclear_pose"; break; }
      continue;
    }
    unknownStart = null;
    if (pose === tricks[result.completed]) result.targetFrames++;
    if (candidate !== pose) { candidate = pose; candidateStart = frame.timestampMs; }
    if (frame.timestampMs - (candidateStart ?? frame.timestampMs) < SOLO_GAME_POLICY.postureDwellMs) continue;
    if (pose === tricks[result.completed]) {
      result.completed++;
      candidate = null; candidateStart = null;
      if (result.completed === 3) { result.endMs = frame.timestampMs; break; }
    } else if (result.completed > 0 && pose !== tricks[result.completed - 1]) {
      result.error = "wrong_order"; break;
    }
  }
  return result;
}

/** Advisory live progress; authoritative timing always comes from saved-video verification. */
export function getSoloComboProgress(frames: readonly HoldPoseFrame[], tricks: readonly SoloTrick[]): number {
  if (!validTricks(tricks) || !Array.isArray(frames) || !frames.length) return 0;
  for (let i = 0; i < frames.length; i++) {
    if (!frames[i] || !finite(frames[i].timestampMs) || frames[i].timestampMs < 0 || (i > 0 &&
      (frames[i].timestampMs <= frames[i - 1].timestampMs || frames[i].timestampMs - frames[i - 1].timestampMs > SOLO_GAME_POLICY.maximumSampleGapMs ||
        frames[i].frameWidth !== frames[0].frameWidth || frames[i].frameHeight !== frames[0].frameHeight))) return 0;
  }
  const result = comboProgress(frames, tricks);
  return result.error ? 0 : result.completed;
}

function movedOnRed(anchor: SpatialFrame, frame: SpatialFrame): boolean {
  return hasDogMoved(anchor, frame, { imageFloor: SOLO_GAME_POLICY.redMotionImageFloor, torsoRatio: SOLO_GAME_POLICY.redMotionTorsoRatio });
}

const genuine = new WeakSet<object>();
export function verifySoloGame(input: {
  config: SoloGameConfig; cueVideoMs: number; cueUncertaintyMs?: number; endVideoMs: number; analysis: DogPoseInput;
}): SoloGameVerification {
  const { config, cueVideoMs, endVideoMs, analysis } = input;
  const cueUncertaintyMs = input.cueUncertaintyMs ?? 0;
  const gameId: SoloVerifiedGameId = config?.gameId === "spot-sprint" || config?.gameId === "red-light-green-light" ? config.gameId : "trick-combo";
  const metric: SoloGameMetric = gameId === "trick-combo" ? "combo_time" : gameId === "spot-sprint" ? "zone_hold" : "finish_time";
  const checkedConfig = validateSoloGameConfig(config);
  const savedConfig: Readonly<SoloGameConfig> = Object.freeze(checkedConfig.valid ? {
    gameId, ...(gameId === "trick-combo" ? { tricks: Object.freeze([...config.tricks!]) }
      : { targetPolygon: Object.freeze(config.targetPolygon!.map(p => Object.freeze({ x: p.x, y: p.y }))),
        targetFrameSize: Object.freeze({ ...config.targetFrameSize! }) }),
  } : { gameId });
  let frameCount = 0, targetFrameCount = 0, unknownFrameCount = 0, completedTricks = 0, redCheckedFrameCount = 0, completedRedStops = 0;
  const result = (status: SoloGameVerification["status"], reasonCode: SoloGameReasonCode, reason: string,
    startMs: number | null = null, endMs: number | null = null): SoloGameVerification => {
    const value: SoloGameVerification = Object.freeze({ status, gameId, config: savedConfig,
      scoreMs: status === "verified" && startMs !== null && endMs !== null ? Math.floor(endMs - startMs) : null,
      startMs, endMs, capped: status === "verified" && gameId === "spot-sprint", reason, reasonCode, metric,
      rulesVersion: SOLO_GAME_RULES_VERSION, source: analysis?.source ?? SOLO_GAME_SOURCE, nativeVersion: 1, method: SOLO_GAME_METHOD,
      evidence: Object.freeze({ cueVideoMs, cueUncertaintyMs, requestedEndVideoMs: endVideoMs, videoDurationMs: analysis?.durationMs,
        sampleIntervalMs: analysis?.sampleIntervalMs, frameCount, targetFrameCount, unknownFrameCount, completedTricks, redCheckedFrameCount, completedRedStops }) });
    if (status === "verified") genuine.add(value);
    return value;
  };
  if (!checkedConfig.valid) return result("unclear", "invalid_config", checkedConfig.reason!);
  if (!analysis || analysis.version !== 1 || !isSupportedDogPoseSource(analysis.source) || !finite(analysis.durationMs) ||
      analysis.durationMs <= 0 || !finite(analysis.sampleIntervalMs) || analysis.sampleIntervalMs < 25 || analysis.sampleIntervalMs > 250 ||
      !Array.isArray(analysis.frames) || analysis.frames.length < 2) return result("unclear", "invalid_analysis", "The video did not provide usable native observations.");
  const maxGap = Math.min(SOLO_GAME_POLICY.maximumSampleGapMs, Math.max(100, analysis.sampleIntervalMs * 1.75));
  if (!finite(cueVideoMs) || !finite(endVideoMs) || !finite(cueUncertaintyMs) || cueUncertaintyMs < 0 || cueUncertaintyMs > 750 ||
      cueVideoMs < 0 || endVideoMs <= cueVideoMs + cueUncertaintyMs || endVideoMs > analysis.durationMs + 1) {
    return result("unclear", "invalid_timeline", "The recording and cue could not be matched.");
  }
  let previous = -1;
  for (const frame of analysis.frames) {
    if (!frame || !finite(frame.timestampMs) || frame.timestampMs < 0 || frame.timestampMs <= previous || frame.timestampMs > analysis.durationMs + 1) {
      return result("unclear", "invalid_timeline", "Video timestamps were incomplete or out of order.");
    }
    previous = frame.timestampMs;
  }
  // Speed scores retain the earlier native clock sample as their start. Gating
  // evidence later must not make a displayed completion artificially faster.
  const evidenceStartMs = cueVideoMs + cueUncertaintyMs;
  const observations = normalizeDogPoseAnalysis(analysis);
  if (!observations) return result("unclear", "invalid_analysis", "The video used unsupported or invalid dog-pose evidence.");
  const frames = observations.frames.filter(f => f.timestampMs >= evidenceStartMs && f.timestampMs <= endVideoMs);
  frameCount = frames.length;
  if (frames.length < 2 || frames[0].timestampMs - evidenceStartMs > maxGap || endVideoMs - frames[frames.length - 1].timestampMs > maxGap ||
      frames.some((f, i) => i > 0 && (f.timestampMs - frames[i - 1].timestampMs > maxGap ||
        f.frameWidth !== frames[0].frameWidth || f.frameHeight !== frames[0].frameHeight))) {
    return result("unclear", "invalid_timeline", "The video has a missing interval or a changed camera frame.");
  }
  if (gameId !== "trick-combo") {
    const targetAspect = config.targetFrameSize!.width / config.targetFrameSize!.height;
    const actualAspect = frames[0].frameWidth / frames[0].frameHeight;
    if (!finite(actualAspect) || Math.abs(actualAspect / targetAspect - 1) > 0.01) {
      return result("unclear", "invalid_config", "The recorded camera orientation differs from the confirmed target. Mark the area again.");
    }
  }
  if (gameId === "trick-combo") {
    const progress = comboProgress(frames, config.tricks!);
    completedTricks = progress.completed; unknownFrameCount = progress.unknown; targetFrameCount = progress.targetFrames;
    if (progress.error) return result(progress.error === "wrong_order" ? "not_performed" : "unclear", progress.error,
      progress.error === "wrong_order" ? "A different trick was confirmed before the next selected trick." : "The dog was not continuously visible enough to check the sequence.");
    if (progress.endMs !== null) return result("verified", "combo_completed", "All three selected tricks were observed in order.", cueVideoMs, progress.endMs);
    return result(unknownFrameCount ? "unclear" : "not_performed", "combo_incomplete", "The complete selected sequence was not confirmed.");
  }

  const polygon = config.targetPolygon!;
  let previousSpatial: SpatialFrame | null = null;
  if (gameId === "spot-sprint") {
    let start: number | null = null, bestStart: number | null = null, bestEnd: number | null = null;
    for (const frame of frames) {
      const observed = getDogSpatialObservation(frame);
      if (!observed) { unknownFrameCount++; start = null; previousSpatial = null; continue; }
      if (previousSpatial && hasDogMotionDiscontinuity(previousSpatial, observed)) return result("unclear", "motion_discontinuity", "The image shifted too much to confirm the dog's position relative to the target.");
      previousSpatial = observed;
      if (!observed.paws.every(p => isPointInsideSoloPolygon(p, polygon))) { start = null; continue; }
      targetFrameCount++;
      if (start === null) start = frame.timestampMs;
      if (frame.timestampMs - start >= SOLO_GAME_POLICY.zoneDwellMs &&
          (bestStart === null || bestEnd === null || frame.timestampMs - start > bestEnd - bestStart)) {
        bestStart = start; bestEnd = frame.timestampMs;
      }
    }
    if (bestStart !== null && bestEnd !== null) return result("verified", "zone_observed",
      "Longest uninterrupted interval with all four observed paws inside the target. Unseen intervals are excluded.", bestStart, bestEnd);
    return result(unknownFrameCount ? "unclear" : "not_performed", "zone_not_observed", "The video did not clearly confirm the dog staying fully inside the target long enough.");
  }

  let initial: SpatialFrame | null = null, redAnchor: SpatialFrame | null = null;
  let redCycle = -1, lastStopSampleMs: number | null = null, finishStart: number | null = null;
  for (const frame of frames) {
    const observed = getDogSpatialObservation(frame);
    if (!observed) { unknownFrameCount++; return result("unclear", "unclear_pose", "The video did not show enough clear position evidence to check the stop-and-go round."); }
    if (previousSpatial && hasDogMotionDiscontinuity(previousSpatial, observed)) return result("unclear", "motion_discontinuity", "The image shifted too much to separate camera movement from dog movement.");
    previousSpatial = observed;
    if (!initial) {
      initial = observed;
      if (observed.paws.some(p => isPointInsideSoloPolygon(p, polygon))) return result("not_performed", "started_in_finish", "Begin with all four paws outside the finish area.");
    }
    const elapsedMs = frame.timestampMs - cueVideoMs, earliestElapsedMs = elapsedMs - cueUncertaintyMs;
    const sameCycle = Math.floor(elapsedMs / 5000) === Math.floor(earliestElapsedMs / 5000);
    const certainlyGreen = sameCycle && redGreenLightAt(elapsedMs / 1000) === "green" && redGreenLightAt(earliestElapsedMs / 1000) === "green";
    const certainlyRedAfterGrace = sameCycle && redGreenLightAt(elapsedMs / 1000) === "red" &&
      earliestElapsedMs % 5000 >= 3000 + SOLO_GAME_POLICY.reactionGraceMs;
    // A completed stop covers every time that might be red after grace, not
    // only its certain middle. Movement at an uncertain boundary cannot be
    // declared a violation, but also cannot certify a successful stop.
    if (redAnchor && elapsedMs >= (redCycle + 1) * 5000 + cueUncertaintyMs) {
      if (movedOnRed(redAnchor, observed)) return result("unclear", "light_timing_uncertain",
        "Movement crossed the sampled light-change boundary. The complete red stop could not be confirmed.");
      const stopStart = redCycle * 5000 + 3000 + SOLO_GAME_POLICY.reactionGraceMs;
      const stopEnd = (redCycle + 1) * 5000 + cueUncertaintyMs;
      if (redAnchor.frame.timestampMs - cueVideoMs - stopStart > maxGap || lastStopSampleMs === null ||
          stopEnd - lastStopSampleMs > maxGap || lastStopSampleMs - (redAnchor.frame.timestampMs - cueVideoMs) < 400) {
        return result("unclear", "invalid_timeline", "The full red-light stop was not continuously observed.");
      }
      completedRedStops++;
      redAnchor = null; lastStopSampleMs = null;
    }
    const possibleStopCycle = Math.floor((elapsedMs - 3000 - SOLO_GAME_POLICY.reactionGraceMs) / 5000);
    const possiblyRedAfterGrace = possibleStopCycle >= 0 && elapsedMs < (possibleStopCycle + 1) * 5000 + cueUncertaintyMs;
    if (possiblyRedAfterGrace) {
      finishStart = null;
      if (!redAnchor) { redAnchor = observed; redCycle = possibleStopCycle; }
      else if (movedOnRed(redAnchor, observed)) return certainlyRedAfterGrace
        ? result("not_performed", "moved_on_red", "The dog's position changed in the image during red. This check cannot rule out camera movement.")
        : result("unclear", "light_timing_uncertain", "Movement occurred near an uncertain light-change time. No finish time was awarded.");
      if (certainlyRedAfterGrace) redCheckedFrameCount++;
      lastStopSampleMs = elapsedMs;
      continue;
    }
    if (!certainlyGreen || completedRedStops < 1) { finishStart = null; continue; }
    if (!observed.paws.every(p => isPointInsideSoloPolygon(p, polygon))) { finishStart = null; continue; }
    targetFrameCount++;
    const scale = Math.max(frame.frameWidth, frame.frameHeight);
    const targetCenter = mean(polygon.map(p => ({ x: p.x * frame.frameWidth / scale, y: p.y * frame.frameHeight / scale })));
    const required = Math.max(SOLO_GAME_POLICY.minimumProgressImageFloor, initial.bodyLength * SOLO_GAME_POLICY.minimumProgressTorsoRatio);
    const progressed = distance(initial.center, observed.center) >= required &&
      distance(initial.center, targetCenter) - distance(observed.center, targetCenter) >= required;
    if (!progressed) { finishStart = null; continue; }
    if (finishStart === null) finishStart = frame.timestampMs;
    if (frame.timestampMs - finishStart >= SOLO_GAME_POLICY.finishDwellMs) return result("verified", "green_finish",
      "Started outside and reached the finish on green with a continuously observed dwell.", cueVideoMs, frame.timestampMs);
  }
  if (completedRedStops < 1) return result("not_performed", "red_stop_not_completed", "Complete one fully observed red-light stop before finishing on green.");
  return result("not_performed", "finish_not_reached", "No complete green-light finish was observed.");
}

/** Accept only the immutable result originally issued by this verifier. */
export function isVerifiedSoloGameResult(value: SoloGameVerification): boolean {
  return !!value && genuine.has(value) && value.status === "verified" && value.rulesVersion === SOLO_GAME_RULES_VERSION &&
    isSupportedDogPoseSource(value.source) && value.nativeVersion === 1 && isSoloGameConfig(value.config) &&
    finite(value.scoreMs) && value.scoreMs > 0 && finite(value.startMs) && finite(value.endMs) && value.endMs > value.startMs &&
    value.scoreMs === Math.floor(value.endMs - value.startMs) && value.startMs >= value.evidence.cueVideoMs &&
    value.endMs <= value.evidence.videoDurationMs + 1;
}
