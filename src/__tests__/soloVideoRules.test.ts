import {
  DOG_VIDEO_EVIDENCE_VERSION, evaluateSoloVideo, parseDogVideoEvidence, parseSoloVideoContext, SOLO_VIDEO_PROMPT_VERSION, soloVideoRulesVersion,
  type DogVideoEvidence, type DogVideoSegment, type SoloVideoConfiguration, type SoloVideoContext,
} from "../../supabase/functions/_shared/solo-video";
import { parseSoloVideoReceipt } from "../features/dog-perception/videoReceipt";

// Synthetic evidence tests verify deterministic rules; they do not measure Gemini animal accuracy.
const polygon = [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }];
const frame = { width: 720, height: 1280 };
function context(configuration: SoloVideoConfiguration = { gameId: "longest-sit", stance: "sit" }, patch: Partial<SoloVideoContext> = {}): SoloVideoContext {
  return parseSoloVideoContext({ version: 1, recordingId: "solo-test", dogId: "dog-test", recordedAt: "2026-11-14T12:00:00.000Z",
    cueVideoMs: 0, cueUncertaintyMs: 0, videoDurationMs: 20000, configuration,
    ...(configuration.gameId === "spot-sprint" || configuration.gameId === "red-light-green-light"
      ? { targetReference: { timestampMs: 0, polygon, frameWidth: 720, frameHeight: 1280 } } : {}), ...patch });
}
const combo = { gameId: "trick-combo", tricks: ["sit", "down", "stand"] } as const;
const spot = { gameId: "spot-sprint", targetPolygon: polygon, targetFrameSize: frame } as const;
const redGreen = { ...spot, gameId: "red-light-green-light" } as const;
type Piece = [number, Partial<DogVideoSegment>];
function evidence(ctx: SoloVideoContext, pieces: Piece[], patch: Partial<DogVideoEvidence> = {}): DogVideoEvidence {
  let startMs = 0;
  const segments = pieces.map(([endMs, fields]) => {
    const value: DogVideoSegment = { startMs, endMs, dogVisible: true, dogCount: 1, posture: "stand", bodyMotion: "stationary",
      cameraMotion: "moving", targetRelation: "all_paws_outside", targetContinuouslyIdentified: true, progressTowardTarget: "no",
      evidence: "Synthetic observed evidence", visibilityLimitations: [], ...fields };
    startMs = endMs;
    return value;
  });
  return parseDogVideoEvidence({ schemaVersion: DOG_VIDEO_EVIDENCE_VERSION, durationMs: ctx.videoDurationMs,
    boundaryUncertaintyMs: 125, targetDogUnambiguous: true,
    targetReferenceMatched: ctx.targetReference ? "yes" : "not_required", segments, ...patch }, ctx);
}
const assess = (ctx: SoloVideoContext, pieces: Piece[], patch: Partial<DogVideoEvidence> = {}) => evaluateSoloVideo(ctx, evidence(ctx, pieces, patch));
const passingRedGreen: Piece[] = [[3000, { bodyMotion: "moving" }], [6000, {}],
  [8000, { bodyMotion: "moving", targetRelation: "all_paws_inside", progressTowardTarget: "yes" }],
  [20000, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]];

test("requires a complete clock-aligned 20-second recording and supported configuration", () => {
  const original = context();
  for (const patch of [{ videoDurationMs: 19999 }, { cueVideoMs: 10001, videoDurationMs: 35000 }, { cueUncertaintyMs: 751 },
    { videoDurationMs: Infinity }, { recordedAt: "invalid" }, { configuration: { gameId: "paws-says" } },
    { configuration: { gameId: "trick-combo", tricks: ["sit", "sit", "down"] } }]) {
    expect(() => parseSoloVideoContext({ ...original, ...patch })).toThrow();
  }
  expect(context({ gameId: "trick-combo", tricks: ["sit", "down", "sit"] }).configuration).toMatchObject({ tricks: ["sit", "down", "sit"] });
});

test("target games require a usable reference from the recorded video in the same orientation", () => {
  const original = context(spot);
  for (const patch of [{ targetReference: undefined }, { targetReference: { ...original.targetReference, timestampMs: 1 } },
    { targetReference: { ...original.targetReference, frameWidth: 1280, frameHeight: 720 } },
    { targetReference: { ...original.targetReference, polygon: [polygon[0], polygon[2], polygon[1], polygon[3]] } }]) {
    expect(() => parseSoloVideoContext({ ...original, ...patch })).toThrow();
  }
  expect(Object.isFrozen(original.targetReference?.polygon)).toBe(true);
});

