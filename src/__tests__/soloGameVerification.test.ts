import type { HoldPoseAnalysis, HoldPoseFrame } from "../../modules/paws-pose";
import { classifySoloTrick, getSoloComboProgress, isPointInsideSoloPolygon, isSoloGameConfig,
  isVerifiedSoloGameResult, verifySoloGame, type SoloGameConfig, type SoloPoint, type SoloTrick } from "../features/game/flow/soloGameVerification";

// SYNTHETIC LEGACY VERIFIER CONTRACTS: hand-authored side-view geometry and
// fixed-image timelines test existing rules only. They do not establish animal
// accuracy or handheld frontal performance at 0–60 degrees pitch.
function posture(timestampMs: number, pose: SoloTrick = "sit"): HoldPoseFrame {
  const coords = pose === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : pose === "down"
      ? { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] }
      : { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const keypoints: HoldPoseFrame["keypoints"] = {};
  Object.entries(coords).forEach(([name, [x, y]]) => {
    const names = name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`];
    names.forEach(n => { keypoints[n] = { x, y, confidence: 0.95 }; });
  });
  return { state: "pose", animalCount: 1, timestampMs, frameWidth: 1000, frameHeight: 1000, keypoints };
}
const rectangle = (left: number, top: number, right: number, bottom: number): SoloPoint[] =>
  [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
const zone: SoloGameConfig = { gameId: "spot-sprint", targetPolygon: rectangle(0.1, 0.1, 0.9, 0.9), targetFrameSize: { width: 1000, height: 1000 } };
const combo: SoloGameConfig = { gameId: "trick-combo", tricks: ["sit", "down", "stand"] };
const finish: SoloGameConfig = { gameId: "red-light-green-light", targetPolygon: rectangle(0.62, 0.45, 0.97, 0.9), targetFrameSize: { width: 1000, height: 1000 } };
const sequence = (tricks: readonly SoloTrick[] = combo.tricks!) => tricks.flatMap((p, step) =>
  Array.from({ length: 5 }, (_, i) => posture(step * 625 + i * 125, p)));
function verify(config: SoloGameConfig, frames: HoldPoseFrame[], options: Partial<Parameters<typeof verifySoloGame>[0]> = {}) {
  const endVideoMs = frames.at(-1)!.timestampMs;
  const analysis: HoldPoseAnalysis = { version: 1, source: "apple-vision-animal-pose-v1", durationMs: endVideoMs + 125, sampleIntervalMs: 125, frames };
  return verifySoloGame({ config, cueVideoMs: 0, endVideoMs, analysis, ...options });
}
function moving(timestampMs: number, x = 0): HoldPoseFrame {
  const keypoints: HoldPoseFrame["keypoints"] = {};
  const coords = { neck: [0.2, 0.3], tailBottom: [0.35, 0.35], leftFrontPaw: [0.18, 0.6], rightFrontPaw: [0.22, 0.61],
    leftBackPaw: [0.32, 0.6], rightBackPaw: [0.37, 0.61] };
  Object.entries(coords).forEach(([name, [px, y]]) => { keypoints[name] = { x: px + x, y, confidence: 0.95 }; });
  return { state: "pose", animalCount: 1, timestampMs, frameWidth: 1000, frameHeight: 1000, keypoints };
}
const approach = (t: number) => t < 3000 ? 0.25 * t / 3000 : t < 5000 ? 0.25 : Math.min(0.45, 0.25 + (t - 5000) / 875 * 0.2);
const lightRound = () => Array.from({ length: 53 }, (_, i) => moving(i * 125, approach(i * 125)));

test("requires exactly three ordered supported tricks; nonconsecutive repetition is allowed", () => {
  expect(isSoloGameConfig(combo)).toBe(true);
  expect(isSoloGameConfig({ gameId: "trick-combo", tricks: ["sit", "down", "sit"] })).toBe(true);
  for (const tricks of [["sit", "sit", "down"], ["sit", "paw", "down"], ["sit", "down"], ["sit", "down", "stand", "sit"]]) {
    expect(isSoloGameConfig({ gameId: "trick-combo", tricks })).toBe(false);
  }
});

test("requires a convex ordered four-corner area and a known camera frame", () => {
  expect(isSoloGameConfig(zone)).toBe(true);
  expect(isSoloGameConfig({ ...zone, targetPolygon: [...zone.targetPolygon!].reverse() })).toBe(true);
  expect(isSoloGameConfig({ ...zone, targetFrameSize: undefined })).toBe(false);
  for (const polygon of [rectangle(0, 0, 0.01, 0.01), [zone.targetPolygon![0], zone.targetPolygon![2], zone.targetPolygon![1], zone.targetPolygon![3]],
    [{ x: NaN, y: 0 }, ...zone.targetPolygon!.slice(1)], rectangle(-0.1, 0, 0.5, 0.5)]) {
    expect(isSoloGameConfig({ ...zone, targetPolygon: polygon })).toBe(false);
  }
});

test("polygon membership supports either winding and does not accept an outside foot", () => {
  expect(isPointInsideSoloPolygon({ x: 0.5, y: 0.5 }, zone.targetPolygon!)).toBe(true);
  expect(isPointInsideSoloPolygon({ x: 0.5, y: 0.5 }, [...zone.targetPolygon!].reverse())).toBe(true);
  expect(isPointInsideSoloPolygon({ x: 0.91, y: 0.5 }, zone.targetPolygon!)).toBe(false);
});

test("confirms three trick dwells in order and measures from the cue", () => {
  const result = verify(combo, sequence());
  expect(result).toMatchObject({ status: "verified", reasonCode: "combo_completed", metric: "combo_time", scoreMs: 1750,
    startMs: 0, endMs: 1750, evidence: { completedTricks: 3, targetFrameCount: 15 } });
  expect(getSoloComboProgress(sequence().slice(0, 10), combo.tricks!)).toBe(2);
  expect(getSoloComboProgress(sequence(), combo.tricks!)).toBe(3);
});

test("does not turn an unsupported or unclear pose into Stand", () => {
  expect(classifySoloTrick(posture(0, "stand"))).toBe("stand");
  const unclear = posture(0, "stand"); unclear.keypoints.neck.confidence = 0.1;
  expect(classifySoloTrick(unclear)).toBe("unknown");
});

test("requires a fresh transition for a nonconsecutive repeated trick", () => {
  const config: SoloGameConfig = { gameId: "trick-combo", tricks: ["sit", "down", "sit"] };
  expect(verify(config, sequence(config.tricks)).status).toBe("verified");
  expect(verify(config, Array.from({ length: 20 }, (_, i) => posture(i * 125))).status).toBe("not_performed");
});

test("a sustained wrong next trick rejects the ordered combo", () => {
  expect(verify(combo, sequence(["sit", "stand", "down"]))).toMatchObject({ status: "not_performed", reasonCode: "wrong_order", scoreMs: null });
});

test("short poses and unknown interruptions do not combine into a confirmed trick", () => {
  const frames = Array.from({ length: 9 }, (_, i) => posture(i * 125));
  frames[3].keypoints.neck.confidence = 0.1;
  expect(getSoloComboProgress(frames.slice(0, 6), combo.tricks!)).toBe(0);
  expect(verify(combo, frames).status).not.toBe("verified");
});

test.each(["native unknown", "multiple"])("combo cannot cross %s evidence", fault => {
  const frames = sequence();
  if (fault === "native unknown") frames[6].state = "unknown";
  else frames[6].animalCount = 2;
  expect(verify(combo, frames)).toMatchObject({ status: "unclear", scoreMs: null });
  expect(getSoloComboProgress(frames, combo.tricks!)).toBe(0);
});

test("a bounded geometric transition can precede a separately observed next dwell", () => {
  const frames = sequence();
  frames[5].keypoints.neck.confidence = 0.1;
  frames.splice(10, 0, posture(1250, "down"));
  frames.forEach((f, i) => { f.timestampMs = i * 125; });
  expect(verify(combo, frames)).toMatchObject({ status: "verified", evidence: { completedTricks: 3, unknownFrameCount: 1 } });
});

test("Spot measures only the longest continuously observed four-paw segment", () => {
  const frames = Array.from({ length: 13 }, (_, i) => posture(i * 125));
  frames[5].state = "unknown";
  expect(verify(zone, frames)).toMatchObject({ status: "verified", reasonCode: "zone_observed", metric: "zone_hold",
    scoreMs: 750, startMs: 750, endMs: 1500, capped: true, evidence: { unknownFrameCount: 1 } });
});

test("Spot does not join two short observed pieces over an unknown frame", () => {
  const frames = Array.from({ length: 7 }, (_, i) => posture(i * 125));
  frames[3].state = "unknown";
  expect(verify(zone, frames)).toMatchObject({ status: "unclear", scoreMs: null });
});

test.each(["outside", "missing", "weak", "multiple"])("Spot does not infer a fourth paw when %s", fault => {
  const frames = Array.from({ length: 9 }, (_, i) => posture(i * 125));
  frames.forEach(f => {
    if (fault === "outside") f.keypoints.rightBackPaw.x = 0.95;
    if (fault === "missing") delete f.keypoints.rightBackPaw;
    if (fault === "weak") f.keypoints.rightBackPaw.confidence = 0.1;
    if (fault === "multiple") f.animalCount = 2;
  });
  expect(verify(zone, frames).scoreMs).toBeNull();
});

test("target aspect must match the recording, while same-aspect resizing is allowed", () => {
  const frames = Array.from({ length: 9 }, (_, i) => posture(i * 125));
  expect(verify({ ...zone, targetFrameSize: { width: 1600, height: 900 } }, frames).reasonCode).toBe("invalid_config");
  expect(verify({ ...zone, targetFrameSize: { width: 2000, height: 2000 } }, frames).status).toBe("verified");
});

test("Red/Green requires outside start, progress, still red phases and a green finish dwell", () => {
  const result = verify(finish, lightRound());
  expect(result).toMatchObject({ status: "verified", reasonCode: "green_finish", metric: "finish_time", scoreMs: 6375, startMs: 0, endMs: 6375 });
  expect(result.evidence.redCheckedFrameCount).toBeGreaterThan(0);
  expect(result.evidence.completedRedStops).toBe(1);
});

test("Red/Green compares cumulative displacement against the red anchor, not just adjacent steps", () => {
  const frames = lightRound();
  frames.forEach((f, i) => {
    if (f.timestampMs >= 3500 && f.timestampMs <= 4875) frames[i] = moving(f.timestampMs, 0.25 + (f.timestampMs - 3500) / 125 * 0.005);
  });
  expect(verify(finish, frames)).toMatchObject({ status: "not_performed", reasonCode: "moved_on_red", scoreMs: null });
});

test("motion during the 400ms reaction grace is not counted as a red violation", () => {
  const frames = lightRound();
  frames.forEach((f, i) => {
    const extra = f.timestampMs < 3000 ? 0 : f.timestampMs <= 3375 ? (f.timestampMs - 3000) / 375 * 0.02 : 0.02;
    frames[i] = moving(f.timestampMs, approach(f.timestampMs) + extra);
  });
  expect(verify(finish, frames).status).toBe("verified");
});

test("head and tail-tip gestures do not become whole-body motion", () => {
  const frames = lightRound();
  frames.forEach((f, i) => {
    f.keypoints.nose = { x: i % 2 ? 0.1 : 0.9, y: 0.1, confidence: 0.99 };
    f.keypoints.tailTop = { x: i % 2 ? 0.9 : 0.1, y: 0.9, confidence: 0.99 };
  });
  expect(verify(finish, frames).status).toBe("verified");
});

test.each(["unknown", "multiple", "camera jump", "dimensions"])("Red/Green does not score %s", fault => {
  const frames = lightRound();
  if (fault === "unknown") frames[8].state = "unknown";
  if (fault === "multiple") frames[8].animalCount = 2;
  if (fault === "camera jump") frames[8] = moving(1000, 0.3);
  if (fault === "dimensions") frames[8].frameWidth = 1100;
  expect(verify(finish, frames)).toMatchObject({ status: "unclear", scoreMs: null });
});

test("starting at the finish or merely staying outside cannot win", () => {
  const inside = Array.from({ length: 9 }, (_, i) => moving(i * 125, 0.45));
  expect(verify(finish, inside).reasonCode).toBe("started_in_finish");
  const outside = Array.from({ length: 53 }, (_, i) => moving(i * 125));
  expect(verify(finish, outside)).toMatchObject({ status: "not_performed", reasonCode: "finish_not_reached" });
});

test("an arrival that never holds for 400ms on green does not finish", () => {
  const frames = Array.from({ length: 40 }, (_, i) => {
    const t = i * 125;
    return moving(t, Math.min(0.45, t / 2875 * 0.45));
  });
  expect(verify(finish, frames).scoreMs).toBeNull();
});

test("cue uncertainty gates observations but never makes a speed score artificially faster", () => {
  const frames = Array.from({ length: 6 }, (_, i) => posture(i * 125)).concat(sequence().map(f => ({ ...f, timestampMs: f.timestampMs + 750 })));
  const result = verify(combo, frames, { cueUncertaintyMs: 750 });
  expect(result).toMatchObject({ status: "verified", startMs: 0, endMs: 2500, scoreMs: 2500, evidence: { cueUncertaintyMs: 750 } });
  expect(verify(combo, frames, { cueUncertaintyMs: 751 }).reasonCode).toBe("invalid_timeline");
});

test("motion near an uncertain red boundary cannot be called either a valid stop or a definite violation", () => {
  const frames = lightRound();
  frames.forEach((f, i) => {
    const extra = f.timestampMs < 3500 ? 0 : f.timestampMs < 3750 ? (f.timestampMs - 3500) / 125 * 0.02 : 0.02;
    frames[i] = moving(f.timestampMs, approach(f.timestampMs) + extra);
  });
  expect(verify(finish, frames, { cueUncertaintyMs: 250 })).toMatchObject({ status: "unclear", reasonCode: "light_timing_uncertain" });
  expect(verify(finish, frames).reasonCode).toBe("moved_on_red");
});

test("an early green arrival cannot skip the required complete red stop", () => {
  const frames = Array.from({ length: 21 }, (_, i) => moving(i * 125, Math.min(0.45, i * 125 / 1500 * 0.45)));
  expect(verify(finish, frames)).toMatchObject({ status: "not_performed", reasonCode: "red_stop_not_completed", scoreMs: null });
});

test("movement after the nominal red end but before its latest possible end cannot escape the stop check", () => {
  const frames = lightRound();
  frames.forEach((f, i) => { if (f.timestampMs === 5125) frames[i] = moving(f.timestampMs, 0.28); });
  expect(verify(finish, frames, { cueUncertaintyMs: 250 })).toMatchObject({ status: "unclear", reasonCode: "light_timing_uncertain", scoreMs: null });
});

test("a position change between the last red sample and first green sample is not silently ignored", () => {
  const frames = lightRound();
  frames[40] = moving(5000, 0.29);
  expect(verify(finish, frames)).toMatchObject({ status: "unclear", reasonCode: "light_timing_uncertain", scoreMs: null });
});

test("a complete uncertain-clock stop can finish only once green is certain", () => {
  const frames = Array.from({ length: 59 }, (_, i) => {
    const t = i * 125;
    const x = t < 3000 ? 0.25 * t / 3000 : t < 5750 ? 0.25 : Math.min(0.45, 0.25 + (t - 5750) / 875 * 0.2);
    return moving(t, x);
  });
  expect(verify(finish, frames, { cueUncertaintyMs: 750 })).toMatchObject({ status: "verified", evidence: { completedRedStops: 1 } });
});

test.each(["duplicate", "gap", "wrong source", "negative cue", "late end", "missing tail"])("rejects %s timeline/evidence", fault => {
  const frames = sequence();
  const input: Parameters<typeof verifySoloGame>[0] = { config: combo, cueVideoMs: 0, endVideoMs: 1750,
    analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 1875, sampleIntervalMs: 125, frames } };
  if (fault === "duplicate") frames[5].timestampMs = frames[4].timestampMs;
  if (fault === "gap") frames.splice(5, 2);
  if (fault === "wrong source") (input.analysis as { source: string }).source = "synthetic-model";
  if (fault === "negative cue") input.cueVideoMs = -1;
  if (fault === "late end") input.endVideoMs = 3000;
  if (fault === "missing tail") frames.splice(10);
  expect(verifySoloGame(input)).toMatchObject({ status: "unclear", scoreMs: null });
});

test("results and config snapshots are immutable and copied results cannot be saved", () => {
  const result = verify(combo, sequence());
  expect(isVerifiedSoloGameResult(result)).toBe(true);
  expect(isVerifiedSoloGameResult({ ...result })).toBe(false);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.evidence)).toBe(true);
  expect(Object.isFrozen(result.config)).toBe(true);
  expect(Object.isFrozen(result.config.tricks)).toBe(true);
});
