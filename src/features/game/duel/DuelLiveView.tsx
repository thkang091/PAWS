import type { ReactNode } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CameraRotateIcon, CheckIcon, XIcon } from "phosphor-react-native";
import { GameZoomButton, type GameCameraZoom } from "../flow/gameCameraZoom";
import { PressScale } from "@/components/ui/PressScale";
import { accent, layout, radius, space, text as ink, type } from "@/constants/design";
import { TurnButton } from "./DuelTurnPanels";
import { useGameCueHaptic } from "../flow/gameHaptics";
import { GamePosePicker } from "../flow/GamePosePicker";
import { findDuelGame } from "./duelFlow";
import { turnMuted, turnStyles } from "./duelTurnStyles";
import type { DuelLiveCommand, DuelLiveSnapshot } from "./duelLiveClient";
import { bestObjectLabel, completedTimingPair, duelLiveInstruction, oneMoreChoiceContext, sizeLabel } from "./duelLivePresentation";

const white = ink.inverse, muted = turnMuted;
const poseName = { sit: "Sit", down: "Down", stand: "Stand" };
const poses = ["sit", "down", "stand"] as const;

type Props = {
  snapshot: DuelLiveSnapshot | null; userId: string; now: number; blocked: boolean; cameraReady: boolean;
  streamReady: boolean; error: string | null; terminal: boolean; compact?: boolean;
  insetTop: number; insetBottom: number; camera: ReactNode; imageUrl?: string | null; captureFinished?: boolean;
  onCommand: (command: DuelLiveCommand) => void; onVerify: () => void; onLeave: () => void;
  onRetryConnection: () => void; onSwitchCamera: () => void; zoom?: GameCameraZoom; onDev: () => void;
};

