import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, BackHandler, Text, useWindowDimensions } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useIsFocused, usePreventRemove } from "expo-router/react-navigation";
import { setStatusBarStyle } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { getSupabaseClient } from "@/lib/supabase";
import { env } from "@/config/env";
import { GameButton, ui } from "../flow/GameFlowUI";
import { useGameCameraZoom } from "../flow/gameCameraZoom";
import { useNoSwipeBack } from "../flow/useNoSwipeBack";
import { PlayroomSheet } from "../flow/PlayroomSheet";
import { createDuelRequestId, DuelRoomApi } from "../flow/duelRoomApi";
import DuelLiveCamera from "./DuelLiveCamera";
import type { DuelLiveCameraHandle, DuelLiveCameraFrame } from "./duelLiveCameraTypes";
import { DuelLiveSocket, duelLiveError, type DuelLiveCommand } from "./duelLiveClient";
import { useDuelLive } from "./useDuelLive";
import { DuelLiveView } from "./DuelLiveView";
import { DuelLiveDevControls } from "./DuelLiveDevControls";

export function DuelLiveScreen() {
  const params = useLocalSearchParams<{ roomId?: string }>();
  const roomId = typeof params.roomId === "string" ? params.roomId : "";
  // The server separately authorizes this mode and locks it for the whole match.
  const mode = __DEV__ && process.env.EXPO_PUBLIC_DUEL_LIVE_MODE === "dev" ? "dev" : "ai";
  const flow = useDuelLive(roomId, mode);
  const s = flow.snapshot;
  const auth = useAuth(); const dog = useCurrentDog();
  const focused = useIsFocused(); const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [sheet, setSheet] = useState<"leave" | "dev" | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [allowedToLeave, setAllowedToLeave] = useState(false);
  const [facing, setFacing] = useState<"back" | "front">("back");
  const zoom = useGameCameraZoom(facing);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraGeneration, setCameraGeneration] = useState(0);
  const [streamGeneration, setStreamGeneration] = useState(0);
  const [streamReady, setStreamReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [captureFinished, setCaptureFinished] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const camera = useRef<DuelLiveCameraHandle>(null);
  const wasCameraReady = useRef(false);
  const socket = useRef<DuelLiveSocket | null>(null);
  const captureAbort = useRef<AbortController | null>(null);
  const verifyFlight = useRef(false);
  const exitCommitted = useRef(false); const resetPending = useRef(false);
  const me = s?.players.find(p => p.userId === flow.userId);
  const identityMatches = !!s && !auth.isLoading && auth.user?.id === flow.userId;
  const scopeMatches = identityMatches && !dog.isLoading && dog.data?.id === me?.dogId && dog.data?.ownerId === flow.userId;
  const active = focused && foreground && scopeMatches && !leaving && !allowedToLeave && !flow.terminal && sheet !== "leave";
  const mine = !!s && s.activeUserId === flow.userId;
  const latest = useRef({ flow, active, cameraReady, s }); latest.current = { flow, active, cameraReady, s };
  const turnId = s?.turnId;
  const matchId = s?.matchId;
  const aiActor = active && cameraReady && mine && s?.mode === "ai" && s.phase !== "complete";
  const onCameraReady = useCallback((ready: boolean) => {
    const lostCamera = wasCameraReady.current && !ready;
    wasCameraReady.current = ready; setCameraReady(ready);
    if (!lostCamera) return;
    const { flow: current, s: next } = latest.current;
    if (!next || next.mode !== "ai") return;
    if (next.activeUserId === current.userId && ["countdown", "playing"].includes(next.phase)) void current.command({ action: "interrupt" }, next.turnId);
    else if (next.players.find(p => p.userId === current.userId)?.ready) void current.command({ action: "cancel" }, next.turnId);
  }, []);

  useEffect(() => {
    const listener = AppState.addEventListener("change", status => setForeground(status === "active"));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    setCaptureFinished(false); setCapturing(false); verifyFlight.current = false;
    setSheet(current => current === "leave" ? current : null);
    return () => { captureAbort.current?.abort(); camera.current?.cancel(); };
  }, [turnId, flow.userId]);
  useEffect(() => {
    if (!active) { captureAbort.current?.abort(); camera.current?.cancel(); }
  }, [active]);

  useEffect(() => {
    setStreamReady(false); setMediaError(null);
    if (!aiActor || !turnId) return;
    let disposed = false;
    let outcomeReceived = false;
    let channel: DuelLiveSocket | null = null;
    void (async () => {
      const client = getSupabaseClient();
      const session = client ? (await client.auth.getSession()).data.session : null;
      if (disposed || session?.user.id !== flow.userId) return;
      channel = new DuelLiveSocket({ endpoint: flow.endpoint, accessToken: session.access_token, roomId, turnId,
        development: __DEV__,
        onEvent: event => {
          if (disposed) return;
          if (event.type === "ready") {
            const accepted = latest.current.flow.accept(event.snapshot, { matchId: matchId!, turnId });
            const current = latest.current;
            const sameScope = (event.snapshot as { matchId?: string }).matchId === matchId && current.s?.matchId === matchId && current.s?.turnId === turnId &&
              current.s.mode === "ai" && current.active && !current.flow.terminal && socket.current === channel;
            if (accepted || sameScope) { setStreamReady(true); setMediaError(null); }
          }
          else if (event.type === "snapshot") {
            const accepted = latest.current.flow.accept(event.snapshot, { matchId: matchId!, turnId });
            const next = event.snapshot as { turnId?: string; phase?: string };
            if (accepted && (next.turnId !== turnId || next.phase === "complete")) outcomeReceived = true;
          }
          else if (event.type === "frame_ack" && event.status === "accepted" && latest.current.s?.gameId === "pawrange") setCaptureFinished(true);
          else if (event.type === "error") setMediaError(duelLiveError(new Error(event.code)));
        },
        onClose: () => {
          if (disposed) return;
          if (outcomeReceived || latest.current.s?.turnId !== turnId || latest.current.s?.phase === "complete") return;
          setStreamReady(false); captureAbort.current?.abort(); camera.current?.cancel();
          setMediaError("The live check disconnected. Reconnect to continue.");
          void latest.current.flow.refresh();
        },
      });
      socket.current = channel; channel.connect();
    })().catch(() => { if (!disposed) setMediaError("Could not connect the live check. Try reconnecting."); });
    return () => { disposed = true; channel?.close(); if (socket.current === channel) socket.current = null; };
  }, [aiActor, turnId, matchId, roomId, flow.userId, flow.endpoint, streamGeneration]);

  const sendFrame = useCallback((channel: DuelLiveSocket, frame: DuelLiveCameraFrame, verificationId?: string | null) => {
    if (socket.current !== channel || !latest.current.active) return false;
    const time = latest.current.flow.frameTime(frame.capturedMonotonicMs, frame.timingUncertaintyMs);
    return channel.send({ seq: frame.frameSeq, ...time, jpegBase64: frame.jpegBase64, width: frame.width, height: frame.height }, verificationId);
  }, []);

  // Live games send fresh frames only while the current actor performs. Nothing is queued for replay.
  const continuous = aiActor && s?.gameId !== "pawrange" && ["countdown", "playing"].includes(s?.phase ?? "");
  useEffect(() => {
    if (!continuous || !streamReady || !cameraReady) return;
    const abort = new AbortController(); captureAbort.current = abort;
    let busy = false;
    const sample = async () => {
      if (busy || abort.signal.aborted || !socket.current?.available || !latest.current.active) return;
      const channel = socket.current;
      busy = true;
      try {
        const frame = await camera.current?.capture(abort.signal);
        if (frame && !abort.signal.aborted && latest.current.s?.turnId === turnId) sendFrame(channel, frame);
      } catch (error) {
        if (!abort.signal.aborted) {
          setMediaError(error instanceof Error ? error.message : "Camera capture failed");
          void latest.current.flow.command({ action: "interrupt" }, turnId);
        }
      } finally { busy = false; }
    };
    void sample(); const timer = setInterval(() => void sample(), 1100);
    return () => { abort.abort(); clearInterval(timer); camera.current?.cancel(); };
  }, [continuous, streamReady, cameraReady, turnId, sendFrame]);

  const verify = useCallback(async () => {
    const current = latest.current;
    if (verifyFlight.current || !current.active || current.flow.busy || current.s?.gameId !== "pawrange" || current.s.activeUserId !== current.flow.userId || !["preparing", "inconclusive", "interrupted"].includes(current.s.phase)) return;
    verifyFlight.current = true; setCapturing(true); setMediaError(null); setCaptureFinished(false);
    const id = current.s.turnId;
    const channel = socket.current;
    const abort = new AbortController(); captureAbort.current = abort;
    try {
      // Acquire the button-triggered scene before network latency can change it.
      const frame = current.s.mode === "ai" ? await camera.current?.capture(abort.signal) : null;
      if (current.s.mode === "ai" && !frame) throw new Error("Camera is not ready");
      if (abort.signal.aborted || latest.current.s?.turnId !== id) return;
      const next = await current.flow.command({ action: "verify", requestId: createDuelRequestId() }, id);
      if (!next || next.turnId !== id || next.phase !== "verifying") return;
      if (abort.signal.aborted || !latest.current.active) { await current.flow.command({ action: "interrupt" }, id); return; }
      if (next.mode === "dev") { setSheet("dev"); return; }
      if (!channel || !frame || !sendFrame(channel, frame, next.verificationId)) {
        await current.flow.command({ action: "interrupt" }, id);
        throw new Error("The photo could not be sent. Reconnect and verify again.");
      }
    } catch (error) {
      if (!abort.signal.aborted && captureAbort.current === abort) setMediaError(error instanceof Error ? error.message : "Could not capture the object");
    } finally { if (captureAbort.current === abort) { verifyFlight.current = false; setCapturing(false); } }
  }, [sendFrame]);

  const recordId = s?.lastResult?.imagePath ? s.lastResult.id : null;
  useEffect(() => {
    setImageUrl(null);
    if (!recordId || !env.isValid || !active) return;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 12000);
    void (async () => {
      const session = (await getSupabaseClient()?.auth.getSession())?.data.session;
      if (!session || session.user.id !== flow.userId || !env.isValid) return;
      const response = await fetch(flow.endpoint, { method: "POST", redirect: "error", signal: abort.signal,
        headers: { Authorization: `Bearer ${session.access_token}`, apikey: env.data.supabaseAnonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, mediaRecordId: recordId }),
      });
      const body = await response.json();
      if (response.ok && typeof body.url === "string" && body.url.startsWith(`${env.data.supabaseUrl}/storage/v1/`) && !abort.signal.aborted) setImageUrl(body.url);
    })().catch(() => {}).finally(() => clearTimeout(timer));
    return () => { abort.abort(); clearTimeout(timer); };
  }, [recordId, roomId, flow.userId, flow.endpoint, active]);

  const leave = useCallback(async () => {
    if (exitCommitted.current) return;
    exitCommitted.current = true; setLeaving(true); camera.current?.cancel(); socket.current?.close();
    let confirmed = false;
    try { const client = getSupabaseClient(); if (client && roomId && auth.user?.id) { await new DuelRoomApi(client).reset(roomId); confirmed = true; } } catch { /* The lobby retries an unconfirmed reset. */ }
    resetPending.current = !!roomId && !confirmed; setSheet(null); setAllowedToLeave(true);
  }, [roomId, auth.user?.id]);
  const requestBack = useCallback(() => {
    if (exitCommitted.current) return;
    if (!s || s.phase === "complete" || flow.terminal) void leave();
    else {
      setSheet("leave");
      if (s.activeUserId === flow.userId && ["countdown", "playing", "verifying"].includes(s.phase)) void flow.command({ action: "interrupt" }, s.turnId);
      else if (s.players.find(p => p.userId === flow.userId)?.ready) void flow.command({ action: "cancel" }, s.turnId);
    }
  }, [s, flow.terminal, flow.userId, flow.command, leave]);
  usePreventRemove(focused && !allowedToLeave, requestBack);
  // A swipe during your own turn would interrupt it.
  useNoSwipeBack(s?.phase !== "complete" && !flow.terminal);
  useFocusEffect(useCallback(() => {
    setStatusBarStyle("light");
    const back = BackHandler.addEventListener("hardwareBackPress", () => { requestBack(); return true; });
    return () => { back.remove(); setStatusBarStyle("dark"); };
  }, [requestBack]));
  useEffect(() => {
    if (allowedToLeave) router.dismissTo({ pathname: "/game/duel", params: { returnFromMatch: roomId, ...(resetPending.current ? { resetPending: "1" } : {}) } });
  }, [allowedToLeave, roomId]);
  const reconnect = () => { setMediaError(null); setCameraGeneration(n => n + 1); setStreamGeneration(n => n + 1); void flow.refresh(); };
  const command = (value: DuelLiveCommand) => {
    setMediaError(null);
    void flow.command(value).then(next => {
      // Canceling a countdown clears the server epoch while preserving the turn ID.
      if (next && value.action === "cancel" && next.activeUserId === flow.userId) setStreamGeneration(n => n + 1);
      if (next && ["prepare", "retry"].includes(value.action) && !latest.current.active) {
        void flow.command({ action: next.activeUserId === flow.userId && ["countdown", "playing"].includes(next.phase) ? "interrupt" : "cancel" }, next.turnId);
      }
    });
  };
  const error = flow.error ?? mediaError ?? (s && !auth.isLoading && !dog.isLoading && !scopeMatches ? "Use the same account and dog as your room" : null);
  return <>
    <DuelLiveView snapshot={s} userId={flow.userId} now={flow.serverNowMs} compact={height < 740 || width < 360}
      blocked={leaving || capturing || flow.busy || !flow.connected || !scopeMatches} cameraReady={cameraReady} streamReady={streamReady}
      error={error} terminal={flow.terminal} insetTop={insets.top} insetBottom={insets.bottom} imageUrl={imageUrl} captureFinished={captureFinished}
      camera={<DuelLiveCamera key={cameraGeneration} ref={camera} active={active && s?.phase !== "complete"} facing={facing} wide={zoom.wide} onReadyChange={onCameraReady} onError={setMediaError} />}
      onCommand={command} onVerify={() => void verify()} onLeave={requestBack} onRetryConnection={reconnect}
      zoom={{ ...zoom, toggle: () => { camera.current?.cancel(); zoom.toggle(); } }}
      onSwitchCamera={() => { camera.current?.cancel(); setFacing(value => value === "back" ? "front" : "back"); }} onDev={() => setSheet("dev")} />
    <PlayroomSheet visible={sheet === "leave"} title="Leave this game?" rise onClose={() => { if (!leaving) setSheet(null); }}>
      <Text style={ui.body}>Return both players to the room and choose another game together.</Text>
      <GameButton label="Cancel" disabled={leaving} onPress={() => setSheet(null)} />
      <GameButton label={leaving ? "Returning…" : "Leave game"} secondary disabled={leaving} onPress={() => void leave()} />
    </PlayroomSheet>
    {s?.mode === "dev" ? <PlayroomSheet visible={sheet === "dev"} title="Simulate an observation" rise onClose={() => setSheet(null)}>
      <DuelLiveDevControls snapshot={s} userId={flow.userId} busy={flow.busy} command={flow.command} />
    </PlayroomSheet> : null}
  </>;
}
