import type { DogPoseFrame } from "./types";
import { getDogTorsoAnchor } from "./posture";
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const MOTION_PAWS = ["leftFrontPaw", "rightFrontPaw", "leftBackPaw", "rightBackPaw"] as const;
type AnchorPoint = { x: number; y: number };
type HoldAnchors = { paws: Partial<Record<typeof MOTION_PAWS[number], AnchorPoint>>; center: AnchorPoint; bodyLength: number; rootName: string };
const displacement = (a: AnchorPoint, b: AnchorPoint) => Math.hypot(a.x - b.x, a.y - b.y);
function holdAnchors(frame: DogPoseFrame): HoldAnchors | null {
  if (frame.state !== "pose" || frame.animalCount !== 1 || !finite(frame.frameWidth) || !finite(frame.frameHeight) ||
      frame.frameWidth <= 0 || frame.frameHeight <= 0 || !frame.keypoints) return null;
  const scale = Math.max(frame.frameWidth, frame.frameHeight);
  const read = (name: string, confidence: number): AnchorPoint | null => {
    const p = frame.keypoints[name];
    return p && finite(p.x) && finite(p.y) && finite(p.confidence) && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 &&
      p.confidence >= confidence && p.confidence <= 1 ? { x: p.x * frame.frameWidth / scale, y: p.y * frame.frameHeight / scale } : null;
  };
  const torso = getDogTorsoAnchor(frame);
  if (!torso) return null;
  const neck = { x: torso.neck.x * frame.frameWidth / scale, y: torso.neck.y * frame.frameHeight / scale };
  const rump = { x: torso.root.x * frame.frameWidth / scale, y: torso.root.y * frame.frameHeight / scale };
  if (displacement(neck, rump) < .04) return null;
  const paws: HoldAnchors["paws"] = {};
  for (const name of MOTION_PAWS) { const point = read(name, .55); if (point) paws[name] = point; }
  if (Object.keys(paws).length < 2) return null;
  return { paws, bodyLength: displacement(neck, rump), rootName: torso.rootName, center: { x: (neck.x + rump.x) / 2, y: (neck.y + rump.y) / 2 } };
}

/** A fixed-camera guard against gait-shaped frames masquerading as a held pose.
 * Compare with a fixed anchor, not adjacent frames (which would accept slow drift).
 * This is conservative motion evidence, not a camera-motion or gait AI model. */
export function createDogStationaryTracker() {
  let anchor: HoldAnchors | null = null;
  return {
    reset() { anchor = null; },
    accept(frame: DogPoseFrame): "still" | "moving" | "unknown" {
      const observed = holdAnchors(frame);
      if (!observed) return "unknown";
      if (!anchor) { anchor = observed; return "still"; }
      const comparable = MOTION_PAWS.filter(name => anchor!.paws[name] && observed.paws[name]);
      if (comparable.length < 2) return "unknown";
      const ordinary = Math.max(.015, anchor.bodyLength * .15);
      const large = Math.max(.025, anchor.bodyLength * .35);
      const movements = comparable.map(name => displacement(anchor!.paws[name]!, observed.paws[name]!));
      return movements.filter(value => value > ordinary).length >= 2 || movements.some(value => value > large) ||
        // A visible hip may replace an occluded tail root for pose geometry;
        // these are different anatomical points, so never compare their centers.
        (anchor.rootName === observed.rootName && displacement(anchor.center, observed.center) > Math.max(.025, anchor.bodyLength * .20)) ? "moving" : "still";
    },
  };
}

