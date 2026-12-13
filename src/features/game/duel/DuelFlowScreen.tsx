import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, Platform, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useIsFocused, usePreventRemove } from "expo-router/react-navigation";
import { CameraRotateIcon, VideoCameraIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { useAuth } from "@/providers/AuthProvider";
import { accent, border, layout, pastel, radius, space, text, type } from "@/constants/design";
import { GameButton, GameHeading, GameScreen, TextAction, ui } from "../flow/GameFlowUI";
import { PlayroomSheet } from "../flow/PlayroomSheet";
import SoloCameraSurface, { soloRoundCameraAvailable, type SoloCameraHandle } from "../flow/SoloCameraSurface";
import { createDuelCapture } from "./duelCapture";
import { duelClock, duelCue, findDuelGame, isDuelGamePaused, type DuelFlowSnapshot } from "./duelFlow";
import { useDuelFlow } from "./useDuelFlow";
import { discardDuelRecording, discardDuelRecordings, discardDuelVideo, getDuelRecording, rememberDuelRecording, type DuelRecording } from "./duelRecording";
import { DuelPlayers, DuelSetupOptions, DuelUnscoredResult, DuelVideoReview } from "./DuelRoundPanels";

type Flow = ReturnType<typeof useDuelFlow>;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function DuelFlowScreen() {
  const params = useLocalSearchParams<{ roomId?: string }>();
  const roomId = typeof params.roomId === "string" && uuid.test(params.roomId) ? params.roomId : "";
  const flow = useDuelFlow(roomId);
  const focused = useIsFocused();
  const [leaving, setLeaving] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [allowedToLeave, setAllowedToLeave] = useState(false);
  const exitCommitted = useRef(false);
  const cancelCapture = useRef<(() => void) | null>(null);
  const snapshot = flow.snapshot;
  const requestBack = useCallback(() => {
    if (exitCommitted.current) return;
    if (!snapshot || snapshot.phase === "complete" || isDuelGamePaused(snapshot.gameId) || flow.terminal) setAllowedToLeave(true);
    else setLeaving(true);
  }, [snapshot, flow.terminal]);
  // All native removals use the same destination as the header, including a
  // finished or unavailable match. Never resume an arbitrary parent POP action.
  usePreventRemove(focused && !allowedToLeave, requestBack);
  useFocusEffect(useCallback(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => { requestBack(); return true; });
    return () => listener.remove();
  }, [requestBack]));
  useEffect(() => { if (allowedToLeave) router.dismissTo("/game/duel"); }, [allowedToLeave]);
  const leave = () => {
    if (exitCommitted.current) return;
    exitCommitted.current = true;
    setExiting(true);
    cancelCapture.current?.();
    // Local exit must work offline. The lobby also resets the shared round on
    // return and exposes reconnection/retry if this best-effort request fails.
    if (snapshot && snapshot.phase !== "complete" && !flow.terminal) {
      void flow.command("interrupt", {}, snapshot.roundId).catch(() => undefined);
    }
    setLeaving(false);
    setAllowedToLeave(true);
  };
  const matchId = snapshot?.matchId, userId = snapshot?.meUserId;
  useEffect(() => () => {
    if (matchId && userId) setTimeout(() => discardDuelRecordings(matchId, userId), 500);
  }, [matchId, userId]);
  const registerCancel = useCallback((cancel: (() => void) | null) => { cancelCapture.current = cancel; }, []);

  if (snapshot && isDuelGamePaused(snapshot.gameId)) return <GameScreen label={findDuelGame(snapshot.gameId)?.title} liveRooms onBack={requestBack}
    footer={<GameButton label="Back to room" onPress={() => setAllowedToLeave(true)} />}>
    <GameHeading title="Development paused" description="Rock, Paper, Woof is on hold. Choose another game in your room." />
  </GameScreen>;

  if (!snapshot) return <GameScreen label="Duel" liveRooms onBack={requestBack}
    footer={<GameButton label="Back to room" onPress={() => setAllowedToLeave(true)} />}>
    {flow.error || !roomId ? <><GameHeading title="Room unavailable" description={flow.error ?? "Open a game from your shared room."} />
      {roomId ? <GameButton label="Try again" secondary disabled={flow.busy} onPress={() => void flow.refresh()} /> : null}</>
      : <View style={styles.loading}><ActivityIndicator color={text.primary} /><Text style={ui.body}>Connecting to your game…</Text></View>}
  </GameScreen>;

  return <>
    <DuelRoundScreen key={`${snapshot.matchId}:${snapshot.roundId}:${snapshot.meUserId}`} flow={flow} snapshot={snapshot}
      focused={focused && !allowedToLeave} onBack={requestBack} registerCancel={registerCancel} onFinished={() => setAllowedToLeave(true)} />
    <PlayroomSheet visible={leaving} title="Leave this round?" onClose={() => { if (!exiting) setLeaving(false); }} rise>
      <Text style={ui.body}>Your recording will stop and you’ll return to your room.</Text>
      {flow.error ? <Text style={styles.error} accessibilityRole="alert">{flow.error}</Text> : null}
      <GameButton label="Keep playing" disabled={exiting} onPress={() => setLeaving(false)} />
      <GameButton label={exiting ? "Leaving…" : "Leave round"} secondary disabled={exiting} onPress={() => void leave()} />
    </PlayroomSheet>
  </>;
}

