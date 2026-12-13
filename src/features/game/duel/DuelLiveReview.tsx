import { useMemo, useState } from "react";
import { Image, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DuelLiveView } from "./DuelLiveView";
import { DuelLiveDevControls } from "./DuelLiveDevControls";
import { PlayroomSheet } from "../flow/PlayroomSheet";
import { GameButton, ui } from "../flow/GameFlowUI";
import { createDuelLiveReview, REVIEW_FRIEND, REVIEW_HOST, type DuelLiveReviewScene } from "./duelLiveReviewFixtures";
import type { DuelLiveCommand, DuelLiveGame } from "../../../../supabase/functions/_shared/duel-live-contract";

const sample = require("../../../../assets/training/golden-recording.png");
export function DuelLiveReview() {
  const params = useLocalSearchParams<{ game?: string; scene?: string; viewer?: string; safe?: string }>();
  const game: DuelLiveGame = ["one-more", "just-right", "pawrange"].includes(params.game ?? "") ? params.game as DuelLiveGame : "one-more";
  const scene: DuelLiveReviewScene = ["prepare", "countdown", "playing", "handoff", "second", "next", "complete"].includes(params.scene ?? "") ? params.scene as DuelLiveReviewScene : "prepare";
  return __DEV__ ? <Review key={`${game}:${scene}:${params.viewer}:${params.safe}`} game={game} scene={scene} friend={params.viewer === "friend"} safe={params.safe === "1"} /> : null;
}

function Review({ game, scene, friend, safe }: { game: DuelLiveGame; scene: DuelLiveReviewScene; friend: boolean; safe: boolean }) {
  const session = useMemo(() => createDuelLiveReview(game, scene), [game, scene]);
  const [version, refresh] = useState(0);
  const [viewer, setViewer] = useState(friend ? REVIEW_FRIEND : REVIEW_HOST);
  const [sheet, setSheet] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const insets = useSafeAreaInsets(), { width, height } = useWindowDimensions();
  const snapshot = useMemo(() => session.snapshot(viewer), [session, viewer, version]);
  const act = (run: () => unknown) => {
    try { run(); setError(null); refresh(v => v + 1); }
    catch (e) { setError(e instanceof Error ? e.message : "Simulation could not advance"); }
  };
  const command = async (value: DuelLiveCommand) => { act(() => session.command(viewer, value)); };
  const verify = () => act(() => session.command(viewer, { action: "verify", requestId: `review-verify-${session.state.revision}-${Date.now()}` }));
  return <View style={{ flex: 1 }} testID={`duel-live-review-${game}-${scene}${safe ? "-safe" : ""}`}>
    <DuelLiveView snapshot={snapshot} userId={viewer} now={session.now} compact={height < 740 || width < 360}
      blocked={false} cameraReady streamReady error={error} terminal={false} insetTop={safe ? 47 : insets.top} insetBottom={safe ? 34 : insets.bottom}
      camera={<View style={StyleSheet.absoluteFill} pointerEvents="none">
        {game !== "pawrange" && snapshot.phase !== "complete" ? <Image source={sample} resizeMode="cover" style={[StyleSheet.absoluteFill, { width: "100%", height: "100%" }]} /> : null}
      </View>}
      onCommand={value => void command(value)} onVerify={verify} onLeave={() => router.back()}
      onRetryConnection={() => setError(null)} onSwitchCamera={() => setSheet(true)} onDev={() => setSheet(true)} />
    <PlayroomSheet visible={sheet} title="Local simulation" rise onClose={() => setSheet(false)}>
      <Text style={ui.caption}>Same game reducer and screen. No camera recording, AI request or database write.</Text>
      <DuelLiveDevControls snapshot={snapshot} userId={viewer} busy={false} command={command} />
      <GameButton label="Prepare the other player" secondary disabled={game === "pawrange" || snapshot.phase === "complete"}
        onPress={() => act(() => session.prepareActor(viewer === REVIEW_HOST ? REVIEW_FRIEND : REVIEW_HOST))} />
      <GameButton label="Advance the starting cue" secondary disabled={snapshot.phase !== "countdown"} onPress={() => act(session.advanceCue)} />
      <GameButton label="Simulate the active turn" secondary disabled={snapshot.phase === "complete"} onPress={() => act(session.completeTurn)} />
      <GameButton label="View as the other player" secondary onPress={() => { setViewer(id => id === REVIEW_HOST ? REVIEW_FRIEND : REVIEW_HOST); setSheet(false); }} />
      <GameButton label="Return to screen" onPress={() => setSheet(false)} />
    </PlayroomSheet>
  </View>;
}

