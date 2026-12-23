import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayerStatus } from "expo-video";
import { FilmStripIcon } from "phosphor-react-native";
import { accent, radius, space, text, type } from "@/constants/design";
import { GameButton, ui } from "./GameFlowUI";
import { formatGameTime } from "./gameFlow";

export type SoloPlayVideoState = { ready: boolean; durationMs: number };

/** Playback reads the local file. Duration is never inferred from round metadata. */
export function SoloPlayVideo({ uri, startMs = 0, busy = false, sourceLabel = "On this device", onState }: {
  uri: string; startMs?: number; busy?: boolean; sourceLabel?: string; onState?: (state: SoloPlayVideoState) => void;
}) {
  const player = useVideoPlayer(uri, value => {
    value.loop = false;
    value.allowsExternalPlayback = false;
  });
  const [status, setStatus] = useState<VideoPlayerStatus>(player.status);
  const [durationMs, setDurationMs] = useState(0);
  const [timedOut, setTimedOut] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const focused = useRef(false);
  const generation = useRef(0);
  const loading = useRef(false);
  const initiallyPositioned = useRef(false);
  const pause = useCallback(() => { try { player.pause(); } catch { /* Already released. */ } }, [player]);
  const readDuration = useCallback(() => {
    if (Number.isFinite(player.duration) && player.duration > 0) setDurationMs(player.duration * 1000);
  }, [player]);

  useEffect(() => {
    setStatus(player.status);
    readDuration();
    const statusListener = player.addListener("statusChange", event => {
      setStatus(event.status);
      if (event.status === "readyToPlay") readDuration();
    });
    const sourceListener = player.addListener("sourceLoad", event => {
      if (Number.isFinite(event.duration) && event.duration > 0) setDurationMs(event.duration * 1000);
    });
    return () => { statusListener.remove(); sourceListener.remove(); };
  }, [player, readDuration]);
  useEffect(() => {
    if (status === "readyToPlay" && durationMs > 0) { setTimedOut(false); return; }
    if (status === "error") return;
    const timer = setTimeout(() => setTimedOut(true), 15000);
    return () => clearTimeout(timer);
  }, [status, durationMs, reloadKey]);
  useEffect(() => {
    onState?.({ ready: status === "readyToPlay" && !timedOut && durationMs > 0, durationMs });
  }, [status, timedOut, durationMs, onState]);
  useEffect(() => {
    if (initiallyPositioned.current || status !== "readyToPlay" || durationMs <= 0) return;
    initiallyPositioned.current = true;
    // Open at the round's cue; the original pre-roll remains available to rewind.
    if (Number.isFinite(startMs) && startMs > 0 && startMs < durationMs) {
      try { player.currentTime = startMs / 1000; } catch { /* Playback can still begin from the file's start. */ }
    }
  }, [player, status, durationMs, startMs]);
  useEffect(() => { if (busy) pause(); }, [busy, pause]);
  useFocusEffect(useCallback(() => {
    focused.current = true;
    const appState = AppState.addEventListener("change", state => { if (state !== "active") pause(); });
    return () => { focused.current = false; generation.current++; pause(); appState.remove(); };
  }, [pause]));

  const reload = async () => {
    if (busy || !focused.current || loading.current) return;
    const operation = ++generation.current;
    loading.current = true;
    initiallyPositioned.current = false;
    setTimedOut(false); setStatus("loading"); setDurationMs(0); setReloadKey(value => value + 1);
    try {
      await player.replaceAsync(uri);
      if (focused.current && generation.current === operation) { setStatus(player.status); readDuration(); }
    } catch {
      if (focused.current && generation.current === operation) setStatus("error");
    } finally { loading.current = false; }
  };
  const failed = status === "error" || timedOut;
  return <View style={styles.clip}>
    <View style={styles.frame}>
      <VideoView player={player} style={styles.video} contentFit="contain" nativeControls={!busy}
        fullscreenOptions={{ enable: false }} allowsPictureInPicture={false} />
      {failed ? <View style={styles.message}>
        <FilmStripIcon size={25} color={text.inverse} />
        <Text style={styles.messageText}>Video unavailable</Text>
        <GameButton secondary label="Reload video" disabled={busy} onPress={reload} />
      </View> : status !== "readyToPlay" || durationMs <= 0 ? <View style={styles.message} pointerEvents="none">
        <ActivityIndicator color={accent.primary} accessibilityLabel="Loading video" />
      </View> : null}
    </View>
    <View style={styles.meta}>
      <Text style={ui.small}>{durationMs > 0 ? `Video ${formatGameTime(durationMs / 1000)}` : "Your recorded video"}</Text>
      <Text style={ui.small}>{sourceLabel}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  clip: { gap: space.sm },
  frame: { width: "100%", height: 280, borderRadius: radius.card, backgroundColor: "#0E0E0D", overflow: "hidden" },
  video: { width: "100%", height: "100%" },
  message: { ...StyleSheet.absoluteFill, gap: space.md, alignItems: "center", justifyContent: "center", padding: space.xl, backgroundColor: "#0E0E0D" },
  messageText: { ...type.supporting, color: text.inverse, textAlign: "center" },
  meta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, flexWrap: "wrap" },
});
