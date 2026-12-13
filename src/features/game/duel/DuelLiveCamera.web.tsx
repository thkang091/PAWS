import { createElement, forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressScale } from "@/components/ui/PressScale";
import { accent, radius, space, text } from "@/constants/design";
import { createDuelCameraCapture, type DuelLiveCameraHandle, type DuelLiveCameraProps } from "./duelLiveCameraTypes";

export type { DuelLiveCameraFrame, DuelLiveCameraHandle, DuelLiveCameraProps } from "./duelLiveCameraTypes";

/** Real browser camera for local device testing; no synthetic frames or audio. */
const DuelLiveCamera = forwardRef<DuelLiveCameraHandle, DuelLiveCameraProps>(function DuelLiveCamera(
  { active, facing = "back", onReadyChange, onError }, ref,
) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const lastCapturedMediaTime = useRef<number | null>(null);
  const lastPresented = useRef<{ mediaTime: number; at: number } | null>(null);
  const epoch = useRef(0);
  const [retry, setRetry] = useState(0), [error, setError] = useState<string | null>(null);
  const [visible, setVisible] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const callbacks = useRef({ onReadyChange, onError });
  callbacks.current = { onReadyChange, onError };
  const capture = useRef(createDuelCameraCapture(async () => {
    const element = video.current;
    if (!element || element.readyState < 2 || element.paused || !element.videoWidth || !element.videoHeight) {
      throw new Error("The camera is not ready");
    }
    const sample = lastPresented.current;
    const mediaTime = sample?.mediaTime ?? element.currentTime;
    if (mediaTime === lastCapturedMediaTime.current || sample && performance.now() - sample.at > 300) {
      throw new Error("The camera has not delivered a fresh frame");
    }
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 768 / Math.max(element.videoWidth, element.videoHeight));
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("The camera image could not be captured");
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.65);
    lastCapturedMediaTime.current = mediaTime;
    return { jpegBase64: data.slice(data.indexOf(",") + 1), width: canvas.width, height: canvas.height };
  })).current;

  useImperativeHandle(ref, () => ({ capture: signal => capture.capture(signal), cancel: capture.cancel }), [capture]);

  useEffect(() => {
    const update = () => {
      const current = document.visibilityState !== "hidden";
      if (!current) { capture.setReady(false); capture.cancel(); callbacks.current.onReadyChange(false); }
      setVisible(current);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [capture]);

  useEffect(() => {
    const token = ++epoch.current;
    let local: MediaStream | null = null;
    let videoFrameCallback: number | null = null;
    let ownedVideo: HTMLVideoElement | null = null;
    lastCapturedMediaTime.current = null;
    lastPresented.current = null;
    capture.setReady(false);
    callbacks.current.onReadyChange(false);
    setError(null);
    const failed = (message: string) => {
      if (token !== epoch.current) return;
      capture.setReady(false);
      callbacks.current.onReadyChange(false);
      callbacks.current.onError?.(message);
      setError(message);
    };
    if (active && visible) {
      void (async () => {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Open this page over HTTPS to use the camera");
        const acquired = await navigator.mediaDevices.getUserMedia({ audio: false,
          video: { facingMode: { ideal: facing === "back" ? "environment" : "user" }, width: { ideal: 640 }, height: { ideal: 480 } } });
        if (token !== epoch.current) { acquired.getTracks().forEach(track => track.stop()); return; }
        local = acquired;
        stream.current = acquired;
        const element = video.current;
        if (!element) { acquired.getTracks().forEach(track => track.stop()); return; }
        ownedVideo = element;
        acquired.getVideoTracks().forEach(track => track.addEventListener("ended", () => failed("The camera stopped. Reconnect it to continue"), { once: true }));
        element.srcObject = acquired;
        if (typeof element.requestVideoFrameCallback === "function") {
          const watchFrame = (at: number, metadata: VideoFrameCallbackMetadata) => {
            if (token !== epoch.current) return;
            lastPresented.current = { mediaTime: metadata.mediaTime, at };
            videoFrameCallback = element.requestVideoFrameCallback(watchFrame);
          };
          videoFrameCallback = element.requestVideoFrameCallback(watchFrame);
        }
        await element.play();
        if (token === epoch.current && element.videoWidth > 0 && element.videoHeight > 0) {
          capture.setReady(true);
          callbacks.current.onReadyChange(true);
        }
      })().catch(failure => failed(failure instanceof Error ? failure.message : "Camera access was not allowed"));
    }
    return () => {
      epoch.current++;
      capture.setReady(false);
      capture.cancel();
      callbacks.current.onReadyChange(false);
      if (videoFrameCallback !== null) ownedVideo?.cancelVideoFrameCallback(videoFrameCallback);
      local?.getTracks().forEach(track => track.stop());
      if (stream.current === local) stream.current = null;
      if (video.current?.srcObject === local) video.current.srcObject = null;
    };
  }, [active, visible, facing, retry, capture]);

  return <View style={styles.surface}>
    {createElement("video", { ref: video, muted: true, autoPlay: true, playsInline: true, "aria-label": "Dog camera",
      style: { position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" } })}
    {error ? <View style={styles.notice}><Text style={styles.title}>Camera unavailable</Text><Text style={styles.body}>{error}</Text>
      <PressScale accessibilityRole="button" style={styles.button} onPress={() => setRetry(value => value + 1)}><Text style={styles.buttonText}>Retry camera</Text></PressScale>
    </View> : null}
  </View>;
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
