import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  evaluateSoloVideo, parseDogVideoEvidence, parseSoloVideoContext,
  SOLO_VIDEO_PROMPT_VERSION, SOLO_VIDEO_RULES_VERSION,
  type DogVideoSegment, type SoloVideoConfiguration,
} from "@/features/dog-perception/video";
import type { SoloVideoVerification } from "@/features/dog-perception/videoReceipt";
import { GameScreen, MissingGame, ui } from "@/features/game/flow/GameFlowUI";
import { findPlayGame } from "@/features/game/flow/gameFlow";
import { SoloVideoResult } from "@/features/game/flow/SoloVideoResult";
import { TurnFinalResult, TurnScores } from "@/features/game/duel/DuelTurnPanels";
import { DUEL_TURN_GAMES, type DuelTurnGameId, type DuelTurnSnapshot } from "@/features/game/duel/duelTurn";

type Status = "verified" | "not_performed" | "unclear";
type Piece = readonly [number, Partial<DogVideoSegment>];
const polygon = [{ x: .1, y: .1 }, { x: .9, y: .1 }, { x: .9, y: .9 }, { x: .1, y: .9 }];
const frame = { width: 720, height: 1280 };
const configurations: Record<SoloVideoConfiguration["gameId"], SoloVideoConfiguration> = {
  "longest-sit": { gameId: "longest-sit", stance: "sit" },
  "trick-combo": { gameId: "trick-combo", tricks: ["sit", "down", "stand"] },
  "spot-sprint": { gameId: "spot-sprint", targetPolygon: polygon, targetFrameSize: frame },
  "red-light-green-light": { gameId: "red-light-green-light", targetPolygon: polygon, targetFrameSize: frame },
};

/** Local presentation fixture only. It never receives authenticated receipt/save authority. */
function soloFixture(configuration: SoloVideoConfiguration, status: Status): SoloVideoVerification {
  const hasTarget = configuration.gameId === "spot-sprint" || configuration.gameId === "red-light-green-light";
  const context = parseSoloVideoContext({
    version: 1, recordingId: "score-display-preview", dogId: "synthetic-dog", recordedAt: "2026-11-14T12:00:00.000Z",
    cueVideoMs: 0, cueUncertaintyMs: 0, videoDurationMs: 20_000, configuration,
    ...(hasTarget ? { targetReference: { timestampMs: 0, polygon, frameWidth: frame.width, frameHeight: frame.height } } : {}),
  });
  const successful: Record<SoloVideoConfiguration["gameId"], readonly Piece[]> = {
    "longest-sit": [[20_000, { posture: "sit" }]],
    "trick-combo": [[1_000, { posture: "sit" }], [2_000, { posture: "down" }], [20_000, { posture: "stand" }]],
    "spot-sprint": [[20_000, { targetRelation: "all_paws_inside" }]],
    "red-light-green-light": [[3_000, { bodyMotion: "moving" }], [6_000, {}],
      [8_000, { bodyMotion: "moving", targetRelation: "all_paws_inside", progressTowardTarget: "yes" }],
      [20_000, { targetRelation: "all_paws_inside", progressTowardTarget: "yes" }]],
  };
  const pieces: readonly Piece[] = status === "verified" || status === "unclear" ? successful[configuration.gameId]
    : [[20_000, configuration.gameId === "trick-combo" ? { posture: "sit" }
      : configuration.gameId === "red-light-green-light" ? { bodyMotion: "moving" } : {}]];
  let startMs = 0;
  const segments = pieces.map(([endMs, fields]) => {
    const segment: DogVideoSegment = {
      startMs, endMs, dogVisible: true, dogCount: 1, posture: "stand", bodyMotion: "stationary", cameraMotion: "moving",
      targetRelation: hasTarget ? "all_paws_outside" : "not_applicable", targetContinuouslyIdentified: hasTarget,
      progressTowardTarget: "no", evidence: "Synthetic observation for display testing; no video or AI request.", visibilityLimitations: [], ...fields,
    };
    startMs = endMs;
    return segment;
  });
  const evidence = parseDogVideoEvidence({
    schemaVersion: "paws-solo-video-evidence-v1", durationMs: 20_000, boundaryUncertaintyMs: 125,
    targetDogUnambiguous: status !== "unclear", targetReferenceMatched: hasTarget ? "yes" : "not_required", segments,
  }, context);
  return {
    version: 1, provider: "gemini", model: "gemini-4-hydrogen", promptVersion: SOLO_VIDEO_PROMPT_VERSION,
    rulesVersion: SOLO_VIDEO_RULES_VERSION, requestId: "synthetic-display-only", userId: "synthetic-user",
    dogId: context.dogId, recordingId: context.recordingId, context, videoSha256: "synthetic-display-only",
    assessedAt: context.recordedAt, latencyMs: 0, evidence, assessment: evaluateSoloVideo(context, evidence),
    ...(status === "unclear" ? {} : { silver: 50, gold: status === "verified" ? 5 : 0 }),
  };
}

