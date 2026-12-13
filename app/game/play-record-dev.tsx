import { StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { GameButton, GameScreen, MissingGame, ui } from "@/features/game/flow/GameFlowUI";
import { SoloPlayRecordDetails } from "@/features/game/flow/SoloPlayHistoryScreen";
import { findPlayGame } from "@/features/game/flow/gameFlow";
import type { SoloPlayConfiguration, SoloPlayRecord } from "@/features/game/flow/soloPlayRecords";

/** Layout QA only. No recording, storage read/write, playback, or score provider. */
export default function SoloPlayRecordPreview() {
  const params = useLocalSearchParams<{ gameId?: string }>();
  if (!__DEV__) return <MissingGame />;
  const game = findPlayGame(typeof params.gameId === "string" ? params.gameId : "longest-sit");
  if (!game || game.id === "paws-says") return <MissingGame />;
  const configuration: SoloPlayConfiguration = game.id === "longest-sit" ? { gameId: game.id, stance: "down" }
    : game.id === "trick-combo" ? { gameId: game.id, tricks: ["sit", "down", "stand"] }
      : { gameId: game.id, targetPolygon: [{ x: 0.2, y: 0.4 }, { x: 0.75, y: 0.35 }, { x: 0.85, y: 0.8 }, { x: 0.15, y: 0.8 }], targetFrameSize: { width: 720, height: 1280 } };
  const record: SoloPlayRecord = { id: "development-layout-only", gameId: game.id, userId: "development", dogId: "development",
    recordedAt: "2026-11-13T18:00:00.000Z", savedAt: "2026-11-13T18:01:00.000Z", videoUri: "", videoDurationMs: 23500,
    roundDurationMs: 20000, verificationStatus: "unverified", scoreMs: null, localOnly: true, configuration,
    cueVideoMs: 3100, cueUncertaintyMs: 250 };
  return <GameScreen localSolo label={game.title} footer={<GameButton label="Play again · preview only" disabled onPress={() => {}} />}>
    <View style={styles.label}><Text style={ui.cardName}>Development fixture</Text><Text style={ui.small}>Layout only · no saved record or real video</Text></View>
    <SoloPlayRecordDetails record={record} developmentPreview />
  </GameScreen>;
}

const styles = StyleSheet.create({ label: { padding: 12, borderRadius: 12, backgroundColor: "#F4F2C0", gap: 4 } });
