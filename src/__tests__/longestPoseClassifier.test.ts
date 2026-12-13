import { classifyLongestPose, getLongestPoseDiagnostics, getLongestTorsoAnchor, type LongestPose } from "../features/game/flow/longestPoseClassifier";
import type { HoldPoseFrame } from "../../modules/paws-pose";

const make = (pose: Exclude<LongestPose, "unknown"> = "sit"): HoldPoseFrame => {
  const coords = pose === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : pose === "down"
      ? { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] }
      : { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const keypoints: HoldPoseFrame["keypoints"] = {};
  Object.entries(coords).forEach(([name, [x, y]]) => {
    const names = ["neck", "tailBottom"].includes(name) ? [name] : [`left${name}`, `right${name}`];
    names.forEach(n => { keypoints[n] = { x, y, confidence: 0.95 }; });
  });
  return { state: "pose", animalCount: 1, timestampMs: 0, frameWidth: 1000, frameHeight: 1000, keypoints };
};

// SYNTHETIC LEGACY GEOMETRY CONTRACTS: hand-authored side-view anatomy exercises
// implementation only. It does not validate handheld frontal capture at 0–60
// degrees pitch or supply model-accuracy evidence.
test.each(["sit", "down", "other"] as const)("supports clear %s geometry and the same diagnostic label", pose => {
  expect(classifyLongestPose(make(pose))).toBe(pose);
  expect(getLongestPoseDiagnostics(make(pose)).label).toBe(pose);
});

test.each(["sit", "down", "other"] as const)("preserves %s under translation, uniform scaling, reflection and aspect correction", pose => {
  for (const mirror of [false, true]) {
    const value = make(pose);
    value.frameWidth = 1600; value.frameHeight = 900;
    Object.values(value.keypoints).forEach(p => {
      p.x = ((mirror ? 1 - p.x : p.x) * 0.7 + 0.1) * 900 / 1600;
      p.y = p.y * 0.7 + 0.1;
    });
    expect(classifyLongestPose(value)).toBe(pose);
  }
});

test("does not require a well-detected far-side limb when one complete side is reliable", () => {
  const value = make();
  Object.entries(value.keypoints).forEach(([name, p]) => { if (name.startsWith("right")) p.confidence = 0; });
  expect(getLongestPoseDiagnostics(value)).toMatchObject({ label: "sit", selectedSide: "left" });
});