test("rejects timeline gaps, overlaps, missing tail, nonfinite values and oversized segment lists", () => {
  const ctx = context(), good = evidence(ctx, [[1000, { posture: "sit" }], [20000, {}]]);
  for (const segments of [
    [{ ...good.segments[0], endMs: 990 }, good.segments[1]],
    [good.segments[0], { ...good.segments[1], startMs: 900 }],
    [{ ...good.segments[0], endMs: 0 }, good.segments[1]],
    [good.segments[0], { ...good.segments[1], endMs: 19990 }],
    [good.segments[0], { ...good.segments[1], startMs: NaN }],
    Array.from({ length: 513 }, (_, i) => ({ ...good.segments[0], startMs: i, endMs: i + 1 })),
  ]) expect(() => parseDogVideoEvidence({ ...good, segments }, ctx)).toThrow();
  expect(() => parseDogVideoEvidence({ ...good, durationMs: 19000 }, ctx)).toThrow();
  expect(() => parseDogVideoEvidence({ ...good, segments: [{ ...good.segments[0], posture: "paw" }, good.segments[1]] }, ctx)).toThrow();
});

test("parsers copy and freeze caller-owned evidence", () => {
  const ctx = context();
  const original = JSON.parse(JSON.stringify(evidence(ctx, [[20000, { posture: "sit" }]])));
  const parsed = parseDogVideoEvidence(original, ctx);
  original.segments[0].posture = "down";
  expect(parsed.segments[0].posture).toBe("sit");
  expect(Object.isFrozen(parsed.segments[0])).toBe(true);
  expect(Object.isFrozen(parsed.segments[0].visibilityLimitations)).toBe(true);
});

test("hold confirms the first stationary target and a sustained break, excluding uncertain boundaries", () => {
  const result = assess(context(), [[1500, { posture: "sit" }], [2500, {}], [12000, { posture: "sit" }], [20000, {}]]);
  expect(result).toMatchObject({ status: "verified", metric: "hold_time", reasonCode: "posture_break", startMs: 0, endMs: 1375, scoreMs: 1375, capped: false });
});

test("camera movement alone does not invalidate a stationary hold", () => {
  const ctx = context();
  const movingCamera = assess(ctx, [[20000, { posture: "sit", cameraMotion: "moving" }]]);
  const stillCamera = assess(ctx, [[20000, { posture: "sit", cameraMotion: "still" }]]);
  expect(movingCamera).toEqual(stillCamera);
  expect(movingCamera).toMatchObject({ status: "verified", scoreMs: 20000, capped: true });
});

test("hold uses native cue offset and uncertainty instead of recording zero", () => {
  const ctx = context(undefined, { cueVideoMs: 3000, cueUncertaintyMs: 250, videoDurationMs: 23500 });
  expect(assess(ctx, [[23500, { posture: "sit" }]])).toMatchObject({ status: "verified", startMs: 3250, endMs: 23000, scoreMs: 19750 });
});

test("body movement, a short break and insufficient stable dwell do not create hold scores", () => {
  expect(assess(context(), [[2000, { posture: "sit" }], [20000, { posture: "sit", bodyMotion: "moving" }]])).toMatchObject({ status: "unclear", scoreMs: null, reasonCode: "movement_observed" });
  expect(assess(context(), [[2000, { posture: "sit" }], [2200, {}], [20000, { posture: "sit" }]])).toMatchObject({ status: "unclear", scoreMs: null, reasonCode: "short_break" });
  expect(assess(context(), [[700, { posture: "sit" }], [20000, {}]])).toMatchObject({ status: "unclear", scoreMs: null });
  expect(assess(context(), [[20000, {}]])).toMatchObject({ status: "not_performed", scoreMs: null });
});

test("unknown hold time is excluded and never joins two holds", () => {
  expect(assess(context(), [[2000, { posture: "sit" }], [2800, { posture: "unknown", bodyMotion: "unknown" }],
    [20000, { posture: "sit" }]])).toMatchObject({ status: "verified", reasonCode: "visibility_lost", scoreMs: 1875, capped: true });
});

test("unidentified or multiple dogs and excessive timing uncertainty remain unclear", () => {
  const ctx = context();
  for (const patch of [{ targetDogUnambiguous: false }, { boundaryUncertaintyMs: 501 }]) {
    expect(assess(ctx, [[20000, { posture: "sit" }]], patch)).toMatchObject({ status: "unclear", scoreMs: null });
  }
  expect(assess(ctx, [[20000, { posture: "sit", dogCount: 2 }]])).toMatchObject({ status: "unclear", reasonCode: "dog_identity_unclear" });
  expect(assess(ctx, [[20000, { posture: "sit" }]], { boundaryUncertaintyMs: 0 }).timingUncertaintyMs).toBe(125);
});