function duelFixture(gameId: DuelTurnGameId): DuelTurnSnapshot {
  const roundCount = gameId === "one-more" ? 5 : 3;
  const maximum = gameId === "just-right" ? 300 : roundCount;
  return {
    roomId: "synthetic-room", matchId: "synthetic-match", turnId: "synthetic-turn", gameId, phase: "complete", revision: 1,
    serverTime: "2026-11-14T12:00:00.000Z", hostUserId: "synthetic-me", meUserId: "synthetic-me",
    activeUserId: "synthetic-me", nextUserId: null, roundNumber: roundCount, roundCount, turnNumber: roundCount * 2,
    turnCount: roundCount * 2, startsAt: null, endsAt: null,
    config: { sequence: ["sit", "down", "stand"], stance: "sit", targetSeconds: 5, objects: ["Ball", "Rope", "Teddy"] },
    players: [
      { userId: "synthetic-me", dogId: "dog-a", name: "Mochi", slot: 0, ready: true, score: maximum, completedTurns: roundCount },
      { userId: "synthetic-other", dogId: "dog-b", name: "Biscuit", slot: 1, ready: true,
        score: gameId === "just-right" ? 225 : roundCount - 1, completedTurns: roundCount },
    ], outcome: null, verificationMode: "development", competitive: false,
  };
}

/** Explicit opt-in, DEV-only UI QA. No API calls, storage access, recording, or submit control. */
export default function GameScorePreview() {
  const params = useLocalSearchParams<{ gameId?: string; status?: string }>();
  if (!__DEV__) return <MissingGame />;
  const gameId = typeof params.gameId === "string" ? params.gameId : "longest-sit";
  const status: Status = params.status === "not_performed" || params.status === "unclear" ? params.status : "verified";
  const duelId = DUEL_TURN_GAMES.find(id => id === gameId);
  const configuration = Object.prototype.hasOwnProperty.call(configurations, gameId)
    ? configurations[gameId as SoloVideoConfiguration["gameId"]] : undefined;
  if (!duelId && !configuration) return <MissingGame />;
  const snapshot = duelId ? duelFixture(duelId) : null;
  return <GameScreen label={findPlayGame(gameId)?.title ?? gameId} aboutContent={{
    title: "Score display preview", description: "Synthetic observations run through the production parser and game rules. This preview makes no AI request and cannot upload or save a result.",
  }}>
    <View style={styles.label} testID="score-display-preview">
      <Text style={ui.cardName}>Display preview</Text>
      <Text style={ui.small}>Synthetic observations · no upload/save</Text>
    </View>
    {snapshot ? <><TurnScores snapshot={snapshot} /><TurnFinalResult snapshot={snapshot} /></>
      : configuration ? <SoloVideoResult verification={soloFixture(configuration, status)} showStatus /> : null}
  </GameScreen>;
}

const styles = StyleSheet.create({ label: { padding: 12, borderRadius: 12, backgroundColor: "#F4F2C0", gap: 4 } });
