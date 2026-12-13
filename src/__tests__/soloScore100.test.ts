import { scoreSoloVideo, SOLO_SCORE_VERSION } from "../features/game/flow/soloScore100";
import { evaluateSoloVideo, parseDogVideoEvidence, parseSoloVideoContext,
  type SoloVideoAssessment, type SoloVideoContext } from "../features/dog-perception/video";

function context(gameId: SoloVideoContext["configuration"]["gameId"] = "longest-sit"): SoloVideoContext {
  return parseSoloVideoContext({ version: 1, recordingId: "score-fixture", dogId: "dog", recordedAt: "2026-11-14T12:00:00.000Z",
    configuration: gameId === "longest-sit" ? { gameId, stance: "sit" } : gameId === "trick-combo" ? { gameId, tricks: ["sit", "down", "stand"] }
      : { gameId, targetPolygon: [{ x: .2, y: .2 }, { x: .8, y: .2 }, { x: .8, y: .8 }, { x: .2, y: .8 }], targetFrameSize: { width: 720, height: 1280 } },
    cueVideoMs: 0, cueUncertaintyMs: 0, videoDurationMs: 20_000,
    ...(gameId === "spot-sprint" || gameId === "red-light-green-light" ? { targetReference: { timestampMs: 0,
      polygon: [{ x: .2, y: .2 }, { x: .8, y: .2 }, { x: .8, y: .8 }, { x: .2, y: .8 }], frameWidth: 720, frameHeight: 1280 } } : {}) });
}
const metrics = { "longest-sit": "hold_time", "trick-combo": "combo_time", "spot-sprint": "zone_hold", "red-light-green-light": "finish_time" } as const;
const assessment = (ctx: SoloVideoContext, scoreMs: number | null, overrides: Partial<SoloVideoAssessment> = {}): SoloVideoAssessment => ({
  status: "verified", scoreMs, startMs: 0, endMs: scoreMs, capped: false, metric: metrics[ctx.configuration.gameId],
  reasonCode: "test-only", reason: "Synthetic scoring contract fixture", completedTricks: 3, completedRedStops: 1,
  timingUncertaintyMs: 125, ...overrides,
});

test.each(["longest-sit", "spot-sprint"] as const)("%s keeps the verified hold fraction, and capped does not award 100", game => {
  const ctx = context(game);
  for (const [ms, points] of [[20_000, 100], [14_000, 70], [10_000, 50], [5_800, 29], [11_400, 57], [11_600, 58], [19_999, 99], [19_750, 98], [1_875, 9]]) {
    expect(scoreSoloVideo(ctx, assessment(ctx, ms, { capped: true })).points).toBe(points);
  }
});
test.each([["trick-combo", 1700], ["red-light-green-light", 5400]] as const)("%s rewards faster verified finishes on its fixed scale", (game, fastest) => {
  const ctx = context(game);
  expect(scoreSoloVideo(ctx, assessment(ctx, fastest)).points).toBe(100);
  expect(scoreSoloVideo(ctx, assessment(ctx, (fastest + 20_000) / 2)).points).toBe(50);
  expect(scoreSoloVideo(ctx, assessment(ctx, 20_000)).points).toBe(0);
  let previous = 101;
  for (let ms = fastest; ms <= 20_000; ms += 100) {
    const score = scoreSoloVideo(ctx, assessment(ctx, ms));
    expect(score.points).toBeLessThanOrEqual(previous); expect(score.points).toBeGreaterThanOrEqual(0);
    expect(score.version).toBe(SOLO_SCORE_VERSION); previous = score.points!;
  }
  expect(scoreSoloVideo(ctx, assessment(ctx, fastest - 1)).points).toBeNull();
});
test.each(Object.keys(metrics) as (keyof typeof metrics)[])("%s separates clear misses from unclear/unverified outcomes", game => {
  const ctx = context(game);
  expect(scoreSoloVideo(ctx, assessment(ctx, null, { status: "not_performed" })).points).toBe(0);
  expect(scoreSoloVideo(ctx, assessment(ctx, null, { status: "unclear" })).points).toBeNull();
  expect(scoreSoloVideo(ctx, { ...assessment(ctx, 10_000), status: "unverified" } as unknown as SoloVideoAssessment).points).toBeNull();
});
test.each([NaN, Infinity, -1, 0, 20_001, 1000.5, null])("invalid verified milliseconds %p never create points", ms => {
  const ctx = context(); expect(scoreSoloVideo(ctx, assessment(ctx, ms)).points).toBeNull();
});
test("metric and completion gates must match the game", () => {
  const combo = context("trick-combo"), red = context("red-light-green-light");
  expect(scoreSoloVideo(combo, assessment(combo, 5000, { completedTricks: 2 })).points).toBeNull();
  expect(scoreSoloVideo(red, assessment(red, 8000, { completedRedStops: 0 })).points).toBeNull();
  expect(scoreSoloVideo(context(), assessment(red, 8000)).points).toBeNull();
});
test("timing uncertainty is not subtracted twice or used to raise a speed score", () => {
  const ctx = context("trick-combo"), base = assessment(ctx, 10_000);
  expect(scoreSoloVideo(ctx, base)).toEqual(scoreSoloVideo(ctx, { ...base, timingUncertaintyMs: 500 }));
});
test("real evaluator output for a full sitting interval maps to 100 without altering the receipt contract", () => {
  const ctx = context();
  const evidence = parseDogVideoEvidence({ schemaVersion: "paws-solo-video-evidence-v1", durationMs: 20_000,
    boundaryUncertaintyMs: 125, targetDogUnambiguous: true, targetReferenceMatched: "not_required",
    segments: [{ startMs: 0, endMs: 20_000, dogVisible: true, dogCount: 1, posture: "sit", bodyMotion: "stationary",
      cameraMotion: "moving", targetRelation: "not_applicable", targetContinuouslyIdentified: false, progressTowardTarget: "no",
      evidence: "Synthetic continuous sitting interval.", visibilityLimitations: [] }] }, ctx);
  const result = evaluateSoloVideo(ctx, evidence), original = JSON.stringify(result);
  expect(scoreSoloVideo(ctx, result)).toMatchObject({ points: 100, maximum: 100 });
  expect(JSON.stringify(result)).toBe(original);
});