/** The production screen and development review route render the same view. */
export function DuelLiveView(p: Props) {
  const s = p.snapshot;
  const mine = !!s && s.activeUserId === p.userId;
  const me = s?.players.find(player => player.userId === p.userId);
  const friend = s?.players.find(player => player.userId !== p.userId);
  const readyToAct = !!s && !p.blocked && (s.mode === "dev" || p.cameraReady && (!mine || p.streamReady));
  const canObserve = readyToAct && (s?.mode === "dev" || p.streamReady);
  const instruction = s ? duelLiveInstruction(s, p.userId, p.captureFinished) : null;
  // Once a turn starts, only the players, the cue and the way out stay on screen.
  const live = !!s && ["countdown", "playing", "verifying"].includes(s.phase);
  const cue = mine && s && instruction && ["playing", "verifying"].includes(s.phase) ? `${s.turnId}:${s.progress.index}:${instruction.title}` : null;
  useGameCueHaptic(cue);
  const canPrepare = !!s && s.gameId !== "pawrange" && ["preparing", "playing", "countdown"].includes(s.phase) &&
    (s.phase === "preparing" || !mine);
  const choiceContext = s ? oneMoreChoiceContext(s, p.userId) : null;
  const countdown = s?.startsAt ? Math.max(0, Math.ceil((s.startsAt - p.now) / 1000)) : 0;
  const controls = () => {
    if (!s || p.terminal) return <TurnButton label={p.terminal ? "Back to room" : "Reconnect"} onPress={p.terminal ? p.onLeave : p.onRetryConnection} />;
    if (s.phase === "complete") return <TurnButton label="Back to room" onPress={p.onLeave} />;
    if (["inconclusive", "interrupted"].includes(s.phase)) return mine ? <TurnButton label={s.gameId === "pawrange" ? "Try another photo" : "Try this turn again"}
      onPress={() => s.gameId === "pawrange" ? p.onVerify() : p.onCommand({ action: "retry" })} disabled={!readyToAct} /> : null;
    if (s.gameId === "pawrange") return mine ? <TurnButton label={s.phase === "verifying" ? "Checking…" : "Verify"} onPress={p.onVerify}
      disabled={!canObserve || s.phase === "verifying"} /> : null;
    if (s.gameId === "one-more" && !mine && s.config.sequence.length >= s.config.maxChainLength) return null;
    if (canPrepare && me?.ready) return <TurnButton label="Cancel ready" secondary onPress={() => p.onCommand({ action: "cancel" })} disabled={p.blocked} />;
    if (canPrepare && s.gameId === "one-more" && !mine && !s.players.find(player => player.userId === s.activeUserId)?.choice) return null;
    if (canPrepare && s.gameId === "one-more" && choiceContext) return <GamePosePicker
      key={`${s.turnId}:${s.activeUserId}:${choiceContext.previousPose ?? "first"}`}
      poses={poses} selection={me?.choice ? [me.choice] : []} count={1}
      title="Choose your next move" confirmLabel="Add + ready"
      sequenceOffset={choiceContext.sequenceOffset}
      excludedPoses={choiceContext.previousPose ? [choiceContext.previousPose] : []}
      disabled={!readyToAct}
      onConfirm={choices => {
        const choice = choices[0];
        if (readyToAct && choice && choice !== choiceContext.previousPose) p.onCommand({ action: "prepare", choice });
      }} />;
    if (canPrepare) return <TurnButton label="Ready" onPress={() => p.onCommand({ action: "prepare" })} disabled={!readyToAct} />;
    if (mine && s.phase === "countdown") return <TurnButton secondary label="Cancel" onPress={() => p.onCommand({ action: "cancel" })} disabled={p.blocked} />;
    return null;
  };
  const record = s?.lastResult;
  const showRecord = record?.kind === "object" && record.status === "valid";
  const timingPair = s ? completedTimingPair(s) : null;
  const roundText = !s || s.phase === "complete" ? null : s.gameId === "one-more" ? `${s.setNumber}/${s.setCount}` : `${s.roundNumber}/${s.roundCount}`;
  const round = roundText ? <Text style={styles.round} accessibilityLabel={`${s?.gameId === "one-more" ? "Set" : "Round"} ${roundText.replace("/", " of ")}`}>{roundText}</Text> : null;
  const players = s ? <View style={[styles.players, live && styles.livePlayers]}>
    {[me, friend].map(player => {
      if (!player) return null;
      const active = s.phase !== "complete" && s.activeUserId === player.userId, best = bestObjectLabel(s, player.userId);
      return <View key={player.userId} accessible accessibilityState={{ selected: active }} style={[styles.player, active && styles.activePlayer]}
        accessibilityLabel={`${player.name}, ${s.gameId === "pawrange" ? `best estimated object size ${best}` : `${player.score} points`}`}>
        <Text numberOfLines={1} style={[styles.name, active && styles.activeText]}>{player.name}</Text>
        <Text style={[styles.score, active && styles.activeText]}>{s.gameId === "pawrange" ? best : player.score}</Text>
      </View>;
    })}
  </View> : null;
  return <View style={styles.root} testID="duel-live-screen">
    {p.camera}
    <LinearGradient pointerEvents="none" colors={["rgba(10,19,14,0.94)", "rgba(10,19,14,0.70)", "rgba(10,19,14,0)"]} locations={[0, 0.68, 1]} style={styles.topShade} />
    {s?.phase === "playing" && mine && !p.error && !s.progress.message ? null
      : <LinearGradient pointerEvents="none" colors={["rgba(10,19,14,0)", "rgba(10,19,14,0.82)", "rgba(10,19,14,0.96)"]} locations={[0, 0.45, 1]} style={styles.bottomShade} />}
    <View pointerEvents="box-none" style={[styles.chrome, { paddingTop: p.insetTop + 8, paddingBottom: Math.max(16, p.insetBottom) }]}>
      <View style={styles.header}>
        <PressScale accessibilityRole="button" accessibilityLabel="Leave game" onPress={p.onLeave} style={styles.icon}><XIcon size={22} color={white} /></PressScale>
        {live ? <>{players}{round}</> : <>
          <Text style={styles.gameTitle} numberOfLines={1}>{findDuelGame(s?.gameId)?.title ?? "Duel"}</Text>
          {s?.phase === "complete" ? <View style={styles.headerSpacer} /> : <>
            {p.zoom?.available ? <GameZoomButton zoom={p.zoom} disabled={p.blocked} style={styles.icon} /> : null}
            <PressScale accessibilityRole="button" accessibilityLabel="Switch camera" onPress={p.onSwitchCamera} disabled={p.blocked} style={styles.icon}><CameraRotateIcon size={22} color={white} /></PressScale>
          </>}
        </>}
      </View>
      {live ? null : players}
      {instruction && !p.terminal ? <View style={styles.instruction}>
        <Text accessibilityRole="header" numberOfLines={2} adjustsFontSizeToFit style={[styles.heading, p.compact && styles.compactHeading, live && styles.liveHeading,
          s?.gameId === "one-more" && s.phase === "playing" && mine && styles.poseHeading]}>{instruction.title}</Text>
        {instruction.detail ? <Text style={styles.detail}>{instruction.detail}</Text> : null}
        {s?.gameId === "one-more" && s.phase !== "complete" && s.config.sequence.length > 0 ? <View style={styles.progress} accessibilityLabel={`${s.progress.index} of ${s.progress.total} moves checked`}>
          {s.config.sequence.map((pose, index) => {
            const done = index < s.progress.index, current = s.phase === "playing" && index === s.progress.index;
            return <View key={`${index}:${pose}`} style={[styles.step, current && styles.currentStep]}>
              {done ? <CheckIcon size={15} weight="bold" color="#C5E8AA" /> : null}
              <Text style={[styles.stepLabel, done && styles.doneText, current && styles.activeText]}>{poseName[pose]}</Text>
            </View>;
          })}
        </View> : null}
      </View> : null}
      <View pointerEvents="box-none" style={styles.openCamera}>
        {!s && !p.error ? <ActivityIndicator color={white} /> : null}
        {s?.phase === "countdown" && countdown > 0 ? <Text style={styles.countdown}>{countdown}</Text> : null}
        {showRecord && s?.gameId === "pawrange" ? <View style={styles.record}>
          {p.imageUrl ? <Image source={{ uri: p.imageUrl }} style={styles.photo} accessibilityLabel="Verified object photo" /> : null}
          <View style={styles.recordText}><Text numberOfLines={2} style={styles.recordName}>{record.objectDescription ?? "Object recorded"}</Text>
            <Text style={styles.recordMeta}>{s.players.find(player => player.userId === record.userId)?.name} · Estimated {sizeLabel(record.sizeLower, record.sizeUpper)}</Text></View>
        </View> : null}
        {s?.gameId === "pawrange" && record?.status === "skipped" ? <Text style={styles.status}>Turn skipped</Text> : null}
        {s?.phase === "complete" && s.gameId !== "pawrange" ? <Text style={styles.finalScore}>{me?.score ?? 0} : {friend?.score ?? 0}</Text> : null}
      </View>
      <View style={styles.controls}>
        {timingPair ? <View style={styles.timingPair} accessibilityLabel={`Round ${timingPair.round} timing comparison`}>
          {timingPair.rows.map((row, index) => <View key={row.userId} style={styles.timingRow}>
            <Text numberOfLines={1} style={styles.timingName}>{row.name}{index === 0 ? ` · Round ${timingPair.round}` : ""}</Text>
            <Text style={styles.recordMeta}>{row.label}</Text>
          </View>)}
        </View> : null}
        {live ? null : round}
        {p.error ? <View><Text accessibilityRole="alert" style={styles.error}>{p.error}</Text>
          {!!s && !p.terminal ? <PressScale accessibilityRole="button" accessibilityLabel="Reconnect" onPress={p.onRetryConnection} style={styles.quiet}><Text style={styles.quietText}>Reconnect</Text></PressScale> : null}</View> : null}
        {s?.progress.message && !["inconclusive", "interrupted"].includes(s.phase) ? <Text accessibilityLiveRegion="polite" style={styles.status}>{s.progress.message}</Text> : null}
        {s?.mode === "ai" && mine && !p.streamReady && !p.error && s.phase !== "complete" ? <Text accessibilityLiveRegion="polite" style={styles.status}>Getting your turn ready…</Text> : null}
        {controls()}
        {s?.gameId === "pawrange" && mine && !["verifying", "complete"].includes(s.phase) ? <PressScale accessibilityRole="button" accessibilityLabel="Skip this turn without a record" disabled={p.blocked} onPress={() => p.onCommand({ action: "skip" })} style={styles.quiet}><Text style={styles.quietText}>Skip this turn</Text></PressScale> : null}
        {s?.gameId === "just-right" && s.hostUserId === p.userId && !s.initialReady && !s.players.some(player => player.ready) ? <View style={styles.stances}>
          {(["sit", "down"] as const).map(stance => <PressScale key={stance} accessibilityRole="button" accessibilityLabel={`Choose ${poseName[stance]}`} accessibilityState={{ selected: s.config.stance === stance, disabled: p.blocked }} disabled={p.blocked} onPress={() => p.onCommand({ action: "configure", stance })} style={styles.stance}>
            <Text style={[styles.quietText, s.config.stance === stance && styles.selected]}>{poseName[stance]}</Text></PressScale>)}
        </View> : null}
        {s?.mode === "dev" ? <PressScale accessibilityRole="button" accessibilityLabel="Development controls" onPress={p.onDev} style={styles.quiet}><Text style={styles.quietText}>Dev controls</Text></PressScale> : null}
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  root: { ...turnStyles.screen },
  topShade: { position: "absolute", top: 0, left: 0, right: 0, height: "48%" },
  bottomShade: { position: "absolute", bottom: 0, left: 0, right: 0, height: "42%" },
  chrome: { flex: 1, paddingHorizontal: layout.gutter, gap: space.md }, header: { flexDirection: "row", alignItems: "center", gap: space.sm },
  icon: { ...turnStyles.iconButton },
  headerSpacer: { width: layout.iconButton, height: layout.iconButton },
  gameTitle: { ...turnStyles.gameTitle },
  players: { flexDirection: "row", justifyContent: "center", gap: space.sm }, livePlayers: { flex: 1, minWidth: 0 },
  player: { flexShrink: 1, minWidth: 0, minHeight: layout.iconButton, flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, borderRadius: layout.iconButton / 2, backgroundColor: "rgba(16,28,21,0.66)" },
  activePlayer: { backgroundColor: accent.deep }, activeText: { color: ink.primary },
  name: { ...type.supporting, flexShrink: 1, color: muted, fontWeight: "600" }, score: { ...type.supporting, color: muted, fontWeight: "700", fontVariant: ["tabular-nums"] },
  round: { ...type.supporting, minWidth: 28, color: white, fontWeight: "600", textAlign: "center", fontVariant: ["tabular-nums"] },
  instruction: { gap: space.sm, alignItems: "center" },
  heading: { fontSize: 32, lineHeight: 42, fontWeight: "700", letterSpacing: -0.8, color: white, textAlign: "center" },
  liveHeading: { fontSize: 46, lineHeight: 58, letterSpacing: -1.2 }, poseHeading: { fontSize: 72, lineHeight: 80, letterSpacing: -2 }, compactHeading: { fontSize: 28, lineHeight: 36 },
  detail: { ...type.body, color: white, fontWeight: "500", textAlign: "center" }, openCamera: { flex: 1, minHeight: space.section, alignItems: "center", justifyContent: "center" },
  controls: { gap: space.sm, width: "100%", maxWidth: 440, alignSelf: "center" },
  status: { ...type.supporting, color: muted, textAlign: "center" },
  progress: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: space.sm },
  step: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.lg, borderRadius: 20, backgroundColor: "rgba(16,28,21,0.66)" },
  currentStep: { backgroundColor: white }, stepLabel: { ...type.body, color: white, fontWeight: "600" }, doneText: { color: "#C5E8AA" },
  countdown: { ...turnStyles.countdown }, finalScore: { color: white, fontSize: 56, lineHeight: 64, fontVariant: ["tabular-nums"] },
  error: { ...turnStyles.error },
  quiet: { minHeight: layout.iconButton, alignItems: "center", justifyContent: "center" }, quietText: { ...type.supporting, color: muted },
  stances: { flexDirection: "row", justifyContent: "center", gap: space.lg }, stance: { minWidth: 64, minHeight: layout.iconButton, alignItems: "center", justifyContent: "center" }, selected: { color: accent.deep },
  record: { flexDirection: "row", gap: space.md, maxWidth: 320, borderRadius: radius.input, padding: space.md, backgroundColor: "rgba(16,28,21,0.8)" },
  timingPair: { gap: space.xs, paddingBottom: space.sm }, timingRow: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  timingName: { ...type.caption, flex: 1, color: muted },
  photo: { width: 64, height: 64, borderRadius: space.sm }, recordText: { flex: 1, justifyContent: "center", gap: space.xs }, recordName: { ...type.cardTitle, color: white }, recordMeta: { ...type.caption, color: muted },
});