test("combo requires three stable poses in order and times completion from the cue", () => {
  expect(assess(context(combo), [[1000, { posture: "sit" }], [2000, { posture: "down" }], [20000, { posture: "stand" }]]))
    .toMatchObject({ status: "verified", metric: "combo_time", completedTricks: 3, scoreMs: 2525, startMs: 0, endMs: 2525 });
  const ctx = context(combo, { cueVideoMs: 3000, cueUncertaintyMs: 250, videoDurationMs: 23000 });
  expect(assess(ctx, [[4000, { posture: "sit" }], [5000, { posture: "down" }], [23000, { posture: "stand" }]]))
    .toMatchObject({ status: "verified", scoreMs: 2525, startMs: 3000, endMs: 5525 });
});

test("combo allows a preceding pose and nonadjacent repetition", () => {
  expect(assess(context({ gameId: "trick-combo", tricks: ["sit", "down", "sit"] }), [[1000, {}], [2000, { posture: "sit" }],
    [3000, { posture: "down" }], [20000, { posture: "sit" }]])).toMatchObject({ status: "verified", completedTricks: 3 });
});

test("combo rejects sustained wrong order, long ambiguity and missing sequence", () => {
  expect(assess(context(combo), [[1000, { posture: "sit" }], [2000, {}], [20000, { posture: "down" }]]))
    .toMatchObject({ status: "not_performed", reasonCode: "wrong_order", scoreMs: null, completedTricks: 1 });
  expect(assess(context(combo), [[1000, { posture: "sit" }], [1800, { posture: "unknown" }], [2800, { posture: "down" }], [20000, {}]]))
    .toMatchObject({ status: "unclear", reasonCode: "unclear_pose", scoreMs: null });
  expect(assess(context(combo), [[20000, { posture: "sit" }]])).toMatchObject({ status: "not_performed", reasonCode: "combo_incomplete" });
});

test("spot chooses the longest uninterrupted interval and does not join an occlusion", () => {
  expect(assess(context(spot), [[1500, { targetRelation: "all_paws_inside" }], [2000, {}],
    [5000, { targetRelation: "all_paws_inside" }], [6000, { targetRelation: "unknown" }],
    [8000, { targetRelation: "all_paws_inside" }], [20000, {}]]))
    .toMatchObject({ status: "verified", metric: "zone_hold", scoreMs: 2750, startMs: 2125, endMs: 4875, capped: true });
});

test("spot cannot infer hidden paws or use an unmatched/lost physical target", () => {
  const ctx = context(spot);
  expect(assess(ctx, [[20000, { targetRelation: "unknown", visibilityLimitations: ["rear paws hidden"] }]])).toMatchObject({ status: "unclear", scoreMs: null });
  expect(assess(ctx, [[20000, { targetRelation: "all_paws_inside", targetContinuouslyIdentified: false }]])).toMatchObject({ status: "unclear", scoreMs: null });
  expect(assess(ctx, [[20000, { targetRelation: "all_paws_inside" }]], { targetReferenceMatched: "unknown" })).toMatchObject({ status: "unclear", reasonCode: "target_not_matched" });
  expect(assess(ctx, [[20000, { targetRelation: "partial" }]])).toMatchObject({ status: "not_performed", scoreMs: null });
});

test("red/green requires outside start, one full stop and a real green finish", () => {
  expect(assess(context(redGreen), passingRedGreen)).toMatchObject({ status: "verified", metric: "finish_time",
    scoreMs: 6525, completedRedStops: 1, startMs: 0, endMs: 6525, capped: false });
});

test("red/green applies the native cue and its uncertainty", () => {
  const ctx = context(redGreen, { cueVideoMs: 3000, cueUncertaintyMs: 250, videoDurationMs: 23500 });
  const pieces = passingRedGreen.map(([end, fields]) => [end + 3000, fields] as Piece);
  pieces[pieces.length - 1][0] = 23500;
  expect(assess(ctx, pieces)).toMatchObject({ status: "verified", completedRedStops: 1, startMs: 3000, endMs: 9525, scoreMs: 6525 });
});

test("red/green fails observed movement on certainly red, regardless of camera motion", () => {
  const pieces = passingRedGreen.map(([end, fields]) => [end, { ...fields }] as Piece);
  pieces[0][0] = 4500;
  expect(assess(context(redGreen), pieces)).toMatchObject({ status: "not_performed", reasonCode: "moved_on_red", scoreMs: null });
});

test("red/green does not turn uncertain light-boundary movement into a pass or failure", () => {
  const pieces: Piece[] = [[3000, { bodyMotion: "moving" }], [4800, {}],
    [8000, { bodyMotion: "moving", targetRelation: "all_paws_inside", progressTowardTarget: "yes" }],
    [20000, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]];
  expect(assess(context(redGreen), pieces)).toMatchObject({ status: "unclear", reasonCode: "light_timing_uncertain", scoreMs: null });
});

