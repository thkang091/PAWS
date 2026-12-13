import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, Platform, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useIsFocused, usePreventRemove } from "expo-router/react-navigation";
import { setStatusBarStyle } from "expo-status-bar";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraIcon, CameraRotateIcon, XIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { useAuth } from "@/providers/AuthProvider";
import { useCurrentDog } from "@/hooks/useCurrentDog";
import { accent } from "@/constants/design";
import { getSupabaseClient } from "@/lib/supabase";
import { GameButton, ui } from "../flow/GameFlowUI";
import { PlayroomSheet } from "../flow/PlayroomSheet";
import { DuelRoomApi } from "../flow/duelRoomApi";
import SoloCameraSurface from "../flow/SoloCameraSurface";
import { findDuelGame } from "./duelFlow";
import { duelTurnClock, duelTurnCue, type DuelTurnSnapshot } from "./duelTurn";
import { useDuelTurn } from "./useDuelTurn";
import { TurnButton, TurnDevControls, TurnFinalResult, TurnResult, TurnScores, TurnSequence, TurnSetupForm, type PendingDuelDevResult } from "./DuelTurnPanels";
import { turnInk, turnMuted, turnStyles as s } from "./duelTurnStyles";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Sheet = "leave" | "setup" | "dev" | null;

function turnInstruction(snapshot: DuelTurnSnapshot) {
  const mine = snapshot.activeUserId === snapshot.meUserId;
  const active = snapshot.players.find(player => player.userId === snapshot.activeUserId)?.name ?? "Your friend";
  const next = snapshot.players.find(player => player.userId === snapshot.nextUserId)?.name ?? "your friend";
  switch (snapshot.phase) {
    case "setup": return {
      owner: "How to play",
      cue: snapshot.gameId === "one-more" ? "Add a move each round" : snapshot.gameId === "just-right" ? "Release on time" : "Bring each toy back",
      detail: snapshot.gameId === "one-more" ? "Take turns repeating the same sequence"
        : snapshot.gameId === "just-right" ? "Take turns. Hold the pose, then release at the target time."
          : "Share 3 toys and a return area. Smallest to largest.",
    };
    case "handoff": return { owner: null, cue: mine ? duelTurnCue(snapshot) : `Watch ${active}`,
      detail: mine ? "Position your dog, then start your turn" : snapshot.nextUserId === snapshot.meUserId ? snapshot.turnNumber % 2 === 1 ? "You play the same challenge next" : "Your turn follows" : "Their turn starts when they’re ready" };
    case "countdown": return { owner: null, cue: "Get ready", detail: mine ? "Start on the cue" : `Watch ${active}` };
    case "playing": return { owner: null, cue: mine ? duelTurnCue(snapshot) : `Watch ${active}`,
      detail: mine ? snapshot.gameId === "just-right" ? "Release the pose when the time feels right" : snapshot.gameId === "one-more" ? "Complete the moves in order" : "Return the toy to your shared area"
        : `Their challenge: ${duelTurnCue(snapshot)}` };
    case "awaiting_result": return { owner: null, cue: mine ? "How did the turn go?" : `${active} is finishing`,
      detail: mine ? "Set a dev result to test the handoff" : "Your friend is setting the test result" };
    case "turn_result": return { owner: "Turn complete", cue: snapshot.nextUserId ? mine ? `Over to ${next}` : "Your turn is next" : "Last turn finished",
      detail: mine ? snapshot.nextUserId ? "Pass the turn when you’re both ready" : "See the final simulated score" : snapshot.nextUserId ? `Waiting for ${active} to pass the turn` : `Waiting for ${active} to show the results` };
    case "complete": return { owner: null, cue: "Game complete", detail: "Both players have finished" };
    case "interrupted": return { owner: "Turn paused", cue: mine ? "Try this turn again" : `Waiting for ${active}`,
      detail: mine ? "Restart when you’re ready. No result was added for this attempt." : "Your friend can restart when they’re ready" };
  }
}

