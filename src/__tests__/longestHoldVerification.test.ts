import {
  classifyLongestPose, isVerifiedLongestHoldResult, verifyLongestHold,
  type LongestHoldStance,
} from "../features/game/flow/longestHoldVerification";

type Frame = Parameters<typeof classifyLongestPose>[0];
function frame(timestampMs: number, pose: "sit" | "down" | "other" = "sit"): Frame {
  const coordinates = pose === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : pose === "down"
      ? { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] }
      : { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const keypoints: Frame["keypoints"] = {};
  Object.entries(coordinates).forEach(([joint, [x, y]]) => {
    const names = joint === "neck" || joint === "tailBottom" ? [joint] : [`left${joint}`, `right${joint}`];
    names.forEach(name => { keypoints[name] = { x, y, confidence: 0.95 }; });
  });
  return { timestampMs, state: "pose", animalCount: 1, frameWidth: 1000, frameHeight: 1000, keypoints };
}
const frames = (pose: LongestHoldStance = "sit") => Array.from({ length: 25 }, (_, index) =>
  frame(index * 125, index < 4 || index >= 17 ? "other" : pose));
const verify = (values = frames(), extra: Partial<Parameters<typeof verifyLongestHold>[0]> = {}) => verifyLongestHold({
  stance: "sit", cueVideoMs: 0, endVideoMs: 3000, capped: false,
  analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 3125, sampleIntervalMs: 125, frames: values }, ...extra,
});

// SYNTHETIC LEGACY VERIFIER CONTRACTS: side-view geometry and fixed-image motion
// exercise timing/abstention rules only. No real-dog or handheld frontal 0–60
// degree capture accuracy is established by these fixtures.
test.each(["sit", "down", "other"] as const)("classifies clear side-view %s geometry", pose => {
  expect(classifyLongestPose(frame(0, pose))).toBe(pose);
});