test("red/green does not accept a partly inside start, hidden finish paws or missing progress", () => {
  const insideStart = passingRedGreen.map(([end, fields]) => [end, { ...fields }] as Piece);
  insideStart[0][1] = { ...insideStart[0][1], targetRelation: "partial" };
  expect(assess(context(redGreen), insideStart)).toMatchObject({ status: "not_performed", reasonCode: "started_in_finish" });
  const hidden: Piece[] = [[3000, { bodyMotion: "moving" }], [6000, {}],
    [20000, { targetRelation: "unknown", progressTowardTarget: "yes" }]];
  expect(assess(context(redGreen), hidden)).toMatchObject({ status: "unclear", scoreMs: null });
  const noProgress: Piece[] = [[3000, { bodyMotion: "moving" }], [6000, {}], [20000, { targetRelation: "all_paws_inside", progressTowardTarget: "no" }]];
  expect(assess(context(redGreen), noProgress)).toMatchObject({ status: "not_performed", reasonCode: "finish_not_reached", scoreMs: null });
});

test("a completed finish is not invalidated by later irrelevant movement", () => {
  const pieces = passingRedGreen.map(([end, fields]) => [end, { ...fields }] as Piece);
  pieces[3][1] = { ...pieces[3][1], bodyMotion: "moving" };
  expect(assess(context(redGreen), pieces)).toMatchObject({ status: "verified", scoreMs: 6525 });
});

test("red/green cross-checks claimed progress against observed movement on green", () => {
  expect(assess(context(redGreen), [[6000, {}], [20000, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]]))
    .toMatchObject({ status: "unclear", reasonCode: "progress_unclear", scoreMs: null });
});

test("red/green gives a real dog time to stop and lets it leave right on green", () => {
  const run = (stopMs: number, goMs: number, cueUncertaintyMs = 350, boundaryUncertaintyMs = 125) => {
    const ctx = context(redGreen, { cueVideoMs: 3000, cueUncertaintyMs, videoDurationMs: 23500 });
    const pieces: Piece[] = [[3000, {}], [6000 + stopMs, { bodyMotion: "moving" }], [8000 + goMs, {}],
      [10000, { bodyMotion: "moving", targetRelation: "all_paws_inside", progressTowardTarget: "yes" }],
      [23500, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]];
    const seen = evidence(ctx, pieces, { boundaryUncertaintyMs });
    return { now: evaluateSoloVideo(ctx, seen).status, before: evaluateSoloVideo(ctx, seen, "solo-gemini-v1").status,
      reason: evaluateSoloVideo(ctx, seen).reasonCode };
  };
  expect(run(800, 0)).toMatchObject({ now: "verified", before: "unclear" });
  expect(run(200, 0)).toMatchObject({ now: "verified", before: "unclear" });
  expect(run(500, 0, 350, 500)).toMatchObject({ now: "verified" });
  // Still running well into red, or leaving well before green, is still caught.
  expect(run(1600, 0)).toMatchObject({ now: "not_performed", reason: "moved_on_red" });
  expect(run(800, -600)).toMatchObject({ now: "not_performed", reason: "moved_on_red" });
  expect(run(1000, 0).now).toBe("unclear");
});

test("only red/green moved to the new rules version", () => {
  expect(soloVideoRulesVersion("red-light-green-light")).toBe("solo-gemini-v2");
  for (const id of ["longest-sit", "trick-combo", "spot-sprint"] as const) expect(soloVideoRulesVersion(id)).toBe("solo-gemini-v1");
});

test("saved red/green results keep the rules they were scored with", () => {
  const ctx = context(redGreen, { cueVideoMs: 3000, cueUncertaintyMs: 350, videoDurationMs: 23500 });
  const seen = evidence(ctx, [[3000, {}], [6800, { bodyMotion: "moving" }], [8000, {}],
    [10000, { bodyMotion: "moving", targetRelation: "all_paws_inside", progressTowardTarget: "yes" }],
    [23500, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]]);
  const receipt = (rulesVersion: "solo-gemini-v1" | "solo-gemini-v2") => ({ version: 1, provider: "gemini", model: "gemini-4-hydrogen",
    promptVersion: SOLO_VIDEO_PROMPT_VERSION, rulesVersion, requestId: "request", userId: "user", dogId: ctx.dogId, recordingId: ctx.recordingId,
    context: ctx, videoSha256: "a".repeat(64), assessedAt: "2026-12-22T12:00:00.000Z", latencyMs: 1000, evidence: seen,
    assessment: evaluateSoloVideo(ctx, seen, rulesVersion) });
  expect(parseSoloVideoReceipt(receipt("solo-gemini-v1")).assessment.status).toBe("unclear");
  expect(parseSoloVideoReceipt(receipt("solo-gemini-v2")).assessment.status).toBe("verified");
  expect(() => parseSoloVideoReceipt({ ...receipt("solo-gemini-v2"), rulesVersion: "solo-gemini-v1" })).toThrow();
});