function DuelRoundScreen({ flow, snapshot, focused, onBack, registerCancel, onFinished }: {
  flow: Flow; snapshot: DuelFlowSnapshot; focused: boolean; onBack: () => void;
  registerCancel: (cancel: (() => void) | null) => void; onFinished: () => void;
}) {
  const auth = useAuth();
  const dog = useCurrentDog();
  const { height } = useWindowDimensions();
  const camera = useRef<SoloCameraHandle>(null);
  const controller = useRef<ReturnType<typeof createDuelCapture> | null>(null);
  const mounted = useRef(true);
  const [cameraReady, setCameraReady] = useState(false);
  const [facing, setFacing] = useState<"front" | "back">("back");
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [capturePending, setCapturePending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const me = snapshot.players.find(player => player.userId === snapshot.meUserId)!;
  const [recording, setRecording] = useState<DuelRecording | null>(() => getDuelRecording(snapshot.meUserId, snapshot.roundId, snapshot.matchId, me.dogId));
  const [playableDuration, setPlayableDuration] = useState<number | null>(null);
  const identityMatches = !auth.isLoading && auth.user?.id === snapshot.meUserId;
  const scopeMatches = identityMatches && !dog.isLoading && dog.data?.id === me.dogId && dog.data?.ownerId === snapshot.meUserId;
  const active = focused && foreground && scopeMatches && !flow.terminal;
  const current = useRef({ flow, snapshot, scopeMatches, identityMatches, active, cameraReady });
  current.current = { flow, snapshot, scopeMatches, identityMatches, active, cameraReady };
  const phase = snapshot.phase;
  const game = findDuelGame(snapshot.gameId)!;
  const clock = duelClock(snapshot, flow.serverNowMs);
  const playing = phase === "countdown" || phase === "recording";
  const cameraVisible = phase === "preparing" || playing || capturePending;
  const recordingSupported = Platform.OS === "ios" && soloRoundCameraAvailable;
  const readyAllowed = cameraReady && recordingSupported && scopeMatches && flow.connected &&
    (snapshot.gameId !== "rock-paper-woof" || me.choiceLocked) &&
    (snapshot.gameId !== "pawrange" || snapshot.config.objects.length === 3 && snapshot.config.objects.every(name => name.trim()));
  const blocked = flow.busy || !scopeMatches || !flow.connected;

  const interrupt = useCallback((message: string) => {
    controller.current?.cancel();
    if (!mounted.current) return;
    setCapturePending(false); setLocalError(message);
    const value = current.current;
    if (value.identityMatches && !value.flow.terminal) void value.flow.command("interrupt", {}, value.snapshot.roundId);
  }, []);
  useEffect(() => {
    mounted.current = true;
    registerCancel(() => { controller.current?.cancel(); if (mounted.current) setCapturePending(false); });
    return () => {
      mounted.current = false; controller.current?.cancel(); registerCancel(null);
      setTimeout(() => discardDuelRecording(snapshot.meUserId, snapshot.roundId), 500);
    };
  }, [registerCancel, snapshot.meUserId, snapshot.roundId]);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      const isActive = state === "active";
      setForeground(isActive);
      const value = current.current;
      if (isActive || !value.scopeMatches) return;
      if (["countdown", "recording"].includes(value.snapshot.phase) || controller.current?.pending) {
        interrupt("The app left the foreground. Both players can retry this round.");
      } else if (value.snapshot.phase === "preparing" && value.snapshot.players.find(player => player.userId === value.snapshot.meUserId)?.cameraReady) {
        void value.flow.command("ready", { ready: false }, value.snapshot.roundId);
      }
    });
    return () => subscription.remove();
  }, [interrupt]);
  useEffect(() => {
    if (!active && controller.current?.pending) interrupt("Recording was interrupted. Both players can retry this round.");
  }, [active, interrupt]);
  useEffect(() => {
    if (phase !== "interrupted") return;
    controller.current?.cancel(); setCapturePending(false);
  }, [phase]);
  useEffect(() => {
    if (!playing || controller.current || recording || !active || !cameraReady) return;
    const startsAtMs = snapshot.startsAt ? Date.parse(snapshot.startsAt) : NaN;
    const endsAtMs = snapshot.endsAt ? Date.parse(snapshot.endsAt) : NaN;
    if (!recordingSupported) { interrupt("Open this game in the updated PAWS iPhone app to record together."); return; }
    const next = createDuelCapture({
      startsAtMs, endsAtMs, serverNowMs: flow.serverNowMs,
      record: () => {
        if (!camera.current) return Promise.reject(new Error("Camera unavailable"));
        return camera.current.record({ maxDuration: Math.min(60, snapshot.durationSeconds + 15) });
      },
      stop: () => camera.current?.stop(),
      acknowledge: () => current.current.scopeMatches ? current.current.flow.command("capturing", {}, snapshot.roundId) : Promise.resolve(false),
      complete: clip => {
        if (!mounted.current || !current.current.active || current.current.snapshot.roundId !== snapshot.roundId || current.current.snapshot.phase === "interrupted") {
          discardDuelVideo(clip.uri); return;
        }
        const saved = rememberDuelRecording({ uri: clip.uri, roomId: snapshot.roomId, matchId: snapshot.matchId, roundId: snapshot.roundId,
          userId: snapshot.meUserId, dogId: me.dogId, durationSeconds: snapshot.durationSeconds });
        setRecording(saved); setCapturePending(false); void current.current.flow.refresh();
      },
      discard: discardDuelVideo, interrupted: interrupt,
    });
    controller.current = next; setCapturePending(true); setLocalError(null); next.start();
  }, [playing, active, cameraReady, recording, recordingSupported, snapshot, flow.serverNowMs, interrupt]);
  const readiness = useCallback((ready: boolean) => {
    if (!mounted.current) return;
    setCameraReady(ready);
    if (ready) return;
    const value = current.current;
    if (value.scopeMatches && value.snapshot.phase === "preparing" && value.snapshot.players.find(player => player.userId === value.snapshot.meUserId)?.cameraReady) {
      void value.flow.command("ready", { ready: false }, value.snapshot.roundId);
    } else if (["countdown", "recording"].includes(value.snapshot.phase) && !duelClock(value.snapshot, value.flow.serverNowMs).ended) {
      interrupt("The camera disconnected. Both players can retry this round.");
    }
  }, [interrupt]);
  const onPlayable = useCallback((duration: number | null) => setPlayableDuration(duration), []);
  const finishRound = async () => {
    if (!recording || !playableDuration || blocked || !scopeMatches || recording.roundId !== snapshot.roundId) return;
    await flow.command("submit", { recordingId: recording.id, durationSeconds: playableDuration }, snapshot.roundId);
  };
  const retry = () => { setLocalError(null); void flow.command("retry", {}, snapshot.roundId); };

  let footer;
  if (phase === "complete") footer = <GameButton label="Back to room" onPress={onFinished} />;
  else if (phase === "interrupted") footer = <><GameButton label={me.continued ? "Waiting for your friend…" : "Retry together"} disabled={blocked || me.continued} onPress={retry} /><TextAction label="Back to room" onPress={onBack} /></>;
  else if (phase === "round_complete") footer = <GameButton label={me.continued ? "Waiting for your friend…" : snapshot.roundNumber === snapshot.roundCount ? "Finish game" : "Next round"}
    disabled={blocked || me.continued} onPress={() => void flow.command("continue", {}, snapshot.roundId)} />;
  else if (phase === "review") footer = me.submitted ? <GameButton label="Waiting for your friend…" disabled onPress={() => undefined} />
    : recording ? <GameButton label="Finish round" disabled={blocked || !playableDuration} onPress={() => void finishRound()} />
      : capturePending ? <GameButton label="Finishing recording…" disabled onPress={() => undefined} />
        : <GameButton label="Retry round together" disabled={blocked} onPress={() => interrupt("The local recording is unavailable. Retry with your friend.")} />;
  else if (playing) footer = <GameButton label="Stop recording" secondary disabled={!scopeMatches} onPress={() => interrupt("The recording was stopped. This round was not completed.")} />;
  else footer = <GameButton label={me.cameraReady ? "Cancel ready" : "I’m ready"} secondary={me.cameraReady}
    disabled={blocked || !me.cameraReady && !readyAllowed} onPress={() => void flow.command("ready", { ready: !me.cameraReady }, snapshot.roundId)} />;

  return <GameScreen label={game.title} liveRooms onBack={onBack} scrollable={false} footer={footer}>
    <View style={styles.statusHeader}><DuelPlayers snapshot={snapshot} />
      <View style={styles.roundLine}><Text style={ui.caption}>Round {snapshot.roundNumber} of {snapshot.roundCount}</Text>
        <Text style={ui.caption}>{flow.connected ? "Same place" : "Reconnecting…"}</Text></View>
    </View>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" bounces={false} overScrollMode="never"
      scrollEnabled={contentHeight > viewportHeight + 1} onLayout={event => setViewportHeight(event.nativeEvent.layout.height)}
      onContentSizeChange={(_, content) => setContentHeight(content)} testID="duel-match-scroll">
      {flow.error || localError ? <Text accessibilityRole="alert" style={styles.error}>{localError ?? flow.error}</Text> : null}
      {!scopeMatches ? <Text accessibilityRole="alert" style={styles.error}>Return to your room with the same account and dog to continue.</Text> : null}
      {phase === "preparing" ? <>
        <DuelSetupOptions snapshot={snapshot} busy={blocked} command={flow.command} />
        <Text style={ui.caption}>Hold your phone naturally in front of your dog. Keep the full body in view where possible.</Text>
      </> : null}
      {cameraVisible ? <View style={[styles.camera, { height: Math.max(210, Math.min(330, height * (playing ? 0.40 : 0.29))) }]}>
        <SoloCameraSurface ref={camera} active={active} facing={facing} onReadyChange={readiness}
          trackingEnabled={false} poseEnabled={false} fixedTarget={false} onRecordingStarted={() => controller.current?.nativeStarted()} />
        {playing ? <View style={styles.cameraOverlay} pointerEvents="none">
          <View style={styles.recordingBadge}><View style={styles.recordingDot} /><Text style={styles.onDark}>{me.capturing ? "Recording" : "Starting camera…"}</Text></View>
          {clock.beforeStart ? <View style={styles.countdown}><Text style={styles.onDark}>{clock.countdown > 3 ? "Cameras getting ready" : "Get ready"}</Text>
            {clock.countdown <= 3 ? <Text style={styles.countdownNumber}>{clock.countdown}</Text> : null}</View> : null}
        </View> : null}
        {phase === "preparing" && !me.cameraReady ? <PressScale accessibilityRole="button" accessibilityLabel="Switch camera"
          disabled={!cameraReady} onPress={() => { setCameraReady(false); setFacing(value => value === "back" ? "front" : "back"); }} style={styles.flip}>
          <CameraRotateIcon size={23} color="white" /></PressScale> : null}
      </View> : null}
      {phase === "preparing" ? <>
        <View style={styles.cameraStatus}><VideoCameraIcon size={17} color={text.secondary} /><Text style={ui.caption}>{cameraReady ? "Camera ready" : "Camera not ready"}</Text></View>
        {!recordingSupported ? <Text style={ui.caption}>Recording together needs the updated PAWS iPhone app. This screen can be viewed here.</Text> : null}
        {snapshot.roundNumber === 1 ? <Text style={ui.small}>Practice flow · Action checks are off. No scores are assigned.</Text> : null}
      </> : null}
      {playing ? <View style={styles.cuePanel} accessibilityLiveRegion="polite">
        <Text style={ui.caption}>{clock.beforeStart ? "Wait for the cue" : "Your cue"}</Text>
        <Text style={ui.sectionTitle}>{clock.beforeStart ? "Ready together" : duelCue(snapshot)}</Text>
        {!clock.beforeStart && snapshot.gameId !== "just-right" ? <Text style={styles.timer}>{clock.remaining}s</Text> : null}
        {!clock.beforeStart && snapshot.gameId === "just-right" ? <Text style={ui.caption}>Trust your timing. Keep recording after you release the pose.</Text> : null}
        {!clock.beforeStart && snapshot.gameId === "pawrange" ? <Text style={ui.caption}>Bring the object back and place it in your agreed return area.</Text> : null}
      </View> : null}
      {phase === "review" ? <>
        <GameHeading title={me.submitted ? "Your round is finished" : "Review your recording"} description={me.submitted ? "Waiting for your friend to finish their recording." : "Play the video before finishing this round."} />
        {recording ? <DuelVideoReview recording={recording} onPlayable={onPlayable} /> : <Text style={ui.body}>{capturePending ? "Saving your camera recording…" : me.submitted ? "Your completion status is saved in the room." : "The video is unavailable on this device. Both players need to retry this round."}</Text>}
        {!me.submitted && !capturePending ? <TextAction label="Retry round together" onPress={() => interrupt("This round needs a new recording. Retry together with your friend.")} /> : null}
        {snapshot.gameId === "just-right" ? <Text style={ui.caption}>Target: {snapshot.config.targetSeconds} seconds · Hold time not evaluated</Text> : null}
      </> : null}
      {phase === "round_complete" || phase === "complete" ? <>
        <GameHeading title={phase === "complete" ? "Practice complete" : "Round complete"}
          description={phase === "complete" ? "You’ve finished the game flow together." : "Both players have finished their recordings."} />
        <DuelUnscoredResult snapshot={snapshot} />
        {phase === "round_complete" && snapshot.roundNumber < snapshot.roundCount ? <Text style={ui.caption}>Continue together to try the next round. Performance is not checked yet.</Text> : null}
      </> : null}
      {phase === "interrupted" ? <>
        <GameHeading title="Round interrupted" description="No score was recorded. Both players must agree before a fresh recording starts." />
        <View style={styles.cuePanel}><Text style={ui.body}>{me.continued ? "You’re ready to try again." : "Ready when you both are."}</Text></View>
      </> : null}
    </ScrollView>
  </GameScreen>;
}

