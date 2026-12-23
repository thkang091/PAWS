import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { requireOptionalNativeModule } from "expo-modules-core";
import { CameraIcon, CameraSlashIcon } from "phosphor-react-native";
import { wideZoomProps } from "./gameCameraZoom";
import { PressScale } from "@/components/ui/PressScale";
import { accent, layout, radius, scene, space, text } from "@/constants/design";
import type { RecordingClock } from "./longestHoldCapture";
import { createSoloCameraPreparation, type SoloCameraPreparation } from "./soloCameraPreparation";
import { validMatBox, validMatScanResult, type MatScanRequest, type MatScanResult } from "./soloMatOutline";
import { validLiveTargetScanRequest, validTargetScanResult, type LiveTargetScanRequest, type TargetScanResult } from "./soloTargetGeometry";

export type SoloCameraSurfaceProps = {
  active: boolean;
  onReadyChange: (ready: boolean) => void;
  facing: "back" | "front";
  trackingEnabled?: boolean;
  trackingResetToken?: number;
  onTrackingUpdate?: (event: unknown) => void;
  poseEnabled?: boolean;
  onPoseUpdate?: (event: unknown) => void;
  onRecordingStarted?: (event: unknown) => void;
  fixedTarget?: boolean;
  wide?: boolean;
  targetTrackingEnabled?: boolean;
  targetSeed?: string | null;
  onTargetTrackingUpdate?: (event: unknown) => void;
};

export const soloTargetTrackingAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsTargetTrackingVersion === 1; }
  catch { return false; }
})();

export const soloLiveTargetScanAvailable = (() => {
  if (!soloTargetTrackingAvailable) return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsTargetScanVersion === 1; }
  catch { return false; }
})();

/** Outlines the mat inside the player's box; false when the build has no outline model. */
export const soloMatScanAvailable = (() => {
  if (!soloTargetTrackingAvailable) return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsMatScanVersion === 1; }
  catch { return false; }
})();

// Live dog rectangles are optional framing assistance, independent of scoring.
export const soloTrackingAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsTrackingVersion === 1; }
  catch { return false; }
})();

export const soloHoldCameraAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsPoseVersion === 1; }
  catch { return false; }
})();

/** The native movie clock/start event are independent of pose-model availability.
 * Build 7/8 already include both APIs, before the explicit recording marker. */
export const soloRoundCameraAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try {
    const native = requireOptionalNativeModule("ExpoCamera");
    return native?.pawsRecordingVersion === 1 || native?.pawsFixedPreviewOrientationVersion === 1 || native?.pawsFocusVersion === 1;
  } catch { return false; }
})();

/** Fixed regions need a preview-aligned movie without activating pose analysis. */
export const soloFixedTargetCameraAvailable = (() => {
  if (!soloRoundCameraAvailable) return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsFixedRecordingOrientationVersion === 1; }
  catch { return false; }
})();

export const soloRecordingTrackingAvailable = (() => {
  if (!soloTrackingAvailable) return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsRecordingTrackingVersion === 1; }
  catch { return false; }
})();

const soloFocusDiagnosticsAvailable = (() => {
  if (Platform.OS !== "ios") return false;
  try { return requireOptionalNativeModule("ExpoCamera")?.pawsFocusVersion === 1; }
  catch { return false; }
})();

export type SoloCameraHandle = {
  record: (options: { maxDuration: number }) => Promise<{ uri: string }>;
  stop: () => void;
  markCue: () => Promise<RecordingClock>;
  scanTarget: (request: LiveTargetScanRequest) => Promise<TargetScanResult>;
  scanMat: (request: MatScanRequest) => Promise<MatScanResult>;
};

type PendingRecording = {
  id: number;
  camera: CameraView;
  stage: "preparing" | "recording";
  cancelled: boolean;
  preparation: SoloCameraPreparation | null;
  clockRequested: boolean;
  stopRetry: ReturnType<typeof setInterval> | null;
  stopDeadline: number | null;
};

