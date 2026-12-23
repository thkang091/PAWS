import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, BackHandler, Modal, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useReducedMotion } from "react-native-reanimated";
import { StopIcon, XIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { PawsPoseModule } from "../../../../modules/paws-pose";
import { accent, text, type } from "@/constants/design";
import { GameButton, ui } from "./GameFlowUI";
import { GamePosePicker } from "./GamePosePicker";
import { formatGameTime, soloTimeLimitSeconds, type PlayGame } from "./gameFlow";
import SoloCameraSurface, { soloFixedTargetCameraAvailable, soloRoundCameraAvailable, soloTrackingAvailable, soloRecordingTrackingAvailable, soloTargetTrackingAvailable, soloLiveTargetScanAvailable, soloMatScanAvailable, type SoloCameraHandle } from "./SoloCameraSurface";
import { createLongestHoldCapture, type HoldCapturePhase } from "./longestHoldCapture";
import { deleteSoloVideo, getRememberedSoloGameConfig, rememberSoloGameConfig, saveSoloRecording } from "./soloRecording";
import { validateSoloGameConfig, type SoloGameConfig, type SoloPoint, type SoloTrick, type SoloVerifiedGameId } from "./soloGameVerification";
import { redGreenLightAt } from "./redGreenLight";
import { GameZoomButton, useGameCameraZoom } from "./gameCameraZoom";
import { soloCameraStyles as styles } from "./soloCameraStyles";
import SoloTargetSelector from "./SoloTargetSelector";
import SoloMatSelector from "./SoloMatSelector";
import type { MatBox } from "./soloMatOutline";
import { targetViewportToImage, type SoloTargetRegion, type TargetPoint, type TargetQuad } from "./soloTargetGeometry";
import { SoloFramingFeedback, SoloFramingReticle } from "./SoloFramingOverlay";
import { useSoloFramingGuide } from "./useSoloFramingGuide";
import type { SoloFramingSnapshot } from "./soloFramingGuide";
import { useSoloTargetTracking } from "./useSoloTargetTracking";
import { scanSoloTarget } from "./soloTargetScan";
import { parseTargetTrackingEvent } from "./soloTargetTracking";
import { createSoloMatWatch } from "./soloMatWatch";
import type { SoloVideoTargetReference } from "./soloVideoVerification";

const ACTIVE: HoldCapturePhase[] = ["starting", "countdown", "cueing", "running", "finishing"];
const MAT_LEFT = "Your mat went out of view. Keep it on screen and try again.";
const TRICKS: readonly SoloTrick[] = ["sit", "down", "stand"];
const trickName = (v: SoloTrick) => v.charAt(0).toUpperCase() + v.slice(1);
export type SoloCameraPreview = { phase: HoldCapturePhase; elapsed?: number; completedTricks?: number; polygon?: readonly SoloPoint[]; framing?: SoloFramingSnapshot };

export default function SoloVerifiedCameraScreen({ game, preview }: { game: PlayGame; preview?: SoloCameraPreview }) {
  const fixture = __DEV__ ? preview : undefined;
  const id = game.id as SoloVerifiedGameId;
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const compact = height < 700 || width < 360;
  const reduceMotion = useReducedMotion();
  const { user } = useAuth();
  const dog = useCurrentDog();
  const [tricks, setTricks] = useState<readonly SoloTrick[]>(() => getRememberedSoloGameConfig(id)?.tricks ?? []);
  const [region, setRegion] = useState<SoloTargetRegion | null>(() => fixture?.polygon ? {
    corners: fixture.polygon as TargetQuad, frameWidth: 720, frameHeight: 1280,
    coordinateSpace: "video-top-left", method: "manual", confirmed: true,
  } : null);
  const [viewport, setViewport] = useState({ width, height });
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(fixture ? { width: 720, height: 1280 } : null);
  const [focused, setFocused] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [ready, setReady] = useState(false);
  const supported = soloRoundCameraAvailable && (id === "trick-combo" || soloFixedTargetCameraAvailable);
  const [leaving, setLeaving] = useState(false);
  const zoom = useGameCameraZoom();
  const [scanAvailable, setScanAvailable] = useState(false);
  const [scanBusy, setScanBusy] = useState(false);
  const [controlsHeight, setControlsHeight] = useState(150);
  const [targetEpoch, setTargetEpoch] = useState(0);
  const [cameraEpoch, setCameraEpoch] = useState(0);
  const camera = useRef<SoloCameraHandle>(null);
  const scanJob = useRef<{ key: string; cancelled: boolean; cancel: () => void } | null>(null);
  const scanSequence = useRef(0);
  const scanContextKey = `${id}:${user?.id}:${dog.data?.id}:${cameraEpoch}:${targetEpoch}:${frameSize?.width}:${frameSize?.height}:${viewport.width}:${viewport.height}`;
  const scanContext = useRef({ key: scanContextKey, ready });
  scanContext.current = { key: scanContextKey, ready };
  const receiveReady = useCallback((value: boolean) => {
    if (!value) scanJob.current?.cancel();
    setReady(value);
  }, []);
  const config: SoloGameConfig = id === "trick-combo" ? { gameId: id, tricks } : { gameId: id, targetPolygon: region?.corners,
    targetFrameSize: region ? { width: region.frameWidth, height: region.frameHeight } : undefined };
  const current = useRef({ userId: user?.id, dogId: dog.data?.id, config, frameSize });
  current.current = { userId: user?.id, dogId: dog.data?.id, config, frameSize };
  const owner = useRef<{ userId: string; dogId: string; config: SoloGameConfig; recordedAt: string } | null>(null);
  // One frame for the mat, then one for the dog: both at once would compete on screen.
  const matScan = !fixture && id !== "trick-combo" && soloMatScanAvailable;
  const seedMat = useRef<(corners: TargetQuad, size: { width: number; height: number }) => { id: string } | null>(() => null);
  const [matWatch] = useState(() => createSoloMatWatch((corners, size) => seedMat.current(corners, size)));
  const targetReference = useRef<SoloVideoTargetReference | null>(null);
  const timeLimit = soloTimeLimitSeconds(id);
  const [round] = useState(() => createLongestHoldCapture({
    timeLimit,
    record: () => {
      if (!camera.current) throw new Error("Camera unavailable");
      return camera.current.record({ maxDuration: timeLimit + 15 });
    },
    stop: () => camera.current?.stop(),
    markCue: async () => {
      if (!camera.current) throw new Error("Camera clock unavailable");
      const clock = await camera.current.markCue();
      if (matScan) {
        targetReference.current = matWatch.reference(clock);
        if (!targetReference.current) round.interrupt(MAT_LEFT);
      }
      return clock;
    },
    onDiscard: deleteSoloVideo,
    onComplete: (clip, timing) => {
      const identity = owner.current;
      if (!identity || current.current.userId !== identity.userId || current.current.dogId !== identity.dogId) throw new Error("Dog or account changed");
      const recording = saveSoloRecording({ uri: clip.uri, gameId: id, target: "mat", durationSeconds: timing.elapsedSeconds,
        solo: { ...timing, ...identity, captureSource: "expo-camera-paws-v1",
          ...(targetReference.current ? { targetReference: targetReference.current } : {}) } });
      router.replace({ pathname: "/game/review", params: { gameId: id, mode: "solo", target: "mat", recordingId: recording.id } });
    },
  }));
  const snapshot = useSyncExternalStore(round.subscribe, round.getSnapshot, round.getSnapshot);
  const phase = fixture?.phase ?? snapshot.phase;
  const elapsed = fixture?.elapsed ?? snapshot.elapsed;
  const remaining = Math.max(0, Math.ceil(timeLimit - elapsed));
  const isActive = ACTIVE.includes(phase);
  const shownTricks = fixture && tricks.length !== 3 ? TRICKS : tricks;
  const light = redGreenLightAt(elapsed);
  const valid = validateSoloGameConfig(config).valid;
  const scoped = !!user?.id && !!dog.data?.id && dog.data.ownerId === user.id;
  const trackingEnabled = !fixture && focused && foreground && ready && ["setup", "starting", "countdown", "cueing", "running", "finishing"].includes(phase);
  const trackingActive = useRef(trackingEnabled);
  trackingActive.current = trackingEnabled;
  const framing = useSoloFramingGuide({
    enabled: trackingEnabled,
    available: soloTrackingAvailable && (!isActive || soloRecordingTrackingAvailable),
    viewport,
    resetToken: `${cameraEpoch}:${frameSize?.width}:${frameSize?.height}`,
  });
  const shownFraming = fixture?.framing ?? framing.snapshot;
  const targetTracking = useSoloTargetTracking({
    enabled: trackingEnabled && id !== "trick-combo",
    available: soloTargetTrackingAvailable,
    resetToken: `${targetEpoch}:${cameraEpoch}:${frameSize?.width}:${frameSize?.height}`,
  });
  seedMat.current = targetTracking.seed;
  const lockedSeed = useRef<string | null>(null);
  lockedSeed.current = targetTracking.snapshot.command?.id ?? null;
  useEffect(() => {
    if (matScan && region) matWatch.lock(region.corners, lockedSeed.current);
    else matWatch.stop();
  }, [matScan, region, matWatch]);
  const receiveTarget = (event: unknown) => {
    targetTracking.receive(event);
    const update = matScan ? parseTargetTrackingEvent(event) : null;
    if (update && matWatch.receive(update) && ["countdown", "running"].includes(round.getSnapshot().phase)) round.interrupt(MAT_LEFT);
  };
  const targetSeed = targetTracking.snapshot.command ? JSON.stringify(targetTracking.snapshot.command) : null;

  useEffect(() => {
    if (soloLiveTargetScanAvailable && soloFixedTargetCameraAvailable) { setScanAvailable(true); return; }
    let active = true;
    void PawsPoseModule.isTargetScanAvailable().then(value => { if (active) setScanAvailable(value && soloFixedTargetCameraAvailable); }, () => { if (active) setScanAvailable(false); });
    return () => { active = false; };
  }, [id]);
  useFocusEffect(useCallback(() => {
    setFocused(true); setForeground(AppState.currentState === "active"); setStatusBarStyle("light"); setLeaving(false); round.reset();
    return () => { scanJob.current?.cancel(); setRegion(null); setTargetEpoch(v => v + 1); round.interrupt(); setFocused(false); setStatusBarStyle("dark"); };
  }, [round]));
  useEffect(() => {
    const listener = AppState.addEventListener("change", value => {
      setForeground(value === "active");
      if (value !== "active") { scanJob.current?.cancel(); setRegion(null); setTargetEpoch(v => v + 1); }
      if (value !== "active" && ACTIVE.includes(round.getSnapshot().phase)) { setLeaving(false); round.interrupt("Keep PAWS open while recording."); }
    });
    return () => listener.remove();
  }, [round]);
  useEffect(() => {
    const identity = owner.current;
    if (identity && ACTIVE.includes(snapshot.phase) && (user?.id !== identity.userId || dog.data?.id !== identity.dogId)) round.interrupt("Your dog or account changed. Start a new round.");
  }, [user?.id, dog.data?.id, snapshot.phase, round]);
  useEffect(() => {
    if (scanJob.current && scanJob.current.key !== scanContextKey) scanJob.current.cancel();
  }, [scanContextKey]);
  useEffect(() => {
    if (!ready && !fixture) { setRegion(null); setTargetEpoch(v => v + 1); }
    if (!ready && ACTIVE.includes(snapshot.phase) && snapshot.phase !== "finishing") round.interrupt("Camera disconnected. Try again.");
  }, [ready, snapshot.phase, round, fixture]);
  const cue = id === "trick-combo" ? "Follow your sequence"
    : id === "spot-sprint" ? "Stay in your spot" : light === "green" ? "Come closer" : "Stop";
  useEffect(() => {
    if (Platform.OS === "web" || !focused) return;
    if (phase === "countdown") AccessibilityInfo.announceForAccessibility("Ready. Three seconds.");
    if (phase === "running") AccessibilityInfo.announceForAccessibility(cue);
  }, [phase, focused, cue]);
  const close = useCallback(() => {
    round.interrupt(); router.dismissTo({ pathname: "/game/play/[gameId]", params: { gameId: id, mode: "solo" } });
  }, [round, id]);
  const requestClose = useCallback(() => { if (!fixture && ACTIVE.includes(round.getSnapshot().phase)) setLeaving(true); else close(); }, [fixture, round, close]);
  useFocusEffect(useCallback(() => { const listener = BackHandler.addEventListener("hardwareBackPress", () => { requestClose(); return true; }); return () => listener.remove(); }, [requestClose]));
  const receiveFrameSize = useCallback((data: unknown) => {
    if (!data || typeof data !== "object" || !("frameWidth" in data) || !("frameHeight" in data) ||
        typeof data.frameWidth !== "number" || typeof data.frameHeight !== "number" ||
        !Number.isFinite(data.frameWidth) || !Number.isFinite(data.frameHeight) || data.frameWidth <= 0 || data.frameHeight <= 0) return false;
    const next = { width: data.frameWidth, height: data.frameHeight };
    const previous = current.current.frameSize;
    if (previous && (previous.width !== next.width || previous.height !== next.height)) {
      scanJob.current?.cancel();
      if (ACTIVE.includes(round.getSnapshot().phase)) round.interrupt("The camera view changed. Set up the target again.");
      setRegion(null);
      setTargetEpoch(v => v + 1);
    }
    current.current.frameSize = next;
    setFrameSize(old => old?.width === next.width && old.height === next.height ? old : next);
    return true;
  }, [round]);
  const receiveTracking = useCallback((event: unknown) => {
    // Tracking is framing assistance only; it never advances a trick or awards time.
    if (!trackingActive.current || !["setup", "starting", "countdown", "cueing", "running", "finishing"].includes(round.getSnapshot().phase) || scanJob.current || AppState.currentState !== "active") return;
    framing.receive(event);
    const data = event && typeof event === "object" && "nativeEvent" in event ? event.nativeEvent : event;
    // Searching/lost events can still provide trustworthy camera dimensions.
    receiveFrameSize(data);
  }, [framing.receive, receiveFrameSize, round]);
  useEffect(() => {
    if (targetTracking.snapshot.frame) receiveFrameSize(targetTracking.snapshot.frame);
  }, [targetTracking.snapshot.frame?.frameWidth, targetTracking.snapshot.frame?.frameHeight, receiveFrameSize]);
  const start = () => {
    if (fixture || scanBusy || scanJob.current || !ready || !supported || !focused || !foreground || !scoped || !validateSoloGameConfig(config).valid) return;
    rememberSoloGameConfig(config);
    const frozen = getRememberedSoloGameConfig(id);
    if (!frozen || !user?.id || !dog.data?.id) return;
    owner.current = { userId: user.id, dogId: dog.data.id, config: frozen, recordedAt: new Date().toISOString() };
    targetReference.current = null; matWatch.startRound(); round.start();
  };
  const scanTarget = async (tap: TargetPoint) => {
    if (fixture || !camera.current || !ready || !scanAvailable || scanJob.current || round.getSnapshot().phase !== "setup") throw new Error("Camera not ready");
    const scanCamera = camera.current;
    let rejectCancellation: (error: Error) => void = () => {};
    const cancelled = new Promise<never>((_resolve, reject) => { rejectCancellation = reject; });
    const job = { key: scanContextKey, cancelled: false, cancel: () => {
      if (job.cancelled) return;
      job.cancelled = true; scanCamera.stop(); rejectCancellation(new Error("Scan cancelled"));
    } };
    scanJob.current = job;
    // The task owns its clip until native reading ends, even if the UI times out.
    const task = (async () => {
      let uri: string | undefined;
      try {
        return await scanSoloTarget({ isCancelled: () => job.cancelled || camera.current !== scanCamera ||
            scanContext.current.key !== job.key || !scanContext.current.ready ||
            round.getSnapshot().phase !== "setup" || AppState.currentState !== "active",
          live: soloLiveTargetScanAvailable ? async () => {
            const anchor = targetTracking.snapshot.frame;
            if (!anchor) throw new Error("A fresh camera frame is required.");
            return scanCamera.scanTarget({ requestId: `target-scan-${cameraEpoch}-${++scanSequence.current}`,
              frameId: anchor.frameId, tap: targetViewportToImage(tap,
                { width: anchor.frameWidth, height: anchor.frameHeight }, viewport, false) });
          } : undefined,
          legacy: async () => {
            const clip = await scanCamera.record({ maxDuration: 1 }); uri = clip.uri;
            if (job.cancelled) throw new Error("Scan cancelled");
            return PawsPoseModule.detectTargetFromVideo({ videoUri: uri, tap, viewport, mirrored: false });
          },
        });
      } finally { if (uri) deleteSoloVideo(uri); }
    })();
    const timeout = setTimeout(() => { job.cancel(); setReady(false); setCameraEpoch(v => v + 1); }, 10000);
    try {
      const result = await Promise.race([task, cancelled]);
      if (job.cancelled) throw new Error("Scan cancelled");
      return result;
    } finally {
      clearTimeout(timeout);
      if (scanJob.current === job) scanJob.current = null;
    }
  };
  const scanMat = (box: MatBox) => {
    if (!camera.current) return Promise.reject(new Error("Camera not ready"));
    return camera.current.scanMat({ requestId: `mat-scan-${cameraEpoch}-${++scanSequence.current}`, box });
  };
  const setupNotice = fixture ? null : !supported ? id === "trick-combo" ? "Open this game in the PAWS iPhone development app."
      : "Install the latest PAWS development app to record target games."
      : !scoped ? "Sign in and choose your dog to save a play record." : null;

  return <View style={styles.screen} testID={`solo-camera-${id}`} onLayout={({ nativeEvent: { layout } }) => setViewport(old => old.width === layout.width && old.height === layout.height ? old : { width: layout.width, height: layout.height })}>
    {!fixture ? <SoloCameraSurface key={cameraEpoch} ref={camera} active={focused && foreground && phase !== "reviewing" && phase !== "interrupted"}
      facing="back" wide={zoom.wide} fixedTarget={id !== "trick-combo"} onReadyChange={receiveReady} poseEnabled={false}
      trackingEnabled={trackingEnabled} trackingResetToken={framing.trackingResetToken} onTrackingUpdate={receiveTracking}
      targetTrackingEnabled={trackingEnabled && id !== "trick-combo"} targetSeed={targetSeed} onTargetTrackingUpdate={receiveTarget}
      onRecordingStarted={() => round.recordingStarted()} />
      : <LinearGradient colors={["#56664D", "#414C43", "#252D29"]} style={StyleSheet.absoluteFill} />}
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0.85)", "rgba(13,20,17,0)"]} style={[styles.topShade, { height: compact ? 255 : 300 }]} />
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0)", "rgba(13,20,17,0.93)"]} style={styles.bottomShade} />
    {matScan && ready ? <SoloMatSelector viewport={viewport} frame={frameSize}
      enabled={phase === "setup" && focused && foreground} value={region} onChange={setRegion}
      onScan={scanMat} tracking={targetTracking}
      resetToken={`${targetEpoch}:${frameSize?.width}:${frameSize?.height}`} headingTop={insets.top + 72}
      controlsBottom={controlsHeight + Math.max(insets.bottom, 16) + 14} />
      : id !== "trick-combo" && (ready || fixture) ? <SoloTargetSelector viewport={viewport} frame={frameSize} mirrored={false}
      enabled={phase === "setup" && (!!fixture || focused && foreground)} value={region} onChange={setRegion}
      scanAvailable={!fixture && scanAvailable} onScan={scanTarget} onBusyChange={setScanBusy}
      tracking={!fixture && soloTargetTrackingAvailable ? targetTracking : undefined}
      resetToken={`${targetEpoch}:${frameSize?.width}:${frameSize?.height}`} headingTop={insets.top + (fixture ? 102 : 72)}
      controlsBottom={controlsHeight + Math.max(insets.bottom, 16) + 14} /> : null}
    {["setup", "starting", "countdown", "cueing", "running", "finishing"].includes(phase) && (ready || fixture) && (!matScan || region) ? <SoloFramingReticle snapshot={shownFraming} width={viewport.width} height={viewport.height} /> : null}
    <View style={[styles.chrome, { paddingTop: insets.top + 12, paddingBottom: Math.max(insets.bottom, 16) }]} pointerEvents="box-none">
      <View style={styles.header}>
        <PressScale accessibilityRole="button" accessibilityLabel="Close camera" onPress={requestClose} style={styles.iconButton}><XIcon size={22} color="white" /></PressScale>
        <Text style={styles.gameTitle} numberOfLines={1}>{game.title}</Text>{zoom.available && phase === "setup" ? <GameZoomButton zoom={zoom} disabled={snapshot.capturePending || scanBusy} style={styles.iconButton} />
          : <View style={styles.headerSpacer} />}
      </View>
      {fixture ? <Text style={extra.fixture}>Development fixture · no camera or record</Text> : null}
      {phase === "running" ? <View style={[styles.liveInstructions, compact && styles.instructionCompact]} pointerEvents="none">
        <View style={styles.timerPill} accessible accessibilityLabel="Recording. Time remaining" accessibilityValue={{ text: `${remaining} seconds` }}>
          <View style={styles.recordingDot} /><Text style={[styles.timer, remaining <= 3 && styles.timerEnding]}>{formatGameTime(remaining)}</Text>
        </View>
        {id === "red-light-green-light" ? <View style={styles.lightLabel}><View style={[styles.lightIndicator, { backgroundColor: light === "green" ? "#A8D9AE" : "#F6AAA3" }]} /><Text style={styles.lightName}>{light === "green" ? "Green light" : "Red light"}</Text></View> : null}
        <Text style={[styles.command, compact && styles.commandCompact]}>{cue}</Text>
        {id === "trick-combo" ? <View style={extra.sequence}>
          {shownTricks.map((value, index) => <View key={index} style={extra.sequenceItem}>
            <Text style={extra.sequenceIndex}>{index + 1}</Text>
            <Text style={extra.sequenceText}>{trickName(value)}</Text>
          </View>)}
        </View> : null}
      </View> : phase === "setup" && id === "trick-combo" && (ready || fixture) ? <View style={[styles.setupInstruction, compact && styles.instructionCompact]} pointerEvents="none">
        <Text style={styles.instructionTitle}>Choose three tricks in order</Text>
      </View> : null}
      <View style={styles.openFrame} pointerEvents="none" />
      <View style={[styles.controls, compact && styles.controlsCompact]} onLayout={({ nativeEvent: { layout } }) => setControlsHeight(layout.height)}>
        {(phase === "setup" || isActive) && (ready || fixture) ? <SoloFramingFeedback snapshot={shownFraming}
          onReset={phase === "setup" && !fixture && soloTrackingAvailable ? framing.reset : undefined} /> : null}
        {phase === "setup" ? <>
          {id === "trick-combo" ? <GamePosePicker poses={TRICKS} selection={tricks} count={3}
            title="Choose three tricks" onConfirm={setTricks} /> : null}
          {setupNotice ? <Text style={extra.help}>{setupNotice}</Text> : null}
          <GameButton label={scanBusy ? "Scanning target…" : snapshot.capturePending ? "Finishing previous recording…" : "Start round"} disabled={!!fixture || scanBusy || snapshot.capturePending || !ready || !supported || !scoped || !valid} onPress={start} />
        </> : ["starting", "countdown", "cueing"].includes(phase) ? <PressScale accessibilityRole="button" accessibilityLabel="Cancel countdown" onPress={round.reset} style={styles.secondaryButton}><Text style={styles.secondaryText}>Cancel</Text></PressScale>
          : phase === "running" ? <>
            <Text style={extra.help}>{id === "trick-combo" ? "Take each trick in order. Keep filming until the timer ends." : "Keep filming until the timer ends"}</Text>
            <Text style={extra.help}>Stopping discards this round</Text>
            <PressScale accessibilityRole="button" accessibilityLabel="Stop recording" accessibilityHint="Cancels this round and returns to the ready screen without saving." onPress={() => { if (!fixture) close(); }} style={styles.endButton}><StopIcon size={17} weight="fill" color={text.primary} /><Text style={styles.endText}>Stop recording</Text></PressScale>
          </> : phase === "interrupted" ? <GameButton label="Try again" onPress={round.reset} /> : null}
      </View>
    </View>
    {phase === "countdown" ? <View pointerEvents="none" style={styles.centerOverlay}><Text style={styles.go}>Ready…</Text><Text style={extra.readyCount}>{snapshot.countdown}</Text></View>
      : phase === "running" && elapsed < 1 ? <View pointerEvents="none" style={styles.centerOverlay}><Text style={styles.go}>Go!</Text></View>
        : ["starting", "cueing", "finishing"].includes(phase) ? <View pointerEvents="none" style={styles.centerOverlay} accessible accessibilityLabel={phase === "finishing" ? "Saving video" : "Preparing recording"} accessibilityState={{ busy: true }}><ActivityIndicator size="large" color={accent.primary} /></View>
          : phase === "interrupted" ? <View pointerEvents="none" style={styles.centerOverlay}><Text style={styles.centerTitle}>Round interrupted</Text><Text style={styles.centerHelp}>{snapshot.error ?? "Start again when you’re ready."}</Text></View> : null}
    <Modal visible={leaving} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={() => setLeaving(false)}>
      <View style={ui.scrim}><View style={ui.dialog} accessibilityViewIsModal><Text style={ui.sectionTitle}>Leave this round?</Text><Text style={ui.body}>This recording will be discarded.</Text>
        <GameButton label="Cancel" onPress={() => setLeaving(false)} /><GameButton secondary label="Leave round" onPress={() => { setLeaving(false); close(); }} />
      </View></View>
    </Modal>
  </View>;
}

const extra = StyleSheet.create({
  help: { ...type.supporting, color: "#EDF2E7", textAlign: "center" },
  readyCount: { ...type.sectionTitle, color: "#FFFFFF" },
  fixture: { ...type.caption, color: "#FFE3A3", textAlign: "center", marginTop: 12 },
  sequence: { flexDirection: "row", gap: 8, justifyContent: "center", flexWrap: "wrap" },
  sequenceItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.12)" },
  sequenceText: { ...type.caption, color: "#FFFFFF" },
  sequenceIndex: { ...type.caption, color: "#FFFFFF" },
});
