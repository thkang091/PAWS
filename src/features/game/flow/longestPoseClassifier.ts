/** Compatibility surface for existing diagnostics and historical validation tools.
 * New consumers use dog-perception's explicit sit/down/stand labels. */
import { getDogPostureDiagnostics, type DogPostureDiagnostic, type DogPostureSideDiagnostic } from "../../dog-perception/posture";
import type { DogPoseFrame } from "../../dog-perception/types";
export { DOG_POSTURE_POLICY as LONGEST_POSE_POLICY, getDogTorsoAnchor as getLongestTorsoAnchor } from "../../dog-perception/posture";
export type { DogHoldPosture as LongestHoldStance, DogTorsoAnchor as LongestTorsoAnchor } from "../../dog-perception/posture";
export type LongestPose = "sit" | "down" | "other" | "unknown";
export type LongestPoseSideDiagnostic = Omit<DogPostureSideDiagnostic, "label"> & { label: LongestPose };
export type LongestPoseDiagnostic = Omit<DogPostureDiagnostic, "label" | "sides"> & {
  label: LongestPose; sides?: readonly LongestPoseSideDiagnostic[];
};
const legacyLabel = (label: DogPostureDiagnostic["label"]): LongestPose => label === "stand" ? "other" : label;
const legacyReason = (reason: string) => reason === "geometry_stand" ? "geometry_other" : reason;
export function getLongestPoseDiagnostics(frame: DogPoseFrame): LongestPoseDiagnostic {
  const { sides, ...observed } = getDogPostureDiagnostics(frame);
  return { ...observed, label: legacyLabel(observed.label), reasonCode: legacyReason(observed.reasonCode),
    ...(sides ? { sides: sides.map(side => ({ ...side, label: legacyLabel(side.label), reasonCode: legacyReason(side.reasonCode) })) } : {}) };
}
export function classifyLongestPose(frame: DogPoseFrame): LongestPose {
  return getLongestPoseDiagnostics(frame).label;
}
