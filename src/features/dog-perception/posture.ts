import type { DogPoseFrame } from "./types";

export type DogHoldPosture = "sit" | "down";
export type DogPosture = DogHoldPosture | "stand" | "unknown";

/** Heuristic policy, calibrated on a small real-video set; not a probability of correctness. */
export const DOG_POSTURE_POLICY = Object.freeze({
  version: "dog-posture-anatomy-v4",
  confidence: Object.freeze({ neck: 0.30, tailBottom: 0.30,
    frontElbow: 0.45, frontKnee: 0.50, frontPaw: 0.60,
    backElbow: 0.30, backKnee: 0.45, backPaw: 0.40,
    alternateTorsoHip: 0.50, foldedHip: 0.60, foldedKnee: 0.70, foldedPaw: 0.30,
    frontMean: 0.62, backMean: 0.55 }),
  minimumTorsoSpan: 0.055,
  minimumSegmentToTorso: 0.025,
  maximumLimbToTorso: 2.5,
  sit: Object.freeze({ torsoRise: 0.40, frontDrop: 0.20, frontDown: 0.65,
    elbowDrop: 0.10, neckToPawDrop: 0.65, rearReach: 0.60, frontAngle: 130,
    backAngle: 145 }),
  down: Object.freeze({ frontOutward: -0.50, shoulderAlignment: 0.75, rearReach: 1.25,
    minimumSupportNeckAboveRump: -0.15, minimumSupportSpan: 0.20,
    occludedRearFrontElbow: 0.60, occludedRearFrontKnee: 0.60, occludedRearFrontPaw: 0.65,
    occludedRearFrontMean: 0.68, occludedRearMaximumFrontDown: 0.60,
    occludedRearMinimumElbowDrop: 0.12, corroboratingHip: 0.40, strongHip: 0.65,
    strongTailRoot: 0.65, minimumOccludedRearTorsoRise: -0.05 }),
  stand: Object.freeze({ frontDown: 0.70, frontDrop: 0.20, rearReach: 0.65,
    rearDrop: 0.35, maximumTorsoRise: 0.45, shoulderAlignment: 0.80 }),
});

type Point = { x: number; y: number; confidence: number };
type Side = "left" | "right";
type SideMetrics = Readonly<{
  torsoRise: number; frontDrop: number; frontDown: number; elbowDrop: number;
  neckToPawDrop: number; rearReach: number; rearDrop: number; frontOutward: number;
  shoulderAlignment: number; frontAngle: number; backAngle: number;
  supportNeckAboveRump?: number;
}>;
export type DogPostureSideDiagnostic = Readonly<{
  side: Side; label: DogPosture; reasonCode: string; quality?: number; metrics?: SideMetrics;
  rearSide?: Side; evidenceMode?: "visible_chains" | "forelimb_and_torso";
  torsoEvidence?: "corroborated_root" | "strong_tail_root" | "strong_observed_hip" | "two_forelimbs_and_hip";
}>;
export type DogPostureDiagnostic = Readonly<{
  label: DogPosture; reasonCode: string; selectedSide?: Side;
  rootName?: DogTorsoAnchor["rootName"];
  sides?: readonly DogPostureSideDiagnostic[];
}>;

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const cosine = (a: Point, b: Point, c: Point, d: Point) =>
  ((b.x - a.x) * (d.x - c.x) + (b.y - a.y) * (d.y - c.y)) / distance(a, b) / distance(c, d);
const angle = (a: Point, vertex: Point, b: Point) =>
  Math.acos(Math.max(-1, Math.min(1, cosine(vertex, a, vertex, b)))) * 180 / Math.PI;

export type DogTorsoAnchor = Readonly<{
  neck: Readonly<{ x: number; y: number }>;
  root: Readonly<{ x: number; y: number }>;
  rootName: "tailBottom" | "leftBackElbow" | "rightBackElbow";
}>;

const validPoint = (value: Point | undefined, minimum: number): value is Point => !!value &&
  finite(value.x) && finite(value.y) && finite(value.confidence) &&
  value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1 &&
  value.confidence >= minimum && value.confidence <= 1;

