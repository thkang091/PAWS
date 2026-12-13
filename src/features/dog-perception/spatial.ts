import type { DogPoseFrame } from "./types";

export type DogPoint = { x: number; y: number };
export const DOG_PAWS = ["leftFrontPaw", "rightFrontPaw", "leftBackPaw", "rightBackPaw"] as const;
export const DOG_SPATIAL_POLICY = Object.freeze({ pawConfidence: 0.55, torsoConfidence: 0.30, minimumTorsoSpan: 0.04 });
export type DogSpatialObservation = {
  frame: DogPoseFrame;
  /** Normalized image coordinates, for membership in a user-selected region. */
  paws: DogPoint[];
  /** Aspect-corrected coordinates, for distances and displacement. */
  anchors: DogPoint[];
  torso: DogPoint;
  feet: DogPoint;
  center: DogPoint;
  bodyLength: number;
};
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const dogPointDistance = (a: DogPoint, b: DogPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (points: readonly DogPoint[]): DogPoint => ({
  x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
  y: points.reduce((sum, p) => sum + p.y, 0) / points.length,
});

/** Position evidence does not require a posture label. No missing paw is inferred. */
export function getDogSpatialObservation(frame: DogPoseFrame): DogSpatialObservation | null {
  if (!frame || frame.state !== "pose" || frame.animalCount !== 1 || !finite(frame.frameWidth) ||
      !finite(frame.frameHeight) || frame.frameWidth <= 0 || frame.frameHeight <= 0 || !frame.keypoints) return null;
  const read = (name: string, confidence: number): DogPoint | null => {
    const p = frame.keypoints[name];
    return p && finite(p.x) && finite(p.y) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 &&
      finite(p.confidence) && p.confidence >= confidence && p.confidence <= 1 ? { x: p.x, y: p.y } : null;
  };
  const paws = DOG_PAWS.map(name => read(name, DOG_SPATIAL_POLICY.pawConfidence));
  const neck = read("neck", DOG_SPATIAL_POLICY.torsoConfidence), rump = read("tailBottom", DOG_SPATIAL_POLICY.torsoConfidence);
  if (paws.some(p => !p) || !neck || !rump) return null;
  const scale = Math.max(frame.frameWidth, frame.frameHeight);
  const metric = (p: DogPoint) => ({ x: p.x * frame.frameWidth / scale, y: p.y * frame.frameHeight / scale });
  const observedPaws = paws as DogPoint[], anchors = [neck, rump, ...observedPaws].map(metric);
  const bodyLength = dogPointDistance(anchors[0], anchors[1]);
  if (bodyLength < DOG_SPATIAL_POLICY.minimumTorsoSpan) return null;
  return { frame, paws: observedPaws, anchors, torso: mean(anchors.slice(0, 2)), feet: mean(anchors.slice(2)),
    center: mean(anchors), bodyLength };
}

/** Reject apparent jumps; this cannot distinguish camera motion from dog motion. */
export function hasDogMotionDiscontinuity(a: DogSpatialObservation, b: DogSpatialObservation): boolean {
  return a.frame.frameWidth !== b.frame.frameWidth || a.frame.frameHeight !== b.frame.frameHeight ||
    dogPointDistance(a.center, b.center) > Math.max(0.10, a.bodyLength * 0.75) ||
    b.bodyLength / a.bodyLength > 1.6 || b.bodyLength / a.bodyLength < 0.625;
}

/** Compare with a fixed origin, so gradual movement does not disappear between samples. */
export function hasDogMoved(anchor: DogSpatialObservation, observation: DogSpatialObservation,
  policy: { imageFloor: number; torsoRatio: number }): boolean {
  const limit = Math.max(policy.imageFloor, anchor.bodyLength * policy.torsoRatio);
  return dogPointDistance(anchor.torso, observation.torso) > limit || dogPointDistance(anchor.feet, observation.feet) > limit ||
    observation.anchors.filter((p, i) => dogPointDistance(p, anchor.anchors[i]) > limit).length >= 3;
}
