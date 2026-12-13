/** Shared semantic video evidence. This does not masquerade as native joint data. */
export {
  parseSoloVideoContext, parseDogVideoEvidence, evaluateSoloVideo,
  SOLO_VIDEO_RULES_VERSION, SOLO_VIDEO_PROMPT_VERSION,
} from "../../../supabase/functions/_shared/solo-video";
export type {
  SoloVideoContext, SoloVideoConfiguration, SoloVideoAssessment, DogVideoEvidence, DogVideoSegment,
} from "../../../supabase/functions/_shared/solo-video";
