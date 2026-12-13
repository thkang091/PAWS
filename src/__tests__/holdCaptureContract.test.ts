/// <reference types="node" />
/** Fabricated metadata checks only. These tests establish no posture accuracy,
 * measured camera angles, or successful handheld/frontal gameplay. */
import { handheldCaptureFixture, HANDHELD_CAPTURE_TEST_PROTOCOL } from "./helpers/handheldCaptureFixture";
const { CAPTURE_PROTOCOL, validateCaptureCase, summarizeCaptureCoverage } = require("../../scripts/hold-validation/capture-contract.cjs");

const manifest = { captureProtocol: HANDHELD_CAPTURE_TEST_PROTOCOL };
const entry = (captureChanges: Record<string, unknown> = {}) => ({ id: "fabricated-capture", cueVideoMs: 0, endVideoMs: 2000,
  capture: { ...handheldCaptureFixture(), ...captureChanges } });
const range = (min: number, max: number, method = "measured") => ({ min, max, method });

test("the capture protocol requires explicit reviewed metadata, never inferred skeleton geometry", () => {
  expect(CAPTURE_PROTOCOL).toBe(HANDHELD_CAPTURE_TEST_PROTOCOL);
  expect(validateCaptureCase(entry(), {})).toEqual({ ok: false, reason: "missing_or_unsupported_capture_protocol" });
  expect(validateCaptureCase({ ...entry(), capture: undefined, keypoints: { neck: { x: 0.5, y: 0.2 } } }, manifest))
    .toEqual({ ok: false, reason: "missing_or_unsupported_capture_metadata" });
  expect(validateCaptureCase(entry({ protocol: "side-view-v1" }), manifest).ok).toBe(false);
});

test.each([
  [0, 0, "0-20"], [0, 20, "0-20"], [20, 20, "20-40"], [20, 40, "20-40"],
  [40, 40, "40-60"], [40, 60, "40-60"], [60, 60, "40-60"], [0, 60, "cross-band"],
])("inclusive pitch range %s–%s is grouped as %s", (min, max, pitchBand) => {
  expect(validateCaptureCase(entry({ pitchDegrees: range(min as number, max as number), yawDegrees: range(-45, 45) }), manifest))
    .toMatchObject({ ok: true, tier: "acceptance", pitchBand });
});

test.each([
  ["below horizontal", { pitchDegrees: range(-0.01, 20) }, "capture_pitch_outside_0_60_or_unreviewed"],
  ["overhead beyond 60", { pitchDegrees: range(40, 60.01) }, "capture_pitch_outside_0_60_or_unreviewed"],
  ["reversed pitch", { pitchDegrees: range(40, 20) }, "capture_pitch_outside_0_60_or_unreviewed"],
  ["nonfinite pitch", { pitchDegrees: range(0, Number.NaN) }, "capture_pitch_outside_0_60_or_unreviewed"],
  ["model-derived pitch", { pitchDegrees: range(20, 30, "model_estimate") }, "capture_pitch_outside_0_60_or_unreviewed"],
  ["left side", { yawDegrees: range(-45.01, 0) }, "capture_yaw_outside_front_or_unreviewed"],
  ["right side", { yawDegrees: range(0, 45.01) }, "capture_yaw_outside_front_or_unreviewed"],
  ["side view", { view: "side" }, "capture_not_frontal"],
  ["tripod camera", { cameraHandling: "tripod" }, "capture_not_handheld"],
  ["missing camera motion", { cameraMotion: undefined }, "missing_camera_motion_annotation"],
  ["missing dog motion", { dogMotion: undefined }, "missing_dog_motion_annotation"],
])("rejects %s before it can count as capture evidence", (_label, changes, reason) => {
  expect(validateCaptureCase(entry(changes as Record<string, unknown>), manifest)).toEqual({ ok: false, reason });
});

test.each([
  { cameraHandling: "handheld_observed" },
  { pitchDegrees: range(20, 30, "visual_estimate") },
  { yawDegrees: range(-10, 10, "visual_estimate") },
])("estimated capture metadata is exploratory: %j", changes => {
  expect(validateCaptureCase(entry(changes), manifest)).toMatchObject({ ok: true, tier: "exploratory" });
});

