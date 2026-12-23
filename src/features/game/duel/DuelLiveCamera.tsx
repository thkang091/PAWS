import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { AppState, Linking, Platform, StyleSheet, Text, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { cacheDirectory, deleteAsync } from "expo-file-system/legacy";
import { PressScale } from "@/components/ui/PressScale";
import { accent, radius, space, text } from "@/constants/design";
import { wideZoomProps } from "../flow/gameCameraZoom";
import { createDuelCameraCapture, DuelCameraError, isDuelCameraCacheImage, type DuelLiveCameraHandle,
  type DuelLiveCameraProps } from "./duelLiveCameraTypes";

export type { DuelLiveCameraFrame, DuelLiveCameraHandle, DuelLiveCameraProps } from "./duelLiveCameraTypes";

/** Plain photo capture. All optional native Vision consumers remain disabled. */
const DuelLiveCamera = forwardRef<DuelLiveCameraHandle, DuelLiveCameraProps>(function DuelLiveCamera(
  { active, facing = "back", wide = false, onReadyChange, onError }, ref,
) {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [pictureSize, setPictureSize] = useState<string | undefined>(Platform.OS === "ios" ? "640x480" : undefined);
  const camera = useRef<CameraView>(null);
  const ready = useRef(false), epoch = useRef(0), alive = useRef(true);
  const callbacks = useRef({ onReadyChange, onError });
  callbacks.current = { onReadyChange, onError };
  const enabled = active && foreground && !!permission?.granted;
  const viewIdentity = useMemo(() => ({}), [enabled, facing, wide, retry, pictureSize]);
  const currentView = useRef(viewIdentity);
  currentView.current = viewIdentity;
  const state = useRef({ enabled, facing });
  state.current = { enabled, facing };
  const capture = useRef(createDuelCameraCapture(async () => {
    const instance = camera.current;
    if (!instance || !state.current.enabled || !ready.current) throw new Error("The camera is not ready");
    // Processing stays enabled to normalize orientation; an unrotated JPEG
    // with only EXIF orientation is not suitable for a visual game judge.
    const picture = await instance.takePictureAsync({ base64: true, quality: 0.55, exif: false,
      skipProcessing: false, shutterSound: false, imageType: "jpg" });
    try {
      if (!picture?.base64) throw new Error("The camera did not return an image");
      return { jpegBase64: picture.base64, width: picture.width, height: picture.height };
    } finally {
      if (picture?.uri && isDuelCameraCacheImage(picture.uri, cacheDirectory)) {
        void deleteAsync(picture.uri, { idempotent: true }).catch(() => {});
      }
    }
  })).current;

  const changeReady = useCallback((value: boolean) => {
    ready.current = value;
    capture.setReady(value);
    callbacks.current.onReadyChange(value);
  }, [capture]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; epoch.current++; changeReady(false); capture.cancel(); };
  }, [capture, changeReady]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", next => {
      const visible = next === "active";
      if (!visible) { epoch.current++; changeReady(false); }
      setForeground(visible);
      if (visible) void getPermission().catch(() => {});
    });
    return () => subscription.remove();
  }, [changeReady, getPermission]);

  useEffect(() => {
    epoch.current++;
    changeReady(false);
    setError(null);
    return () => { epoch.current++; changeReady(false); };
  }, [enabled, facing, wide, retry, pictureSize, changeReady]);

  useImperativeHandle(ref, () => ({
    async capture(signal) {
      try { return await capture.capture(signal); }
      catch (failure) {
        if (failure instanceof DuelCameraError && (failure.code === "timeout" || failure.code === "invalid_frame")) {
          cameraFailed(failure.message);
        }
        throw failure;
      }
    },
    cancel: capture.cancel,
  }), [capture, viewIdentity]);

  async function cameraReady() {
    const token = epoch.current, instance = camera.current;
    if (!state.current.enabled || !instance || currentView.current !== viewIdentity) return;
    // Android camera sizes are device-specific. Choose a supported small image
    // and remount once before declaring readiness.
    if (Platform.OS === "android" && !pictureSize) {
      try {
        const sizes = await instance.getAvailablePictureSizesAsync();
        if (!alive.current || token !== epoch.current || instance !== camera.current || currentView.current !== viewIdentity) return;
        const choices = sizes.map(value => ({ value, dimensions: value.split("x").map(Number) }))
          .filter(item => item.dimensions.length === 2 && item.dimensions.every(Number.isFinite) &&
            Math.min(...item.dimensions) >= 240 && Math.max(...item.dimensions) <= 1280)
          .sort((a, b) => Math.abs(a.dimensions[0] * a.dimensions[1] - 640 * 480) -
            Math.abs(b.dimensions[0] * b.dimensions[1] - 640 * 480));
        if (!choices.length) throw new Error("A supported camera image size is unavailable");
        setPictureSize(choices[0].value);
        return;
      } catch (failure) { cameraFailed(failure instanceof Error ? failure.message : "Camera unavailable"); return; }
    }
    if (alive.current && token === epoch.current && instance === camera.current && currentView.current === viewIdentity) changeReady(true);
  }

  function cameraFailed(message: string) {
    if (!alive.current || currentView.current !== viewIdentity) return;
    changeReady(false);
    setError(message);
    callbacks.current.onError?.(message);
  }

  if (!active || !foreground) return <View style={styles.surface} />;
  if (!permission || !permission.granted || error) return <View style={styles.surface}>
    <View style={styles.notice}>
      <Text style={styles.title}>{error ? "Camera unavailable" : !permission ? "Checking camera access…" : "Allow camera access"}</Text>
      <Text style={styles.body}>{error || "Show your dog in the camera to play your turn"}</Text>
      {permission ? <PressScale accessibilityRole="button" style={styles.button} onPress={() => {
        if (error) { setError(null); setRetry(value => value + 1); }
        else if (permission.canAskAgain) void requestPermission().catch(() => cameraFailed("Camera permission could not be requested"));
        else void Linking.openSettings();
      }}><Text style={styles.buttonText}>{error ? "Retry camera" : permission.canAskAgain ? "Allow camera" : "Open settings"}</Text></PressScale> : null}
    </View>
  </View>;

  // Undocumented historical PAWS flags are passed explicitly as false as well
  // as relying on their native defaults. No barcode or target scanner is used.
  const noAnalysis = { pawsPoseEnabled: false, pawsTrackingEnabled: false,
    pawsTargetTrackingEnabled: false, pawsTrackingDuringRecording: false };
  return <CameraView ref={camera} key={`${facing}:${wide ? "wide" : "normal"}:${retry}:${pictureSize || "detect"}`} style={styles.surface}
    {...noAnalysis} {...wideZoomProps(wide)} mode="picture" facing={facing} active={enabled} mute mirror={false}
    flash="off" enableTorch={false} animateShutter={false} pictureSize={pictureSize}
    onCameraReady={() => void cameraReady()} onMountError={event => cameraFailed(event.message)} />;
});

export default DuelLiveCamera;

const styles = StyleSheet.create({
  surface: { ...StyleSheet.absoluteFill, backgroundColor: "#171C18", justifyContent: "center" },
  notice: { alignItems: "center", gap: space.md, paddingHorizontal: space.xxl },
  title: { color: text.inverse, fontSize: 21, fontWeight: "600", textAlign: "center" },
  body: { color: "#D7DBD5", fontSize: 15, lineHeight: 22, textAlign: "center" },
  button: { backgroundColor: accent.primary, borderRadius: radius.control, paddingHorizontal: 24, paddingVertical: 14 },
  buttonText: { color: text.primary, fontSize: 16, fontWeight: "600" },
});
