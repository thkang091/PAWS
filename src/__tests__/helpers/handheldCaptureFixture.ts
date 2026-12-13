/** Fabricated metadata for validation-harness tests only. No video was filmed
 * or reviewed to produce this object. It must never be counted as measured
 * handheld/frontal accuracy or copied into a real-video acceptance manifest. */
export const HANDHELD_CAPTURE_TEST_PROTOCOL = "handheld-front-0-60-v1";

export function handheldCaptureFixture(endMs = 2000) {
  return {
    protocol: HANDHELD_CAPTURE_TEST_PROTOCOL,
    view: "frontal",
    pitchDegrees: { min: 20, max: 30, method: "measured" },
    yawDegrees: { min: -10, max: 10, method: "measured" },
    cameraHandling: "handheld_confirmed",
    cameraMotion: "natural_handheld",
    dogMotion: "stationary",
    review: {
      reviewer: "Synthetic contract-test fixture; no real video review",
      reviewedAt: "2026-11-12T00:00:00.000Z",
      independentOfModel: true,
      reviewedBeforeInference: true,
      evidence: ["Synthetic harness metadata only; not measured capture evidence"],
    },
    reviewedRangeMs: { start: 0, end: endMs },
  };
}
