import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, BackHandler, Modal, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import { CheckIcon, StopIcon, XIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { accent, text, type } from "@/constants/design";
import { GameButton, ui } from "./GameFlowUI";
import { formatGameTime, soloTimeLimitSeconds, type PlayGame } from "./gameFlow";
import SoloCameraSurface, { soloRoundCameraAvailable, soloTrackingAvailable, soloRecordingTrackingAvailable, type SoloCameraHandle } from "./SoloCameraSurface";
import { createLongestHoldCapture, type HoldCapturePhase } from "./longestHoldCapture";
import { deleteSoloVideo, saveSoloRecording } from "./soloRecording";
import { GameZoomButton, useGameCameraZoom } from "./gameCameraZoom";
import { soloCameraStyles as styles } from "./soloCameraStyles";
import { useSoloFramingGuide } from "./useSoloFramingGuide";
import type { SoloFramingSnapshot } from "./soloFramingGuide";
import { SoloFramingFeedback, SoloFramingReticle } from "./SoloFramingOverlay";

type Stance = "sit" | "down";
type LiveState = "waiting" | "holding" | "changed" | "unclear";
export type HoldCameraPreview = { phase: HoldCapturePhase; stance: Stance; elapsed?: number; live?: LiveState; framing?: SoloFramingSnapshot };
const activePhases: HoldCapturePhase[] = ["starting", "countdown", "cueing", "running", "finishing"];

export default function LongestHoldCameraScreen({ game, initialStance, preview }: { game: PlayGame; initialStance: Stance; preview?: HoldCameraPreview }) {
  // Preview is supplied only by the explicitly labelled development route. It
  // never starts a camera, creates a recording, verifies or persists a score.
  const fixture = __DEV__ ? preview : undefined;
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const compact = height < 700 || width < 360;
  const reduceMotion = useReducedMotion();
  const { user } = useAuth();
  const dog = useCurrentDog();
  const [stance, setStance] = useState<Stance>(initialStance);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [ready, setReady] = useState(false);
  const [viewport, setViewport] = useState({ width, height });
  const supported = soloRoundCameraAvailable;
  const [leaving, setLeaving] = useState(false);
  const zoom = useGameCameraZoom();
  const current = useRef({ userId: user?.id, dogId: dog.data?.id, stance });
  current.current = { userId: user?.id, dogId: dog.data?.id, stance };
  const owner = useRef<{ userId: string; dogId: string; stance: Stance; recordedAt: string } | null>(null);
  const camera = useRef<SoloCameraHandle>(null);
  const timeLimit = soloTimeLimitSeconds(game.id);
  const [round] = useState(() => createLongestHoldCapture({
    timeLimit,
    record: () => {
      if (!camera.current) throw new Error("Camera unavailable");
      return camera.current.record({ maxDuration: timeLimit + 15 });
    },
    stop: () => camera.current?.stop(),
    markCue: () => {
      if (!camera.current) throw new Error("Camera clock unavailable");
      return camera.current.markCue();
    },
    onDiscard: deleteSoloVideo,
    onComplete: (clip, timing) => {
      const identity = owner.current;
      if (!identity || current.current.userId !== identity.userId || current.current.dogId !== identity.dogId) throw new Error("Dog or account changed");
      const recording = saveSoloRecording({ uri: clip.uri, gameId: game.id, target: "mat", durationSeconds: timing.elapsedSeconds,
        hold: { ...timing, ...identity, captureSource: "expo-camera-paws-v1" } });
      router.replace({ pathname: "/game/review", params: { gameId: game.id, mode: "solo", stance: identity.stance, recordingId: recording.id } });
    },
  }));
  const snapshot = useSyncExternalStore(round.subscribe, round.getSnapshot, round.getSnapshot);
  const phase = fixture?.phase ?? snapshot.phase;
  const elapsed = fixture?.elapsed ?? snapshot.elapsed;
  const remaining = Math.max(0, Math.ceil(timeLimit - elapsed));
  const shownStance = stance;
  const cue = shownStance === "sit" ? "Sit!" : "Down!";
  const isActive = activePhases.includes(phase);
  const showingGuide = !fixture && focused && foreground && ready && ["setup", "starting", "countdown", "cueing", "running", "finishing"].includes(phase);
  const framing = useSoloFramingGuide({ enabled: showingGuide,
    available: soloTrackingAvailable && (!isActive || soloRecordingTrackingAvailable), viewport });
  const shownFraming = fixture?.framing ?? framing.snapshot;
  useFocusEffect(useCallback(() => {
    setFocused(true); setForeground(AppState.currentState === "active"); setStatusBarStyle("light"); setLeaving(false); round.reset();
    return () => { round.interrupt(); setFocused(false); setStatusBarStyle("dark"); };
  }, [round]));
  useEffect(() => {
    const listener = AppState.addEventListener("change", value => {
      setForeground(value === "active");
      if (value !== "active" && activePhases.includes(round.getSnapshot().phase)) { setLeaving(false); round.interrupt("Keep PAWS open while recording."); }
    });
    return () => listener.remove();
  }, [round]);
  useEffect(() => {
    const identity = owner.current;
    if (identity && activePhases.includes(snapshot.phase) && (user?.id !== identity.userId || dog.data?.id !== identity.dogId)) round.interrupt("Your dog or account changed. Start a new round.");
  }, [user?.id, dog.data?.id, snapshot.phase, round]);
  useEffect(() => {
    if (!ready && activePhases.includes(snapshot.phase) && snapshot.phase !== "finishing") round.interrupt("Camera disconnected. Try again.");
  }, [ready, snapshot.phase, round]);
  useEffect(() => {
    if (Platform.OS === "web" || !focused) return;
    if (phase === "countdown") AccessibilityInfo.announceForAccessibility("Ready. Three seconds.");
    if (phase === "running") AccessibilityInfo.announceForAccessibility(cue);
  }, [phase, focused, cue]);
  const close = useCallback(() => {
    round.interrupt(); router.dismissTo({ pathname: "/game/play/[gameId]", params: { gameId: game.id, mode: "solo", stance: current.current.stance } });
  }, [round, game.id]);
  const requestClose = useCallback(() => { if (!fixture && activePhases.includes(round.getSnapshot().phase)) setLeaving(true); else close(); }, [fixture, round, close]);
  useFocusEffect(useCallback(() => { const listener = BackHandler.addEventListener("hardwareBackPress", () => { requestClose(); return true; }); return () => listener.remove(); }, [requestClose]));
  const start = () => {
    if (fixture || !ready || !supported || !focused || !foreground || !user?.id || !dog.data?.id || dog.data.ownerId !== user.id) return;
    owner.current = { userId: user.id, dogId: dog.data.id, stance, recordedAt: new Date().toISOString() };
    round.start();
  };
  const setupNotice = fixture ? null : !supported ? "Open this game in the PAWS iPhone development app."
    : !user?.id || !dog.data?.id || dog.data.ownerId !== user.id ? "Sign in and choose your dog to save a play record." : null;

  return <View style={styles.screen} testID="longest-hold-camera" onLayout={({ nativeEvent: { layout } }) => {
    setViewport(old => old.width === layout.width && old.height === layout.height ? old : { width: layout.width, height: layout.height });
  }}>
    {!fixture ? <SoloCameraSurface ref={camera} active={focused && foreground && phase !== "reviewing" && phase !== "interrupted"}
      facing="back" wide={zoom.wide} onReadyChange={setReady} poseEnabled={false}
      trackingEnabled={showingGuide} trackingResetToken={framing.trackingResetToken} onTrackingUpdate={framing.receive}
      onRecordingStarted={() => round.recordingStarted()} />
      : <LinearGradient colors={["#56664D", "#414C43", "#252D29"]} style={StyleSheet.absoluteFill} />}
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0.85)", "rgba(13,20,17,0)"]} style={[styles.topShade, { height: compact ? 255 : 300 }]} />
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0)", "rgba(13,20,17,0.93)"]} style={styles.bottomShade} />
    {["setup", "starting", "countdown", "cueing", "running", "finishing"].includes(phase) && (ready || fixture) ? <SoloFramingReticle snapshot={shownFraming} width={viewport.width} height={viewport.height} /> : null}
    <View style={[styles.chrome, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) }]} pointerEvents="box-none">
      <View style={styles.header}>
        <PressScale accessibilityRole="button" accessibilityLabel="Close camera" onPress={requestClose} style={styles.iconButton}><XIcon size={22} color="white" /></PressScale>
        <Text style={styles.gameTitle} numberOfLines={1}>Longest {shownStance === "sit" ? "Sit" : "Down"}</Text>{zoom.available && phase === "setup" ? <GameZoomButton zoom={zoom} disabled={snapshot.capturePending} style={styles.iconButton} />
          : <View style={styles.headerSpacer} />}
      </View>
      {fixture ? <Text style={extra.fixture}>Development fixture · no camera or record</Text> : null}
      {phase === "running" ? <View style={[styles.liveInstructions, compact && styles.instructionCompact]}>
        <View style={styles.timerPill} accessible accessibilityLabel="Recording. Time remaining" accessibilityValue={{ text: `${remaining} seconds` }}>
          <View style={styles.recordingDot} /><Text style={[styles.timer, remaining <= 3 && styles.timerEnding]}>{formatGameTime(remaining)}</Text>
        </View>
        <Text style={[styles.command, compact && styles.commandCompact]}>{shownStance === "sit" ? "Sit & stay" : "Down & stay"}</Text>
        <Text style={extra.live}>Keep the pose until the timer ends</Text>
      </View> : phase === "setup" && (ready || fixture) ? <View style={styles.setupInstruction}><Text style={styles.instructionTitle}>Keep your dog in view</Text></View> : null}
      <View style={styles.openFrame} pointerEvents="none" />
      <View style={[styles.controls, compact && styles.controlsCompact]}>
        {(phase === "setup" || isActive) && (ready || fixture) ? <SoloFramingFeedback snapshot={shownFraming}
          onReset={phase === "setup" && !fixture && soloTrackingAvailable ? framing.reset : undefined} /> : null}
        {phase === "setup" ? <>
          <View style={styles.targetRow} accessibilityRole="radiogroup" accessibilityLabel="Hold pose">
            {(["sit", "down"] as const).map(value => <PressScale key={value} accessibilityRole="radio" accessibilityLabel={value === "sit" ? "Sit" : "Down"}
              accessibilityState={{ checked: shownStance === value }} aria-checked={shownStance === value} onPress={() => setStance(value)}
              style={[styles.targetOption, shownStance === value && styles.targetSelected]}>
              {shownStance === value ? <CheckIcon size={15} color={text.primary} /> : null}<Text style={[styles.targetText, shownStance === value && styles.selectedText]}>{value === "sit" ? "Sit" : "Down"}</Text>
            </PressScale>)}
          </View>
          {setupNotice ? <Text style={extra.live}>{setupNotice}</Text> : null}
          <GameButton label={snapshot.capturePending ? "Finishing previous recording…" : "Start round"} disabled={!!fixture || snapshot.capturePending || !ready || !supported || !user?.id || !dog.data?.id || dog.data.ownerId !== user.id} onPress={start} />
        </> : ["starting", "countdown", "cueing"].includes(phase) ? <PressScale accessibilityRole="button" accessibilityLabel="Cancel countdown" onPress={round.reset} style={styles.secondaryButton}><Text style={styles.secondaryText}>Cancel</Text></PressScale>
          : phase === "running" ? <>
            <Text style={extra.live}>Stopping discards this round</Text>
            <PressScale accessibilityRole="button" accessibilityLabel="Stop recording" accessibilityHint="Cancels this round and returns to the ready screen without saving." onPress={() => { if (!fixture) close(); }} style={styles.endButton}><StopIcon size={17} weight="fill" color={text.primary} /><Text style={styles.endText}>Stop recording</Text></PressScale>
          </> : phase === "interrupted" ? <GameButton label="Try again" onPress={round.reset} /> : null}
      </View>
    </View>
    {phase === "countdown" ? <View pointerEvents="none" style={styles.centerOverlay} testID="hold-ready-overlay">
      <Text style={styles.go}>Ready…</Text><Text style={extra.readyCount}>{snapshot.countdown}</Text>
    </View> : phase === "running" && elapsed < 1 ? <View pointerEvents="none" style={styles.centerOverlay} testID="hold-cue-overlay"><Text style={styles.go}>{cue}</Text></View>
      : phase === "starting" || phase === "cueing" || phase === "finishing" ? <View pointerEvents="none" style={styles.centerOverlay} accessible accessibilityLabel={phase === "finishing" ? "Saving video" : "Preparing recording"} accessibilityState={{ busy: true }}><ActivityIndicator size="large" color={accent.primary} /></View>
        : phase === "interrupted" ? <View pointerEvents="none" style={styles.centerOverlay}><Text style={styles.centerTitle}>Round interrupted</Text><Text style={styles.centerHelp}>{snapshot.error ?? "Start again when you’re ready."}</Text></View> : null}
    <Modal visible={leaving} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setLeaving(false)}>
      <View style={ui.scrim}><View style={ui.dialog} accessibilityViewIsModal><Text style={ui.sectionTitle}>Leave this round?</Text><Text style={ui.body}>This recording will be discarded.</Text>
        <GameButton label="Cancel" onPress={() => setLeaving(false)} /><GameButton secondary label="Leave round" onPress={() => { setLeaving(false); close(); }} />
      </View></View>
    </Modal>
  </View>;
}
const extra = StyleSheet.create({
  live: { ...type.supporting, color: "#EDF2E7", textAlign: "center" },
  readyCount: { ...type.sectionTitle, color: "#FFFFFF" },
  fixture: { ...type.caption, color: "#FFE3A3", textAlign: "center", marginTop: 12 },
});
