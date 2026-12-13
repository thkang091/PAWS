import { evaluateSoloVideo, parseSoloVideoContext, parseDogVideoEvidence,
  SOLO_VIDEO_PROMPT_VERSION, SOLO_VIDEO_RULES_VERSION } from "../../../supabase/functions/_shared/solo-video";
import type { SoloRecording } from "../../features/game/flow/soloRecording";

// Simulated transport evidence for contract/storage tests; not model accuracy evidence.
export const videoOwner = { userId: "video-user", dogId: "video-dog" };
export function videoRecording(id = "solo-test-one"): SoloRecording {
  return { id, uri: `file:///app/cache/Camera/${id}.mov`, gameId: "longest-sit", target: "mat", durationSeconds: 20,
    hold: { ...videoOwner, recordedAt: "2026-11-14T08:00:00.000Z", captureSource: "expo-camera-paws-v1",
      stance: "sit", cueVideoMs: 3000, cueUncertaintyMs: 350, elapsedSeconds: 20, capped: true } };
}
export function videoContext(recording = videoRecording()) {
  return parseSoloVideoContext({ version: 1, recordingId: recording.id, dogId: videoOwner.dogId,
    recordedAt: recording.hold!.recordedAt, configuration: { gameId: "longest-sit", stance: recording.hold!.stance },
    cueVideoMs: 3000, cueUncertaintyMs: 350, videoDurationMs: 23500 });
}
export function videoResponse(context = videoContext(), uncertain = false) {
  const evidence = parseDogVideoEvidence({ schemaVersion: "paws-solo-video-evidence-v1", durationMs: context.videoDurationMs,
    boundaryUncertaintyMs: 125, targetDogUnambiguous: !uncertain, targetReferenceMatched: "not_required",
    segments: [{ startMs: 0, endMs: context.videoDurationMs, dogVisible: true, dogCount: 1,
      posture: "sit", bodyMotion: "stationary", cameraMotion: "moving", targetRelation: "not_applicable",
      targetContinuouslyIdentified: false, progressTowardTarget: "no", evidence: "Fixture: seated dog stays on the same ground.",
      visibilityLimitations: [] }] }, context);
  return { version: 1, provider: "gemini", model: "gemini-4-hydrogen", promptVersion: SOLO_VIDEO_PROMPT_VERSION,
    rulesVersion: SOLO_VIDEO_RULES_VERSION, requestId: "server-request-one", userId: videoOwner.userId,
    dogId: context.dogId, recordingId: context.recordingId, context, videoSha256: "a".repeat(64),
    assessedAt: "2026-11-14T08:01:00.000Z", latencyMs: 36000, evidence, assessment: evaluateSoloVideo(context, evidence) };
}