/** Actual observed torso landmarks, in native normalized coordinates; never an inferred tail root. */
export function getDogTorsoAnchor(frame: DogPoseFrame): DogTorsoAnchor | null {
  if (!frame || frame.state !== "pose" || frame.animalCount !== 1 || !frame.keypoints ||
      !finite(frame.frameWidth) || !finite(frame.frameHeight) || frame.frameWidth <= 0 || frame.frameHeight <= 0) return null;
  const confidence = DOG_POSTURE_POLICY.confidence;
  const neck = frame.keypoints.neck;
  if (!validPoint(neck, confidence.neck)) return null;
  const rootName: DogTorsoAnchor["rootName"] | undefined = validPoint(frame.keypoints.tailBottom, confidence.tailBottom)
    ? "tailBottom"
    : (["leftBackElbow", "rightBackElbow"] as const)
      .filter(name => validPoint(frame.keypoints[name], confidence.alternateTorsoHip))
      .sort((a, b) => frame.keypoints[b].confidence - frame.keypoints[a].confidence)[0];
  if (!rootName) return null;
  const root = frame.keypoints[rootName];
  const scale = Math.max(frame.frameWidth, frame.frameHeight);
  if (Math.hypot((root.x - neck.x) * frame.frameWidth / scale, (root.y - neck.y) * frame.frameHeight / scale) <
      DOG_POSTURE_POLICY.minimumTorsoSpan) return null;
  return { neck: { x: neck.x, y: neck.y }, root: { x: root.x, y: root.y }, rootName };
}