test("moderate torso confidence needs reliable connected limbs, not a lowered universal gate", () => {
  const value = make("down");
  value.keypoints.neck.confidence = 0.38;
  value.keypoints.tailBottom.confidence = 0.43;
  expect(classifyLongestPose(value)).toBe("down");
  value.keypoints.leftFrontPaw.confidence = 0.5;
  value.keypoints.rightFrontPaw.confidence = 0.5;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("folded hind legs and close feet can still support a sit", () => {
  const value = make();
  value.keypoints.tailBottom = { x: 0.5, y: 0.65, confidence: 0.9 };
  for (const side of ["left", "right"]) {
    value.keypoints[`${side}BackElbow`] = { x: 0.5, y: 0.65, confidence: 0.9 };
    value.keypoints[`${side}BackKnee`] = { x: 0.54, y: 0.7, confidence: 0.9 };
    value.keypoints[`${side}BackPaw`] = { x: 0.45, y: 0.8, confidence: 0.9 };
  }
  expect(classifyLongestPose(value)).toBe("sit");
});

test("oblique down forelimbs can project vertically without being standing", () => {
  const value = make("down");
  value.keypoints.neck = { x: 0.45, y: 0.3, confidence: 0.8 };
  value.keypoints.tailBottom = { x: 0.75, y: 0.2, confidence: 0.8 };
  for (const side of ["left", "right"]) {
    const points = { FrontElbow: [0.55, 0.6], FrontKnee: [0.48, 0.76], FrontPaw: [0.4, 0.9],
      BackElbow: [0.74, 0.35], BackKnee: [0.77, 0.45], BackPaw: [0.8, 0.55] };
    Object.entries(points).forEach(([name, [x, y]]) => { value.keypoints[`${side}${name}`] = { x, y, confidence: 0.9 }; });
  }
  expect(classifyLongestPose(value)).toBe("down");
});

test.each(["native unknown", "multiple", "zero animals", "dimensions", "missing neck", "weak torso", "foreshortened torso", "invalid coordinates", "invalid confidence", "collapsed joints"])("rejects %s evidence", fault => {
  const value = make();
  if (fault === "native unknown") value.state = "unknown";
  if (fault === "multiple") value.animalCount = 2;
  if (fault === "zero animals") value.animalCount = 0;
  if (fault === "dimensions") value.frameHeight = NaN;
  if (fault === "missing neck") delete value.keypoints.neck;
  if (fault === "weak torso") {
    value.keypoints.tailBottom.confidence = 0.2;
    value.keypoints.leftBackElbow.confidence = 0.2;
    value.keypoints.rightBackElbow.confidence = 0.2;
  }
  if (fault === "foreshortened torso") value.keypoints.tailBottom = { ...value.keypoints.neck };
  for (const side of ["left", "right"]) {
    if (fault === "invalid coordinates") value.keypoints[`${side}FrontPaw`].x = Infinity;
    if (fault === "invalid confidence") value.keypoints[`${side}FrontPaw`].confidence = 1.1;
    if (fault === "collapsed joints") value.keypoints[`${side}FrontKnee`] = { ...value.keypoints[`${side}FrontPaw`] };
  }
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("tail tip and viewport location do not provide a posture label", () => {
  const value = make();
  for (const y of [0.05, 0.95]) {
    value.keypoints.tailTop = { x: 0.9, y, confidence: 1 };
    expect(classifyLongestPose(value)).toBe("sit");
  }
  delete value.keypoints.tailBottom;
  delete value.keypoints.leftBackElbow;
  delete value.keypoints.rightBackElbow;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("a complete straight rear support does not become a sit from an upright forelimb alone", () => {
  const value = make("other");
  expect(classifyLongestPose(value)).toBe("other");
  value.keypoints.neck.confidence = 0.4;
  expect(classifyLongestPose(value)).toBe("other");
});

test("uses the independently visible forelimb and folded hindlimb without inventing obscured joints", () => {
  const value = make("sit");
  for (const suffix of ["Elbow", "Knee", "Paw"]) {
    value.keypoints[`rightFront${suffix}`].confidence = 0;
    value.keypoints[`leftBack${suffix}`].confidence = 0;
  }
  const diagnostic = getLongestPoseDiagnostics(value);
  expect(diagnostic.label).toBe("sit");
  expect(diagnostic.sides?.find(side => side.side === "left")).toMatchObject({
    label: "sit", rearSide: "right", evidenceMode: "visible_chains",
  });
});

test("an actual visible hip can replace an obscured tail root with explicit normalized provenance", () => {
  const value = make();
  value.keypoints.tailBottom.confidence = 0;
  value.keypoints.leftBackElbow.confidence = 0.8;
  value.keypoints.rightBackElbow.confidence = 0.6;
  expect(classifyLongestPose(value)).toBe("sit");
  expect(getLongestTorsoAnchor(value)).toEqual({
    neck: { x: 0.4, y: 0.25 }, root: { x: 0.61, y: 0.65 }, rootName: "leftBackElbow",
  });
  value.keypoints.leftBackElbow.confidence = 0.49;
  value.keypoints.rightBackElbow.confidence = 0.49;
  expect(getLongestTorsoAnchor(value)).toBeNull();
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("a weak tucked paw needs strong proximal joints and a compact folded chain", () => {
  const value = make();
  for (const side of ["left", "right"]) value.keypoints[`${side}BackPaw`].confidence = 0.33;
  expect(classifyLongestPose(value)).toBe("sit");
  for (const side of ["left", "right"]) value.keypoints[`${side}BackKnee`].confidence = 0.65;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test.each([false, true])("head-down supporting legs do not become Down (reflected=%s)", mirror => {
  const value = make("down");
  const coordinates = { neck: [0.65, 0.55], tailBottom: [0.35, 0.35],
    FrontElbow: [0.56, 0.59], FrontKnee: [0.6, 0.68], FrontPaw: [0.64, 0.77],
    BackElbow: [0.32, 0.5], BackKnee: [0.32, 0.62], BackPaw: [0.32, 0.75] };
  for (const [name, [x, y]] of Object.entries(coordinates)) {
    for (const key of ["neck", "tailBottom"].includes(name) ? [name] : [`left${name}`, `right${name}`]) {
      value.keypoints[key] = { x: mirror ? 1 - x : x, y, confidence: 0.9 };
    }
  }
  const diagnostic = getLongestPoseDiagnostics(value);
  expect(diagnostic.label).toBe("unknown");
  expect(diagnostic.sides?.[0].metrics?.frontOutward).toBeLessThan(-0.5);
  expect(diagnostic.sides?.[0].metrics?.supportNeckAboveRump).toBeLessThan(-0.15);
});

const rearOccludedDown = () => {
  const value = make("down");
  value.keypoints.neck = { x: 0.4, y: 0.5, confidence: 0.8 };
  value.keypoints.tailBottom = { x: 0.7, y: 0.56, confidence: 0.8 };
  for (const side of ["left", "right"]) {
    for (const [suffix, [x, y]] of Object.entries({ Elbow: [0.4, 0.7], Knee: [0.3, 0.71], Paw: [0.2, 0.72] })) {
      value.keypoints[`${side}Front${suffix}`] = { x, y, confidence: 0.8 };
      value.keypoints[`${side}Back${suffix}`].confidence = 0;
    }
  }
  return value;
};

test("a strong flat forelimb and observed strong rear torso can verify Down with rear paws occluded", () => {
  const value = rearOccludedDown();
  const diagnostic = getLongestPoseDiagnostics(value);
  expect(diagnostic.label).toBe("down");
  expect(diagnostic.sides?.[0].evidenceMode).toBe("forelimb_and_torso");
  // The strict path must not pretend that a rear paw or rear-leg angle was measured.
  expect(diagnostic.sides?.[0].metrics).toBeUndefined();
  value.keypoints.tailBottom.confidence = 0.4;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("a raised rump and lowered neck with hidden rear legs is ambiguous, not a confirmed Down", () => {
  const value = rearOccludedDown();
  value.keypoints.tailBottom.y = 0.3;
  expect(classifyLongestPose(value)).toBe("unknown");
});

test("opposite-side vertical projections alone do not authorize the explicit Stand label", () => {
  const value = make("other");
  for (const suffix of ["Elbow", "Knee", "Paw"]) {
    value.keypoints[`rightFront${suffix}`].confidence = 0;
    value.keypoints[`leftBack${suffix}`].confidence = 0;
  }
  expect(classifyLongestPose(value)).toBe("unknown");
});