const styles = StyleSheet.create({
  loading: { alignItems: "center", padding: space.section, gap: space.lg },
  statusHeader: { paddingHorizontal: layout.gutter, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm },
  roundLine: { flexDirection: "row", justifyContent: "space-between", gap: space.sm },
  scroll: { flex: 1 }, body: { paddingHorizontal: layout.gutter, paddingBottom: space.lg, gap: space.lg },
  camera: { backgroundColor: "#28302A", borderRadius: radius.card, overflow: "hidden", borderWidth: 1, borderColor: border.soft },
  cameraOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, padding: space.md },
  recordingBadge: { flexDirection: "row", gap: space.sm, alignItems: "center", backgroundColor: "rgba(0,0,0,0.6)", borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.sm, alignSelf: "flex-start" },
  recordingDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#F4A090" }, onDark: { ...type.supporting, color: "white" },
  countdown: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.sm }, countdownNumber: { fontSize: 70, lineHeight: 82, fontWeight: "600", color: "white" },
  flip: { position: "absolute", right: space.md, bottom: space.md, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" },
  cameraStatus: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  cuePanel: { padding: space.lg, gap: space.sm, borderRadius: radius.card, backgroundColor: pastel.butter },
  timer: { fontSize: 36, lineHeight: 42, fontWeight: "500", color: text.primary, fontVariant: ["tabular-nums"] },
  error: { ...type.supporting, color: "#A83D35" },
});
