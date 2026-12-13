import type { DogPoseFrame } from "../features/dog-perception/types";
import { classifyDogPosture, getDogPostureDiagnostics, getDogTorsoAnchor } from "../features/dog-perception/posture";

// SYNTHETIC LEGACY GEOMETRY CONTRACTS. These hand-authored image coordinates
// exercise the existing side-view heuristic, not handheld/frontal dog accuracy.
// Nonzero confidence means a fixture-supplied joint, not a measured observation;
// obscured fixture joints deliberately have zero confidence. A passing test does
// not validate the required handheld frontal capture at 0–60 degrees pitch.
function downWithVisibleHip(): DogPoseFrame {
  return {
    state: "pose", animalCount: 1, timestampMs: 0, frameWidth: 1000, frameHeight: 1000,
    keypoints: {
      neck: { x: 0.4, y: 0.5, confidence: 0.8 },
      tailBottom: { x: 0.7, y: 0.56, confidence: 0 },
      leftBackElbow: { x: 0.7, y: 0.56, confidence: 0.8 },
      leftBackKnee: { x: 0.7, y: 0.6, confidence: 0 },
      leftBackPaw: { x: 0.7, y: 0.7, confidence: 0 },
      leftFrontElbow: { x: 0.4, y: 0.7, confidence: 0.8 },
      leftFrontKnee: { x: 0.3, y: 0.71, confidence: 0.8 },
      leftFrontPaw: { x: 0.2, y: 0.72, confidence: 0.8 },
    },
  };
}

test("a directly observed strong hip and one strong flat forelimb provide Down evidence", () => {
  const frame = downWithVisibleHip();
  expect(getDogTorsoAnchor(frame)?.rootName).toBe("leftBackElbow");
  expect(getDogPostureDiagnostics(frame)).toMatchObject({ label: "down", selectedSide: "left", rootName: "leftBackElbow" });
  const side = getDogPostureDiagnostics(frame).sides?.find(side => side.side === "left");
  expect(side).toMatchObject({ label: "down", evidenceMode: "forelimb_and_torso", torsoEvidence: "strong_observed_hip" });
  expect(side?.metrics).toBeUndefined(); // No hidden hind-leg angles are reported.
  expect(frame.keypoints.leftBackPaw.confidence).toBe(0);
});

test.each([false, true])("visible-hip Down preserves reflection, scaling and aspect correction (mirror=%s)", mirror => {
  const frame = downWithVisibleHip();
  frame.frameWidth = 1600; frame.frameHeight = 900;
  for (const p of Object.values(frame.keypoints)) {
    p.x = ((mirror ? 1 - p.x : p.x) * 0.7 + 0.1) * 900 / 1600;
    p.y = p.y * 0.7 + 0.1;
  }
  expect(classifyDogPosture(frame)).toBe("down");
});

test.each(["weak hip", "missing hip", "weak forelimb", "missing forelimb", "multiple animals", "native unknown"])(
  "visible-hip path abstains with %s rather than inventing evidence", fault => {
    const frame = downWithVisibleHip();
    if (fault === "weak hip") frame.keypoints.leftBackElbow.confidence = 0.64;
    if (fault === "missing hip") delete frame.keypoints.leftBackElbow;
    if (fault === "weak forelimb") frame.keypoints.leftFrontPaw.confidence = 0.64;
    if (fault === "missing forelimb") delete frame.keypoints.leftFrontKnee;
    if (fault === "multiple animals") frame.animalCount = 2;
    if (fault === "native unknown") frame.state = "unknown";
    expect(classifyDogPosture(frame)).toBe("unknown");
  },
);

test("a raised rump over a lowered front body does not become Down from a strong hip", () => {
  const frame = downWithVisibleHip();
  frame.keypoints.leftBackElbow.y = 0.3;
  expect(classifyDogPosture(frame)).toBe("unknown");
});

test("an upright supporting forelimb with hidden rear legs does not establish Down or Stand", () => {
  const frame = downWithVisibleHip();
  frame.keypoints.leftFrontKnee = { x: 0.4, y: 0.8, confidence: 0.8 };
  frame.keypoints.leftFrontPaw = { x: 0.4, y: 0.9, confidence: 0.8 };
  expect(classifyDogPosture(frame)).toBe("unknown");
});

test("an inverted or steep camera projection is not silently normalized into a supported Down", () => {
  const frame = downWithVisibleHip();
  for (const p of Object.values(frame.keypoints)) p.y = 1 - p.y;
  expect(classifyDogPosture(frame)).toBe("unknown");
});

test("the visible-hip branch never creates a Sit from a folded but unobserved rear leg", () => {
  const frame = downWithVisibleHip();
  frame.keypoints.neck.y = 0.2;
  frame.keypoints.leftBackElbow.y = 0.65;
  frame.keypoints.leftFrontKnee = { x: 0.4, y: 0.75, confidence: 0.8 };
  frame.keypoints.leftFrontPaw = { x: 0.4, y: 0.9, confidence: 0.8 };
  expect(classifyDogPosture(frame)).toBe("unknown");
});