test("frontal-oblique handheld footage can qualify but cannot erase separate camera/dog motion annotations", () => {
  expect(validateCaptureCase(entry({ view: "front_oblique", cameraMotion: "deliberate_camera_motion", dogMotion: "stationary" }), manifest))
    .toMatchObject({ ok: true, tier: "acceptance", cameraMotion: "deliberate_camera_motion", dogMotion: "stationary" });
  expect(validateCaptureCase(entry({ cameraMotion: "none_visible", dogMotion: "moving" }), manifest))
    .toMatchObject({ ok: true, cameraMotion: "none_visible", dogMotion: "moving" });
});

test.each([
  { independentOfModel: false }, { reviewedBeforeInference: false }, { reviewer: " " },
  { reviewedAt: "not-a-date" }, { evidence: [] }, { evidence: [" "] },
])("rejects absent or model-dependent independent review: %j", changes => {
  const review = { ...handheldCaptureFixture().review, ...changes };
  expect(validateCaptureCase(entry({ review }), manifest)).toEqual({ ok: false, reason: "capture_review_missing_or_model_dependent" });
});

test.each([{ start: 1, end: 2000 }, { start: 0, end: 1999 }, { start: -1, end: 2000 }, { start: 2000, end: 0 }])(
  "partial/invalid review span cannot cover the scored round: %j", reviewedRangeMs => {
    expect(validateCaptureCase(entry({ reviewedRangeMs }), manifest)).toEqual({ ok: false, reason: "capture_review_does_not_cover_round" });
  });

test("review may cover extra footage but must include cue-to-end, including delayed cues", () => {
  const delayed = { ...entry({ reviewedRangeMs: { start: 500, end: 2500 } }), cueVideoMs: 500 };
  expect(validateCaptureCase(delayed, manifest).ok).toBe(true);
  expect(validateCaptureCase({ ...delayed, cueVideoMs: 499 }, manifest))
    .toEqual({ ok: false, reason: "capture_review_does_not_cover_round" });
});

test("retired corpus and retired cases cannot be revived by adding otherwise valid metadata", () => {
  expect(validateCaptureCase(entry(), { ...manifest, retired: true })).toEqual({ ok: false, reason: "retired_capture_corpus" });
  expect(validateCaptureCase({ ...entry(), retired: true }, manifest)).toEqual({ ok: false, reason: "retired_capture_corpus" });
});

test("coverage reports angle/motion strata and exclusions without declaring accuracy acceptance", () => {
  const cases = [
    { ...entry({ pitchDegrees: range(0, 20), cameraMotion: "deliberate_camera_motion", dogMotion: "stationary" }), id: "camera-only" },
    { ...entry({ pitchDegrees: range(20, 40), cameraMotion: "none_visible", dogMotion: "moving" }), id: "dog-moving" },
    { ...entry({ pitchDegrees: range(40, 60, "visual_estimate"), cameraHandling: "handheld_observed", dogMotion: "transitioning" }), id: "estimated" },
    { ...entry({ pitchDegrees: range(0, 60) }), id: "cross-band" },
    { ...entry({ view: "side" }), id: "excluded-side" },
  ];
  expect(summarizeCaptureCoverage(cases, manifest)).toMatchObject({ protocol: CAPTURE_PROTOCOL, acceptanceEstablished: false,
    tiers: {
      acceptance: { cases: 3, pitchBands: { "0-20": 1, "20-40": 1, "40-60": 0, "cross-band": 1 }, cameraOnlyMotionCases: 2, dogMotionCases: 1 },
      exploratory: { cases: 1, pitchBands: { "0-20": 0, "20-40": 0, "40-60": 1, "cross-band": 0 }, cameraOnlyMotionCases: 0, dogMotionCases: 1 },
    }, excluded: [{ id: "excluded-side", ok: false, reason: "capture_not_frontal" }] });
});