/** The live guide and stored-video verifier use this same diagnostic/classification path. */
export function getDogPostureDiagnostics(frame: DogPoseFrame): DogPostureDiagnostic {
  const unknown = (reasonCode: string): DogPostureDiagnostic => ({ label: "unknown", reasonCode });
  if (!frame || frame.state !== "pose") return unknown("native_unknown");
  if (frame.animalCount !== 1) return unknown("not_single_animal");
  if (!finite(frame.frameWidth) || !finite(frame.frameHeight) || frame.frameWidth <= 0 || frame.frameHeight <= 0 ||
      !frame.keypoints || typeof frame.keypoints !== "object") return unknown("invalid_frame");
  const scale = Math.max(frame.frameWidth, frame.frameHeight);
  const point = (name: string, confidence: number): Point | null => {
    const value = frame.keypoints[name];
    if (!validPoint(value, confidence)) return null;
    return { x: value.x * frame.frameWidth / scale, y: value.y * frame.frameHeight / scale, confidence: value.confidence };
  };
  const policy = DOG_POSTURE_POLICY, confidence = policy.confidence;
  // A visible hip is an explicit alternative landmark when the tail root is hidden.
  // Its provenance is shared with the temporal motion guard; the tail tip is never used.
  const anchor = getDogTorsoAnchor(frame);
  if (!anchor) return unknown("unreliable_torso");
  const neck = point("neck", confidence.neck)!, rump = point(anchor.rootName, 0)!;
  const length = distance(neck, rump);
  if (length < policy.minimumTorsoSpan) return unknown("torso_too_small_or_foreshortened");

  const fronts = (["left", "right"] as const).map(side => {
    const elbow = point(`${side}FrontElbow`, confidence.frontElbow);
    const knee = point(`${side}FrontKnee`, confidence.frontKnee);
    const paw = point(`${side}FrontPaw`, confidence.frontPaw);
    if (!elbow || !knee || !paw) return null;
    const quality = (elbow.confidence + knee.confidence + paw.confidence) / 3;
    const lengths = [distance(neck, elbow), distance(elbow, knee), distance(knee, paw), distance(elbow, paw)];
    if (quality < confidence.frontMean || lengths.some(n => n / length < policy.minimumSegmentToTorso || n / length > policy.maximumLimbToTorso)) return null;
    return { side, elbow, knee, paw, quality };
  });
  const rears = (["left", "right"] as const).map(side => {
    const hip = point(`${side}BackElbow`, confidence.backElbow);
    const hock = point(`${side}BackKnee`, confidence.backKnee);
    const paw = point(`${side}BackPaw`, confidence.foldedPaw);
    if (!hip || !hock || !paw) return null;
    // A tucked paw may have weaker localization. Accept it only when both proximal
    // joints are strong and the *observed* chain is compact and folded.
    const compactFold = hip.confidence >= confidence.foldedHip && hock.confidence >= confidence.foldedKnee &&
      distance(hip, paw) / length <= 0.50 && angle(hip, hock, paw) <= policy.sit.backAngle;
    if (paw.confidence < confidence.backPaw && !compactFold) return null;
    const quality = (hip.confidence + hock.confidence + paw.confidence) / 3;
    if (quality < confidence.backMean || [distance(hip, hock), distance(hock, paw)].some(n =>
      n / length < policy.minimumSegmentToTorso || n / length > policy.maximumLimbToTorso)) return null;
    return { side, hip, hock, paw, quality };
  }).filter(value => value !== null);

  const assessSide = (side: Side): DogPostureSideDiagnostic => {
    const reject = (reasonCode: string): DogPostureSideDiagnostic => ({ side, label: "unknown", reasonCode });
    const chain = fronts.find(value => value?.side === side);
    if (!chain) return reject("unreliable_front_chain");
    const { elbow, knee, paw: front } = chain;
    const frontMetrics = {
      torsoRise: (rump.y - neck.y) / length,
      frontDrop: (front.y - elbow.y) / length,
      frontDown: (front.y - elbow.y) / distance(elbow, front),
      elbowDrop: (elbow.y - neck.y) / length,
      neckToPawDrop: (front.y - neck.y) / length,
      frontOutward: cosine(elbow, front, neck, rump),
      shoulderAlignment: cosine(neck, elbow, elbow, front),
      frontAngle: angle(elbow, knee, front),
    };
    const s = policy.sit, d = policy.down, t = policy.stand;
    const assessments: DogPostureSideDiagnostic[] = rears.map(rear => {
    const { hip, hock, paw: back } = rear;
    const supportSpan = distance(front, back);
    // Use the projected paw support line rather than global image height. This
    // distinguishes a low sniffing head over supporting legs from a lowered body.
    let upX = -(back.y - front.y) / supportSpan, upY = (back.x - front.x) / supportSpan;
    if (upY > 0) { upX *= -1; upY *= -1; }
    const supportNeckAboveRump = ((neck.x - rump.x) * upX + (neck.y - rump.y) * upY) / length;
    const metrics: SideMetrics = { ...frontMetrics, rearReach: distance(rump, back) / length,
      rearDrop: (back.y - rump.y) / length, backAngle: angle(hip, hock, back), supportNeckAboveRump };
    if (Object.values(metrics).some(value => !finite(value))) return reject("invalid_geometry");
    // Sitting combines an upright forelimb with a lowered rump and folded hindlimb.
    // Feet may be close together; they do not define a compulsory ground-line angle.
    const sit = metrics.torsoRise >= s.torsoRise && metrics.frontDrop >= s.frontDrop &&
      metrics.frontDown >= s.frontDown && metrics.elbowDrop >= s.elbowDrop &&
      metrics.neckToPawDrop >= s.neckToPawDrop && metrics.rearReach <= s.rearReach &&
      metrics.frontAngle >= s.frontAngle && metrics.backAngle <= s.backAngle;
    // A lying dog's forelimb extends away from the rump rather than supporting the
    // shoulder vertically. The change at the shoulder also rejects upright legs
    // seen against a foreshortened body. This admits side and oblique floor views.
    const down = metrics.frontOutward <= d.frontOutward && metrics.shoulderAlignment <= d.shoulderAlignment &&
      metrics.rearReach <= d.rearReach && supportSpan / length >= d.minimumSupportSpan && upY <= -0.40 &&
      metrics.supportNeckAboveRump! >= d.minimumSupportNeckAboveRump;
    // Opposite-side projections may make one extended forelimb look vertical.
    // Stand needs one complete ipsilateral supporting chain, as in v2.
    const stand = side === rear.side && metrics.frontDown >= t.frontDown && metrics.frontDrop >= t.frontDrop &&
      metrics.rearReach >= t.rearReach && metrics.rearDrop >= t.rearDrop && metrics.torsoRise <= t.maximumTorsoRise &&
      metrics.shoulderAlignment >= t.shoulderAlignment;
    const count = Number(sit) + Number(down) + Number(stand);
    const label: DogPosture = count !== 1 ? "unknown" : sit ? "sit" : down ? "down" : "stand";
    return { side, label, reasonCode: label === "unknown" ? "ambiguous_geometry" : `geometry_${label}`,
      quality: Math.min(chain.quality, rear.quality), metrics, rearSide: rear.side, evidenceMode: "visible_chains" };
    });
    const visible = assessments.filter(value => value.label !== "unknown");
    if (new Set(visible.map(value => value.label)).size > 1) return reject("contradictory_limb_chains");
    const best = visible.sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))[0];
    if (best) return best;
    // Rear legs are commonly hidden beneath a lying body. This separate, stricter
    // evidence path requires a flat, strongly observed forelimb AND a strong or
    // independently corroborated rear torso landmark. A raised rump is excluded.
    // It cannot produce Sit or Stand and never invents a hidden paw.
    const strongFront = (value: NonNullable<typeof chain>) => value.elbow.confidence >= d.occludedRearFrontElbow &&
      value.knee.confidence >= d.occludedRearFrontKnee && value.paw.confidence >= d.occludedRearFrontPaw &&
      value.quality >= d.occludedRearFrontMean;
    const hips = (["left", "right"] as const).map(name => point(`${name}BackElbow`, d.corroboratingHip)).filter(value => value !== null);
    const corroboratedRoot = anchor.rootName === "tailBottom" && hips.some(hip => distance(rump, hip) / length <= 0.50);
    const strongHipAndBothFronts = hips.some(hip => hip.confidence >= d.strongHip) &&
      fronts.every(value => value !== null && strongFront(value));
    const strongTailRoot = anchor.rootName === "tailBottom" && rump.confidence >= d.strongTailRoot;
    // A directly observed hip can be the rear torso anchor just as a tail root
    // can. Requiring the hidden far forelimb only for this anchor would discard
    // the same visible anatomy. This uses the existing stronger hip threshold;
    // it neither estimates a missing rear paw nor relaxes the limb/raised-rump gates.
    const strongObservedHip = anchor.rootName !== "tailBottom" && rump.confidence >= d.strongHip;
    if (rears.length === 0 && strongFront(chain) && (corroboratedRoot || strongHipAndBothFronts || strongTailRoot || strongObservedHip) &&
        frontMetrics.torsoRise >= d.minimumOccludedRearTorsoRise &&
        Math.abs(frontMetrics.frontDown) <= d.occludedRearMaximumFrontDown &&
        frontMetrics.elbowDrop >= d.occludedRearMinimumElbowDrop && frontMetrics.frontOutward <= d.frontOutward &&
        frontMetrics.shoulderAlignment <= d.shoulderAlignment) {
      return { side, label: "down", reasonCode: "geometry_down", quality: chain.quality,
        evidenceMode: "forelimb_and_torso", torsoEvidence: strongObservedHip ? "strong_observed_hip"
          : strongTailRoot ? "strong_tail_root" : corroboratedRoot ? "corroborated_root" : "two_forelimbs_and_hip" };
    }
    return assessments[0] ?? reject("unreliable_back_chain");
  };
  const sides = [assessSide("left"), assessSide("right")];
  const visible = sides.filter(side => side.label !== "unknown");
  if (visible.length === 2 && visible[0].label !== visible[1].label) {
    return { label: "unknown", reasonCode: "contradictory_sides", rootName: anchor.rootName, sides };
  }
  const selected = visible.sort((a, b) => (b.quality ?? 0) - (a.quality ?? 0))[0];
  return selected ? { label: selected.label, reasonCode: selected.reasonCode, selectedSide: selected.side, rootName: anchor.rootName, sides }
    : { label: "unknown", reasonCode: "no_reliable_side", rootName: anchor.rootName, sides };
}

export function classifyDogPosture(frame: DogPoseFrame): DogPosture {
  return getDogPostureDiagnostics(frame).label;
}