export function DuelTurnScreen() {
  const params = useLocalSearchParams<{ roomId?: string }>();
  const roomId = typeof params.roomId === "string" && uuid.test(params.roomId) ? params.roomId : "";
  const flow = useDuelTurn(roomId);
  const snapshot = flow.snapshot;
  const auth = useAuth();
  const dog = useCurrentDog();
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { height, width } = useWindowDimensions();
  const compact = height < 740 || width < 360;
  const [foreground, setForeground] = useState(AppState.currentState === "active");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [allowedToLeave, setAllowedToLeave] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [facing, setFacing] = useState<"front" | "back">("back");
  const [cameraReady, setCameraReady] = useState(false);
  const exitCommitted = useRef(false);
  const exitResetPending = useRef(false);
  const pendingResult = useRef<PendingDuelDevResult | null>(null);
  const me = snapshot?.players.find(player => player.userId === snapshot.meUserId);
  const identityMatches = !!snapshot && !auth.isLoading && auth.user?.id === snapshot.meUserId;
  const scopeMatches = identityMatches && !dog.isLoading && !!me && dog.data?.id === me.dogId && dog.data?.ownerId === snapshot?.meUserId;
  const mine = !!snapshot && snapshot.activeUserId === snapshot.meUserId;
  const blocked = leaving || flow.busy || !flow.connected || !scopeMatches;
  const activePreview = focused && foreground && scopeMatches && !leaving && !allowedToLeave && !flow.terminal;
  const title = findDuelGame(snapshot?.gameId)?.title ?? "Duel";
  const leave = useCallback(async () => {
    if (exitCommitted.current) return;
    exitCommitted.current = true;
    setLeaving(true);
    const client = getSupabaseClient();
    let resetConfirmed = false;
    if (client && roomId && auth.user?.id && (!snapshot || identityMatches)) {
      try {
        // The room API bounds this request to 12 seconds. Finish the durable
        // reset before unmounting; the turn hook aborts its own requests on exit.
        await new DuelRoomApi(client).reset(roomId);
        resetConfirmed = true;
      } catch { /* The lobby keeps exit available and retries an unconfirmed reset. */ }
    }
    exitResetPending.current = !!roomId && !resetConfirmed;
    setSheet(null);
    setAllowedToLeave(true);
  }, [roomId, auth.user?.id, snapshot, identityMatches]);
  const requestBack = useCallback(() => {
    if (exitCommitted.current) return;
    if (!snapshot || snapshot.phase === "complete" || flow.terminal) void leave();
    else setSheet("leave");
  }, [snapshot, flow.terminal, leave]);
  usePreventRemove(focused && !allowedToLeave, requestBack);
  useFocusEffect(useCallback(() => {
    setStatusBarStyle("light");
    const back = BackHandler.addEventListener("hardwareBackPress", () => { requestBack(); return true; });
    return () => { back.remove(); setStatusBarStyle("dark"); };
  }, [requestBack]));
  useEffect(() => {
    const listener = AppState.addEventListener("change", state => setForeground(state === "active"));
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (allowedToLeave) router.dismissTo({ pathname: "/game/duel", params: {
      returnFromMatch: roomId, ...(exitResetPending.current ? { resetPending: "1" } : {}),
    } });
  }, [allowedToLeave, roomId]);
  useEffect(() => { setSheet(current => current === "leave" ? current : null); }, [snapshot?.turnId]);
  useEffect(() => { pendingResult.current = null; }, [snapshot?.turnId, snapshot?.meUserId]);
  useEffect(() => {
    setSheet(current => current === "dev" && !["playing", "awaiting_result"].includes(snapshot?.phase ?? "")
      || current === "setup" && snapshot?.phase !== "setup" ? null : current);
  }, [snapshot?.phase]);
  const closeSheet = useCallback(() => { if (!exitCommitted.current) setSheet(null); }, []);
  const instruction = snapshot ? flow.terminal
    ? { owner: null, cue: "Back to the room", detail: "This game has ended. Choose a new challenge together." }
    : turnInstruction(snapshot) : null;
  const clock = snapshot ? duelTurnClock(snapshot, flow.serverNowMs) : null;
  const countdown = Math.min(3, clock?.countdown ?? 0);
  const remaining = clock?.remaining ?? 0;
  const canConfigure = !!snapshot && snapshot.phase === "setup" && snapshot.hostUserId === snapshot.meUserId && !snapshot.players.some(player => player.ready);
  const objectsReady = snapshot?.gameId !== "pawrange" || snapshot.config.objects.length === 3 && snapshot.config.objects.every(value => value.trim());
  const nextName = snapshot?.players.find(player => player.userId === snapshot.nextUserId)?.name ?? "your friend";
  let action;
  let status: string | null = null;
  if (!snapshot || flow.terminal) action = <TurnButton label={leaving ? "Returning…" : "Back to room"} disabled={leaving} onPress={() => void leave()} />;
  else switch (snapshot.phase) {
    case "setup":
      action = !objectsReady && canConfigure
        ? <TurnButton label="Choose three toys" disabled={blocked} onPress={() => setSheet("setup")} />
        : <TurnButton label={me?.ready ? "Cancel ready" : "I’m ready"} secondary={me?.ready} disabled={blocked || !objectsReady}
          onPress={() => void flow.command("ready", { ready: !me?.ready }, snapshot.turnId)} />;
      status = me?.ready ? "Ready · Waiting for your friend" : !objectsReady ? "The host chooses your three toys" : "Both players ready up to begin";
      break;
    case "handoff":
      action = mine ? <TurnButton label="Start my turn" arrow disabled={blocked} onPress={() => void flow.command("start", {}, snapshot.turnId)} /> : null;
      status = mine ? null : "Your friend starts this turn";
      break;
    case "countdown": status = mine ? "Your turn starts on the cue" : "Watch your friend"; break;
    case "playing":
    case "awaiting_result":
      action = mine ? <TurnButton label="Set dev result" disabled={blocked} onPress={() => setSheet("dev")} /> : null;
      status = mine ? null : snapshot.nextUserId === snapshot.meUserId ? "Your friend is playing · You’re next" : "Your friend is playing";
      break;
    case "turn_result":
      action = mine ? <TurnButton label={snapshot.nextUserId ? `Pass to ${nextName}` : "See results"} arrow disabled={blocked} onPress={() => void flow.command("advance", {}, snapshot.turnId)} /> : null;
      status = mine ? null : snapshot.nextUserId ? "Waiting for the turn to pass" : "Final scores are next";
      break;
    case "complete": action = <TurnButton label={leaving ? "Returning…" : "Back to room"} disabled={leaving} onPress={() => void leave()} />; break;
    case "interrupted":
      action = mine
        ? <TurnButton label="Retry turn" disabled={blocked} onPress={() => void flow.command("retry", {}, snapshot.turnId)} /> : null;
      status = action ? null : "Your friend can restart this turn";
      break;
  }
  return <View style={s.screen} testID="duel-turn-screen">
    {Platform.OS !== "web" ? <SoloCameraSurface active={activePreview} facing={facing} onReadyChange={setCameraReady}
      poseEnabled={false} trackingEnabled={false} fixedTarget={false} /> : <View style={StyleSheet.absoluteFill} />}
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0.94)", "rgba(13,20,17,0)"]} style={s.topShade} />
    <LinearGradient pointerEvents="none" colors={["rgba(13,20,17,0)", "rgba(13,20,17,0.94)"]} style={s.bottomShade} />
    <View pointerEvents="box-none" style={[s.chrome, compact && s.compactChrome, { paddingTop: insets.top + 8, paddingBottom: Math.max(insets.bottom, 16) }]}>
      <View style={s.header}>
        <PressScale accessibilityRole="button" accessibilityLabel="Back" onPress={requestBack} style={s.iconButton}><XIcon size={20} color={turnInk} /></PressScale>
        <Text style={s.gameTitle} numberOfLines={1}>{title}</Text>
        {Platform.OS !== "web" && scopeMatches ? <PressScale accessibilityRole="button" accessibilityLabel="Switch camera" disabled={!cameraReady}
          onPress={() => setFacing(value => value === "back" ? "front" : "back")} style={[s.iconButton, !cameraReady && s.disabled]}><CameraRotateIcon size={20} color={turnInk} /></PressScale> : <View style={s.headerSpacer} />}
      </View>
      {snapshot ? <>
        <TurnScores snapshot={snapshot} />
        <View style={s.meta}><Text style={s.metaText}>Round {snapshot.roundNumber} of {snapshot.roundCount}</Text>
          <Text style={s.metaText}>{flow.connected ? "Dev simulation" : "Reconnecting…"}</Text></View>
        <View style={s.instructions} pointerEvents="none" accessibilityLiveRegion="polite">
          {instruction?.owner ? <Text style={s.owner}>{instruction.owner}</Text> : null}
          <Text style={[s.cue, compact && s.compactCue]}>{instruction?.cue}</Text>
          <Text style={s.description}>{instruction?.detail}</Text>
          {["setup", "countdown"].includes(snapshot.phase) || snapshot.phase === "handoff" && !mine ? <TurnSequence snapshot={snapshot} /> : null}
          {snapshot.gameId === "just-right" && ["setup", "handoff", "countdown", "playing"].includes(snapshot.phase) ? <Text style={s.moveName}>{snapshot.phase === "setup" ? `${snapshot.config.stance === "sit" ? "Sit" : "Down"} · ` : "Target: "}{snapshot.config.targetSeconds} seconds</Text> : null}
          {snapshot.gameId === "pawrange" && objectsReady && (snapshot.phase === "setup" || snapshot.phase === "handoff" && !mine) ? <Text style={s.moveName}>{snapshot.config.objects[snapshot.roundNumber - 1]}</Text> : null}
          {snapshot.phase === "playing" && snapshot.gameId !== "just-right" ? <Text style={s.metaText}>{remaining}s left</Text> : null}
        </View>
      </> : null}
      <View style={s.frame} pointerEvents="box-none">
        {!snapshot ? <View style={s.loading}>{flow.error || !roomId ? <>
          <Text style={s.resultTitle}>{flow.terminal ? "Game unavailable" : "Couldn’t connect"}</Text><Text style={s.description}>{flow.error ?? "Open a game from your shared room"}</Text>
          {roomId && !flow.terminal ? <TurnButton label="Try again" secondary disabled={flow.busy} onPress={() => void flow.refresh()} /> : null}
        </> : <><ActivityIndicator color={accent.deep} /><Text style={s.description}>Connecting to your game…</Text></>}</View>
          : snapshot.phase === "countdown" ? <View pointerEvents="none"><Text style={s.countdown}>{countdown > 0 ? countdown : "Go"}</Text></View>
            : snapshot.phase === "turn_result" ? <TurnResult snapshot={snapshot} />
              : snapshot.phase === "complete" ? <TurnFinalResult snapshot={snapshot} />
                : Platform.OS === "web" ? <View pointerEvents="none" style={s.cameraHint}><CameraIcon size={20} color={turnMuted} /><Text style={s.cameraHintText}>Camera preview on iPhone</Text></View> : null}
      </View>
      <View style={s.controls}>
        {snapshot && flow.error ? <Text accessibilityRole="alert" style={s.error}>{flow.error}</Text> : null}
        {snapshot && !auth.isLoading && !dog.isLoading && !scopeMatches ? <Text accessibilityRole="alert" style={s.error}>Use the same account and dog as your room</Text> : null}
        {status ? <Text style={s.statusLine}>{status}</Text> : null}
        {action}
        {canConfigure && snapshot?.gameId !== "one-more" && objectsReady ? <PressScale accessibilityRole="button" accessibilityLabel="Game settings" disabled={blocked}
          onPress={() => setSheet("setup")} style={s.quietAction}><Text style={s.quietActionText}>Game settings</Text></PressScale> : null}
      </View>
    </View>
    <PlayroomSheet visible={sheet === "leave"} title="Leave this game?" onClose={closeSheet} rise>
      <Text style={ui.body}>Return both players to the room and start a new game together</Text>
      <GameButton label="Keep playing" disabled={leaving} onPress={closeSheet} /><GameButton label={leaving ? "Returning…" : "Leave game"} secondary disabled={leaving} onPress={() => void leave()} />
    </PlayroomSheet>
    {snapshot ? <>
      <PlayroomSheet visible={sheet === "setup"} title={snapshot.gameId === "pawrange" ? "Choose your three toys" : "Choose a pose"} onClose={closeSheet} rise>
        <TurnSetupForm key={`${snapshot.matchId}:${snapshot.turnId}`} snapshot={snapshot} busy={blocked} command={flow.command} onSaved={closeSheet} />
      </PlayroomSheet>
      <PlayroomSheet visible={sheet === "dev"} title="Dev control" onClose={closeSheet} rise>
        <TurnDevControls key={snapshot.turnId} snapshot={snapshot} busy={blocked} command={flow.command} onSubmitted={closeSheet} pendingResult={pendingResult} />
      </PlayroomSheet>
    </> : null}
  </View>;
}