test.each(["sit", "down", "other"] as const)("tail-tip movement cannot change %s classification", pose => {
  const value = frame(0, pose);
  for (const [x, y] of [[0.05, 0.05], [0.95, 0.95], [0.5, 0.1]]) {
    value.keypoints.tailTop = { x, y, confidence: 0.99 };
    expect(classifyLongestPose(value)).toBe(pose);
  }
  delete value.keypoints.tailBottom;
  delete value.keypoints.leftBackElbow;
  delete value.keypoints.rightBackElbow;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("corrects normalized coordinate aspect ratio before measuring angles", () => {
  const value = frame(0);
  value.frameWidth = 1600; value.frameHeight = 900;
  Object.values(value.keypoints).forEach(point => { point.x *= 900 / 1600; });
  expect(classifyLongestPose(value)).toBe("sit");
});

test.each(["missing", "low confidence", "multiple animals", "unknown frame", "missing dimensions"])("returns unknown for %s evidence", fault => {
  const value = frame(0);
  if (fault === "missing") delete value.keypoints.neck;
  if (fault === "low confidence") {
    value.keypoints.tailBottom.confidence = 0.1;
    value.keypoints.leftBackElbow.confidence = 0.1;
    value.keypoints.rightBackElbow.confidence = 0.1;
  }
  if (fault === "multiple animals") value.animalCount = 2;
  if (fault === "unknown frame") value.state = "unknown";
  if (fault === "missing dimensions") value.frameWidth = 0;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("confirms a hold then backdates the start and excludes unobserved time before the break", () => {
  const result = verify();
  expect(result).toMatchObject({ status: "verified", startMs: 500, endMs: 2000, heldMs: 1500, capped: false,
    evidence: { breakVideoMs: 2125 }, method: "On-device posture check" });
  expect(isVerifiedLongestHoldResult(result)).toBe(true);
  expect(isVerifiedLongestHoldResult({ ...result })).toBe(false);
  expect(Object.isFrozen(result)).toBe(true);
  expect(Object.isFrozen(result.evidence)).toBe(true);
});

test("verifies down independently and does not award it for standing", () => {
  expect(verify(frames("down"), { stance: "down" }).status).toBe("verified");
  expect(verify(Array.from({ length: 25 }, (_, index) => frame(index * 125, "other")), { stance: "down" })).toMatchObject({ status: "not_performed", heldMs: null });
});

test("slow cumulative translation cannot earn a stationary hold even when each frame resembles Down", () => {
  const values = Array.from({ length: 25 }, (_, index) => {
    const value = frame(index * 125, "down");
    Object.values(value.keypoints).forEach(point => { point.x += index * .004; });
    return value;
  });
  expect(verify(values, { stance: "down", capped: true })).toMatchObject({ status: "unclear", reasonCode: "movement_observed", heldMs: null });
});

test("small bounded keypoint jitter does not accumulate into a movement violation", () => {
  const values = Array.from({ length: 25 }, (_, index) => {
    const value = frame(index * 125, "down");
    Object.values(value.keypoints).forEach(point => { point.x += index % 2 === 0 ? .002 : -.002; });
    return value;
  });
  expect(verify(values, { stance: "down", capped: true })).toMatchObject({ status: "verified", heldMs: 3000 });
});

test("a displaced final target sample is not silently included in a hold", () => {
  const values = Array.from({ length: 25 }, (_, index) => frame(index * 125, "down"));
  Object.values(values[24].keypoints).forEach(point => { point.x += .08; });
  expect(verify(values, { stance: "down", capped: true })).toMatchObject({ status: "unclear", reasonCode: "movement_observed", heldMs: null });
});

test("a changed image orientation cannot reuse the previous hold geometry", () => {
  const values = frames(); values[10].frameWidth = 1600;
  expect(verify(values)).toMatchObject({ status: "unclear", reasonCode: "invalid_timeline", heldMs: null });
});

test.each(["missing joint", "low confidence", "multiple dogs", "frame gap"])("does not bridge %s within an established hold", fault => {
  const values = frames();
  if (fault === "missing joint") delete values[10].keypoints.neck;
  if (fault === "low confidence") values[10].keypoints.neck.confidence = 0.2;
  if (fault === "multiple dogs") values[10].animalCount = 2;
  if (fault === "frame gap") values.splice(10, 1);
  expect(verify(values)).toMatchObject(fault === "missing joint" || fault === "low confidence"
    ? { status: "verified", reasonCode: "visibility_lost", capped: true, startMs: 500, endMs: 1125, heldMs: 625 }
    : { status: "unclear", heldMs: null });
});

test("a short possible break is not silently added to a hold", () => {
  const values = frames(); values[11] = frame(1375, "other");
  expect(verify(values)).toMatchObject({ status: "unclear", reasonCode: "short_break", heldMs: null });
});

test("ends at the last clear target frame when a brief ambiguous rise leads to a confirmed break", () => {
  const values = frames();
  for (const index of [17, 18]) values[index] = { ...values[index], state: "unknown", keypoints: {} };
  expect(verify(values)).toMatchObject({ status: "verified", startMs: 500, endMs: 2000, heldMs: 1500,
    reasonCode: "posture_break", evidence: { breakVideoMs: 2375 } });
});

test("does not bridge a long loss of visibility to a later posture change", () => {
  const values = frames();
  for (const index of [17, 18, 19, 20, 21]) values[index] = { ...values[index], state: "unknown", keypoints: {} };
  expect(verify(values)).toMatchObject({ status: "verified", reasonCode: "visibility_lost", capped: true, startMs: 500, endMs: 2000, heldMs: 1500 });
});

test("does not mistake a second dog for a brief posture transition", () => {
  const values = frames();
  values[17] = { ...values[17], state: "unknown", animalCount: 2, keypoints: {} };
  expect(verify(values)).toMatchObject({ status: "unclear", heldMs: null });
});

test("an unresolved ending retains only the observed prefix as a minimum, never the uncertain interval", () => {
  const values = frames().slice(0, 19);
  for (const index of [17, 18]) values[index] = { ...values[index], state: "unknown", keypoints: {} };
  expect(verify(values, { endVideoMs: 2250, allowTruncatedHold: true })).toMatchObject({ status: "verified", reasonCode: "visibility_lost", capped: true, heldMs: 1500, endMs: 2000 });
});

test("uses the first confirmed hold even when a later hold is longer", () => {
  const values = [...frames(), ...Array.from({ length: 40 }, (_, i) => frame(3125 + i * 125))];
  const result = verify(values, { endVideoMs: 8000, analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 8125, sampleIntervalMs: 125, frames: values } });
  expect(result).toMatchObject({ status: "verified", heldMs: 1500, startMs: 500 });
});

test("caps a still-held posture at the last observed frame, explicitly as a lower bound", () => {
  const values = Array.from({ length: 16 }, (_, index) => frame(index * 125));
  expect(verify(values, { capped: true, endVideoMs: 2000,
    analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 2000, sampleIntervalMs: 125, frames: values } }))
    .toMatchObject({ status: "verified", capped: true, heldMs: 1875, endMs: 1875, reasonCode: "cap_reached" });
});

test("manual ending while holding and an unfinished break cannot invent a completed score", () => {
  const values = Array.from({ length: 25 }, (_, index) => frame(index * 125));
  expect(verify(values)).toMatchObject({ status: "unclear", reasonCode: "unfinished_hold" });
  values[24] = frame(3000, "other");
  expect(verify(values)).toMatchObject({ status: "unclear", reasonCode: "short_break" });
});

test("explicit manual ending stores only a fully observed hold minimum", () => {
  const values = Array.from({ length: 24 }, (_, index) => frame(index * 125));
  const result = verify(values, { allowTruncatedHold: true });
  expect(result).toMatchObject({ status: "verified", reasonCode: "recording_ended", capped: true, startMs: 0, endMs: 2875, heldMs: 2875 });
  expect(isVerifiedLongestHoldResult(result)).toBe(true);
});

test.each(["unknown last frame", "missing tail", "unfinished break"])("manual ending cannot hide %s", fault => {
  const values = Array.from({ length: 25 }, (_, index) => frame(index * 125));
  if (fault === "unknown last frame") values[24].state = "unknown";
  if (fault === "missing tail") values.splice(22);
  if (fault === "unfinished break") values[24] = frame(3000, "other");
  expect(verify(values, { allowTruncatedHold: true })).toMatchObject(fault === "unknown last frame"
    ? { status: "verified", reasonCode: "visibility_lost", capped: true, heldMs: 2875, endMs: 2875 }
    : { status: "unclear", heldMs: null });
});

test("the configured cap retains its distinct reason when manual ending is also allowed", () => {
  const values = Array.from({ length: 25 }, (_, index) => frame(index * 125));
  expect(verify(values, { capped: true, allowTruncatedHold: true })).toMatchObject({ status: "verified", reasonCode: "cap_reached", capped: true });
});

test.each(["duplicate timestamp", "wrong source", "invalid cue", "past duration"])("rejects %s", fault => {
  const values = frames();
  const input: Parameters<typeof verifyLongestHold>[0] = { stance: "sit", cueVideoMs: 0, endVideoMs: 3000, capped: false,
    analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 3125, sampleIntervalMs: 125, frames: values } };
  if (fault === "duplicate timestamp") values[6].timestampMs = values[5].timestampMs;
  if (fault === "wrong source") (input.analysis as { source: string }).source = "demo";
  if (fault === "invalid cue") input.cueVideoMs = NaN;
  if (fault === "past duration") input.endVideoMs = 8000;
  expect(verifyLongestHold(input)).toMatchObject({ status: "unclear", heldMs: null });
});

test("never counts posture evidence before the actual cue", () => {
  expect(verify(frames(), { cueVideoMs: 1000 })).toMatchObject({ status: "verified", startMs: 1000, endMs: 2000, heldMs: 1000 });
});