function clearStopRetry(recording: PendingRecording | null) {
  if (recording?.stopRetry != null) clearInterval(recording.stopRetry);
  if (recording) recording.stopRetry = null;
}

const SoloCameraSurface = forwardRef<SoloCameraHandle, SoloCameraSurfaceProps>(function SoloCameraSurface({ active, onReadyChange, facing, wide = false, trackingEnabled = false, trackingResetToken = 0, onTrackingUpdate, poseEnabled = false, onPoseUpdate, onRecordingStarted, fixedTarget = false, targetTrackingEnabled = false, targetSeed = null, onTargetTrackingUpdate }, ref) {
  const [permission, requestPermission, getPermission] = useCameraPermissions({ get: false });
  const [microphone, requestMicrophone, getMicrophone] = useMicrophonePermissions({ get: false });
  const [mountError, setMountError] = useState<string | null>(null);
  const [requesting, setRequesting] = useState(false);
  const [checkingPermission, setCheckingPermission] = useState(true);
  const [ready, setReady] = useState(false);
  const [retry, setRetry] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [captureRequested, setCaptureRequested] = useState(0);
  const captureSequence = useRef(0);
  const mounted = useRef(true);
  const camera = useRef<CameraView>(null);
  const recording = useRef<PendingRecording | null>(null);
  const requestInFlight = useRef(false);
  const callback = useRef(onReadyChange);
  const lastReady = useRef<boolean | null>(null);
  // A lens change opens a fresh camera, so nothing followed in the old view carries over.
  const previewKey = `${facing}:${wide ? "wide" : "normal"}:${retry}`;
  const granted = !!permission?.granted && !!microphone?.granted;
  // Pose is optional. Plain recording never prepares or waits for a pose frame.
  // New native builds can keep the existing rectangle output attached to video.
  const effectivePose = poseEnabled && (!trackingEnabled || captureRequested !== 0);
  const effectiveTracking = trackingEnabled && !effectivePose && (captureRequested === 0 || soloRecordingTrackingAvailable);
  const current = useRef({ active: active && foreground && !checkingPermission, granted, previewKey, ready, trackingEnabled, poseEnabled, effectivePose, effectiveTracking, fixedTarget, targetTrackingEnabled });
  callback.current = onReadyChange;
  current.current = { active: active && foreground && !checkingPermission, granted, previewKey, ready, trackingEnabled, poseEnabled, effectivePose, effectiveTracking, fixedTarget, targetTrackingEnabled };

  const reportReady = useCallback((value: boolean) => {
    current.current.ready = value;
    if (lastReady.current === value) return;
    lastReady.current = value;
    callback.current(value);
  }, []);

  const stop = useCallback(() => {
    const pending = recording.current;
    if (!pending) return;
    pending.cancelled = true;
    if (pending.stage === "preparing") {
      pending.preparation?.cancel();
      return;
    }
    const attemptStop = () => {
      try { pending.camera.stopRecording(); } catch {
        // A camera that was already unmounted rejects its pending recording itself.
      }
    };
    attemptStop();
    if (!mounted.current || pending.stopRetry !== null) return;
    const deadline = pending.stopDeadline ?? performance.now() + 10_000;
    pending.stopDeadline = deadline;
    if (performance.now() >= deadline) return;
    // iOS prepares its recording asynchronously without exposing a started event.
    // Retain an early stop request until this exact recording has finished.
    pending.stopRetry = setInterval(() => {
      if (!mounted.current || recording.current !== pending || performance.now() >= deadline) {
        clearStopRetry(pending);
        return;
      }
      attemptStop();
    }, 200);
  }, []);

  useImperativeHandle(ref, () => ({
    async record({ maxDuration }) {
      const instance = camera.current;
      if (!mounted.current || !current.current.active || !current.current.granted || !current.current.ready || !instance) {
        throw new Error("Camera is not ready. Try again.");
      }
      if (current.current.fixedTarget && !soloFixedTargetCameraAvailable) {
        throw new Error("Target games need the updated PAWS iPhone app to match the camera view and recording.");
      }
      if (current.current.poseEnabled && !soloHoldCameraAvailable) throw new Error("The pose camera is unavailable in this build.");
      if (!Number.isFinite(maxDuration) || maxDuration <= 0) throw new Error("Invalid recording duration.");
      if (recording.current?.camera === instance) throw new Error("A recording is already in progress.");
      // A new native camera can retry even if a retired view never settles its promise.
      if (recording.current) {
        stop();
        clearStopRetry(recording.current);
      }
      const pending: PendingRecording = { id: ++captureSequence.current, camera: instance,
        stage: current.current.poseEnabled ? "preparing" : "recording", cancelled: false,
        preparation: current.current.poseEnabled ? createSoloCameraPreparation() : null,
        clockRequested: false, stopRetry: null, stopDeadline: null };
      recording.current = pending;
      setCaptureRequested(pending.id);
      try {
        if (pending.preparation) {
          await pending.preparation.promise;
          pending.preparation.assertReady();
          if (pending.cancelled || recording.current !== pending || camera.current !== instance || !mounted.current ||
              !current.current.active || !current.current.ready || !current.current.granted || !current.current.effectivePose) {
            throw new Error("Camera preparation was cancelled.");
          }
        }
        pending.stage = "recording";
        const clip = await instance.recordAsync({ maxDuration, ...(Platform.OS === "ios" ? { codec: "avc1" as const } : {}) });
        if (!clip?.uri?.trim()) throw new Error("No video was recorded. Try again.");
        return { uri: clip.uri };
      } finally {
        clearStopRetry(pending);
        if (recording.current === pending) {
          recording.current = null;
          if (mounted.current) setCaptureRequested(0);
        }
      }
    },
    stop,
    async scanTarget(request) {
      const instance = camera.current as (CameraView & { scanPawsTarget?: (request: LiveTargetScanRequest) => Promise<unknown> }) | null;
      const key = current.current.previewKey;
      if (!soloLiveTargetScanAvailable || !mounted.current || !current.current.active || !current.current.granted ||
          !current.current.ready || !current.current.targetTrackingEnabled || recording.current || !instance?.scanPawsTarget ||
          !validLiveTargetScanRequest(request)) {
        throw new Error("The live target scan is unavailable.");
      }
      const result = await instance.scanPawsTarget(request);
      if (!mounted.current || !current.current.active || !current.current.ready || !current.current.targetTrackingEnabled ||
          current.current.previewKey !== key || camera.current !== instance || recording.current) {
        throw new Error("The camera changed during the target scan.");
      }
      if (!validTargetScanResult(result) || result.version !== 2 || result.requestId !== request.requestId || result.frameId < request.frameId) {
        throw new Error("The live target scan did not return a matching frame.");
      }
      return result;
    },
    async scanMat({ requestId, box }) {
      const instance = camera.current as (CameraView & {
        scanPawsMat?: (request: { requestId: string; box: [number, number, number, number] }) => Promise<unknown> }) | null;
      const key = current.current.previewKey;
      const usable = () => mounted.current && current.current.active && current.current.granted && current.current.ready &&
        current.current.targetTrackingEnabled && !recording.current;
      if (!soloMatScanAvailable || !usable() || !instance?.scanPawsMat || !requestId || !validMatBox(box)) {
        throw new Error("The mat outline is unavailable.");
      }
      const result = await instance.scanPawsMat({ requestId, box: [box.x, box.y, Math.min(1, box.x + box.width), Math.min(1, box.y + box.height)] });
      if (!usable() || current.current.previewKey !== key || camera.current !== instance) throw new Error("The camera changed during the mat scan.");
      if (!validMatScanResult(result) || result.requestId !== requestId) throw new Error("The mat outline did not match its request.");
      return result;
    },
    async markCue() {
      const instance = camera.current as (CameraView & { getPawsRecordingTime?: () => Promise<RecordingClock> }) | null;
      if (!soloRoundCameraAvailable || !mounted.current || !current.current.active || !current.current.ready ||
          !recording.current || recording.current.stage !== "recording" || recording.current.camera !== instance || !instance?.getPawsRecordingTime) {
        throw new Error("The recording clock is unavailable in this build.");
      }
      return instance.getPawsRecordingTime();
    },
  }), [stop]);

  // Runs after the render that commits tracking=false / pose=true. Sampling the
  // native host clock here gives a barrier for fresh pose events; no guessed JS
  // delay is treated as evidence that the capture output has been attached.
  useEffect(() => {
    const pending = recording.current;
    if (!captureRequested || !pending || pending.id !== captureRequested || pending.stage !== "preparing") return;
    if (!current.current.active || !current.current.ready || !current.current.granted || !effectivePose || camera.current !== pending.camera) {
      pending.preparation?.cancel("Camera changed during preparation.");
      return;
    }
    if (pending.clockRequested) return;
    pending.clockRequested = true;
    const instance = pending.camera as CameraView & { getPawsRecordingTime?: () => Promise<RecordingClock> };
    if (!instance.getPawsRecordingTime) { pending.preparation?.cancel("The camera preparation clock is unavailable."); return; }
    void instance.getPawsRecordingTime().then(clock => {
      if (recording.current === pending && !pending.cancelled) pending.preparation?.setClock(clock);
    }, () => pending.preparation?.cancel("The camera preparation clock failed. Try again."));
  }, [captureRequested, effectivePose, active, foreground, granted, ready, previewKey]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      stop();
      clearStopRetry(recording.current);
      reportReady(false);
    };
  }, [reportReady, stop]);

  useEffect(() => {
    if (!active || !foreground) stop();
  }, [active, foreground, stop]);

  // Development-only device telemetry: verify the hardware mode, not just the
  // requested React prop. No frames, identifiers, or dog data are logged.
  useEffect(() => {
    if (!__DEV__ || !soloFocusDiagnosticsAvailable || !active || !foreground || !ready) return;
    const instance = camera.current as (CameraView & { getPawsFocusStatus?: () => Promise<{
      version: number; available: boolean;
      requestedMode: string; actualMode: string | null; isAdjustingFocus: boolean;
      lensPosition: number | null; deviceType: string | null; supportsContinuous: boolean; zoomFactor?: number;
    }> }) | null;
    if (!instance?.getPawsFocusStatus) return;
    let cancelled = false;
    let pending = false;
    let last = "";
    const sample = async () => {
      if (cancelled || pending || camera.current !== instance) return;
      pending = true;
      try {
        const status = await instance.getPawsFocusStatus!();
        if (cancelled || camera.current !== instance) return;
        const safe = { version: status.version, available: status.available,
          requestedMode: status.requestedMode, actualMode: status.actualMode,
          isAdjustingFocus: status.isAdjustingFocus, lensPosition: status.lensPosition,
          deviceType: status.deviceType, supportsContinuous: status.supportsContinuous, zoomFactor: status.zoomFactor };
        const value = JSON.stringify(safe);
        if (value !== last) { last = value; console.info("[PAWS camera focus]", safe); }
      } catch { /* Diagnostics must not block camera use in an older build. */ }
      finally { pending = false; }
    };
    void sample();
    const timer = setInterval(() => void sample(), 2000);
    const deadline = setTimeout(() => clearInterval(timer), 30000);
    return () => { cancelled = true; clearInterval(timer); clearTimeout(deadline); };
  }, [active, foreground, ready, previewKey]);

  useEffect(() => {
    setReady(false);
    reportReady(false);
  }, [active, foreground, granted, previewKey, reportReady]);

  useEffect(() => {
    // Keep listening while the parent pauses the surface for app backgrounding.
    const subscription = AppState.addEventListener("change", (state) => {
      const isForeground = state === "active";
      setForeground(isForeground);
      if (!isForeground) {
        current.current.active = false;
        stop();
        reportReady(false);
        setReady(false);
      }
    });
    return () => subscription.remove();
  }, [reportReady, stop]);

  useEffect(() => {
    let cancelled = false;
    reportReady(false);
    setReady(false);
    if (!active || !foreground) {
      setCheckingPermission(false);
      return;
    }

    // Reading status never prompts. This also runs after returning from Settings,
    // even if the parent toggled active while our AppState event was in flight.
    setCheckingPermission(true);
    setMountError(null);
    void Promise.all([getPermission(), getMicrophone()]).then(() => {
      if (!cancelled) setRetry((value) => value + 1);
    }).catch(() => {
      if (!cancelled) setMountError("Access could not be checked. Try again.");
    }).finally(() => {
      if (!cancelled) setCheckingPermission(false);
    });
    return () => { cancelled = true; };
  }, [active, foreground, getPermission, getMicrophone, reportReady]);

  const canPreview = active && foreground && !checkingPermission && granted && !mountError;
  useEffect(() => {
    if (!canPreview || ready) return;
    const timer = setTimeout(() => {
      setMountError("The camera did not open. Try again.");
      reportReady(false);
    }, 12000);
    return () => clearTimeout(timer);
  }, [canPreview, ready, previewKey, reportReady]);

  const retryCamera = async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    reportReady(false);
    setRequesting(true);
    setMountError(null);
    try {
      await Promise.all([getPermission(), getMicrophone()]);
      if (mounted.current) setRetry((value) => value + 1);
    } catch {
      if (mounted.current) setMountError("Access could not be checked. Try again.");
    } finally {
      requestInFlight.current = false;
      if (mounted.current) setRequesting(false);
    }
  };

  const allowRecording = async () => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setRequesting(true);
    setMountError(null);
    try {
      const cameraPermission = permission?.granted ? permission : await requestPermission();
      if (mounted.current && cameraPermission.granted && !microphone?.granted) await requestMicrophone();
    } catch {
      if (mounted.current) setMountError("Access could not be requested. Try again.");
    } finally {
      requestInFlight.current = false;
      if (mounted.current) setRequesting(false);
    }
  };

  const openSettings = async () => {
    try {
      await Linking.openSettings();
    } catch {
      if (mounted.current) setMountError("Allow camera and microphone access in your phone settings.");
    }
  };

  const blocked = (permission && !permission.granted && !permission.canAskAgain) ||
    (microphone && !microphone.granted && !microphone.canAskAgain);
  const checking = checkingPermission || !permission || !microphone;
  const title = mountError ? "Camera unavailable" : checking ? "Checking access…" : !permission.granted ? "Allow camera access" : !microphone.granted ? "Allow microphone access" : "Opening camera…";
  const description = mountError ?? (!checking && !granted ? "Camera and microphone access is needed to record." : null);

  const trackingProps = soloTrackingAvailable ? {
    pawsTrackingEnabled: effectiveTracking && canPreview,
    pawsTrackingResetToken: trackingResetToken,
    ...(soloRecordingTrackingAvailable ? { pawsTrackingDuringRecording: !effectivePose && canPreview } : {}),
    onPawsTrackingUpdate: (event: unknown) => {
      if (!mounted.current || !current.current.active || !current.current.effectiveTracking || current.current.previewKey !== previewKey) return;
      onTrackingUpdate?.(event);
    },
  } : {};

  const poseProps = soloHoldCameraAvailable ? {
    pawsPoseEnabled: effectivePose && canPreview,
    onPawsPoseUpdate: (event: unknown) => {
      if (!mounted.current || !current.current.active || !current.current.effectivePose || current.current.previewKey !== previewKey) return;
      const pending = recording.current;
      if (pending?.stage === "preparing" && pending.camera === camera.current && !pending.cancelled) pending.preparation?.receive(event);
      onPoseUpdate?.(event);
    },
  } : {};

  const recordingProps = soloRoundCameraAvailable ? {
    ...(soloFixedTargetCameraAvailable ? { pawsFixedRecordingOrientation: fixedTarget } : {}),
    onPawsRecordingStarted: (event: unknown) => {
      const pending = recording.current;
      if (!mounted.current || !current.current.active || !pending || pending.cancelled ||
          pending.camera !== camera.current || pending.stage !== "recording" || current.current.previewKey !== previewKey) return;
      onRecordingStarted?.(event);
    },
  } : {};

  // The target shares the native preview stream and stays attached during movie
  // capture. It is guidance only and never changes the game clock or verdict.
  const targetProps = soloTargetTrackingAvailable ? {
    pawsTargetTrackingEnabled: targetTrackingEnabled && canPreview && !effectivePose && facing === "back",
    pawsTargetSeed: targetSeed,
    onPawsTargetUpdate: (event: unknown) => {
      if (!mounted.current || !current.current.active || current.current.previewKey !== previewKey || !current.current.targetTrackingEnabled) return;
      onTargetTrackingUpdate?.(event);
    },
  } : {};

  return <View style={styles.surface}>
    {/* Expo iOS: "off" is continuous autofocus; "on" focuses once, then locks. */}
    {canPreview ? <CameraView ref={camera} key={previewKey} {...trackingProps} {...poseProps} {...recordingProps} {...targetProps} {...wideZoomProps(wide)} style={StyleSheet.absoluteFill} facing={facing} active={active} mode="video" videoQuality="720p" videoBitrate={2_500_000} videoStabilizationMode={fixedTarget ? "off" : "auto"} mute={false} autofocus="off"
      onCameraReady={() => {
        if (!mounted.current || !current.current.active || !current.current.granted || current.current.previewKey !== previewKey) return;
        setReady(true);
        reportReady(true);
      }}
      onMountError={() => {
        if (!mounted.current || !current.current.active || current.current.previewKey !== previewKey) return;
        setReady(false);
        reportReady(false);
        setMountError("Close other camera apps and try again.");
      }} /> : null}
    {active && (!canPreview || !ready) ? <View style={styles.fallback} pointerEvents="box-none">
      <View style={styles.message}>
        {mountError ? <CameraSlashIcon size={30} color={text.inverse} /> : <CameraIcon size={30} color={text.inverse} />}
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {description ? <Text style={styles.description}>{description}</Text> : null}
        {active && !checking && !granted ? <PressScale
          accessibilityRole="button" accessibilityState={{ disabled: requesting }} disabled={requesting}
          onPress={() => void (blocked ? openSettings() : allowRecording())} style={[styles.button, requesting && styles.disabled]}>
          <Text style={styles.buttonText}>{requesting ? "Opening…" : blocked ? "Open settings" : "Allow access"}</Text>
        </PressScale> : null}
        {active && mountError ? <PressScale accessibilityRole="button" accessibilityState={{ disabled: requesting }} disabled={requesting}
          onPress={() => void retryCamera()} style={styles.retry}>
          <Text style={styles.retryText}>{requesting ? "Checking…" : "Try again"}</Text>
        </PressScale> : null}
      </View>
    </View> : null}
  </View>;
});

export default SoloCameraSurface;

const styles = StyleSheet.create({
  surface: { ...StyleSheet.absoluteFill, backgroundColor: scene.hair },
  fallback: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center", paddingHorizontal: space.section },
  message: { width: "100%", maxWidth: 300, alignItems: "center", gap: space.md, padding: space.xxl, borderRadius: radius.card, backgroundColor: "rgba(28,27,26,0.76)" },
  title: { color: text.inverse, fontSize: 20, lineHeight: 25, fontWeight: "600", textAlign: "center" },
  description: { color: "#E7E6DE", fontSize: 14, lineHeight: 21, textAlign: "center" },
  button: { minHeight: layout.controlHeight, width: "100%", backgroundColor: accent.deep, borderRadius: radius.pill, paddingHorizontal: space.xl, alignItems: "center", justifyContent: "center", marginTop: space.sm },
  buttonText: { color: text.primary, fontSize: 15, fontWeight: "700" },
  retry: { minHeight: layout.iconButton, paddingHorizontal: space.xl, alignItems: "center", justifyContent: "center" },
  retryText: { color: text.inverse, fontSize: 14, fontWeight: "600" },
  disabled: { opacity: 0.55 },
});
