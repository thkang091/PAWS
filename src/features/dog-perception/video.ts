/** Shared semantic video evidence. This does not masquerade as native joint data. */
export {
  parseSoloVideoContext, parseDogVideoEvidence, evaluateSoloVideo,
  SOLO_VIDEO_RULES_VERSION, SOLO_VIDEO_RED_LIGHT_RULES_VERSION, SOLO_VIDEO_PROMPT_VERSION, soloVideoRulesVersion,
} from "../../../supabase/functions/_shared/solo-video";
export type {
  SoloVideoContext, SoloVideoConfiguration, SoloVideoAssessment, DogVideoEvidence, DogVideoSegment, SoloVideoRulesVersion,
} from "../../../supabase/functions/_shared/solo-video";
