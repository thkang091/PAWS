import type { ReactNode } from "react";
import { ActivityIndicator, Image, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { CameraRotateIcon, CheckIcon, XIcon } from "phosphor-react-native";
import { GameZoomButton, type GameCameraZoom } from "../flow/gameCameraZoom";
import { PressScale } from "@/components/ui/PressScale";
import { accent, layout, radius, space, text as ink, type } from "@/constants/design";
import { TurnButton } from "./DuelTurnPanels";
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
  const instruction = s ? duelLiveInstruction(s, p.userId) : null;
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
      disabled={!canObserve || s.phase === "verifying"} /> : <Text style={styles.status}>You’re up next</Text>;
    if (s.gameId === "one-more" && !mine && s.config.sequence.length >= s.config.maxChainLength) return <Text style={styles.status}>
      {s.setNumber < s.setCount ? "Next set starts after this turn" : "Final move"}
    </Text>;
    if (canPrepare && me?.ready) return <TurnButton label="Cancel ready" secondary onPress={() => p.onCommand({ action: "cancel" })} disabled={p.blocked} />;
    if (canPrepare && s.gameId === "one-more" && !mine && !s.players.find(player => player.userId === s.activeUserId)?.choice) return <Text style={styles.status}>Your friend chooses the first move</Text>;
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
    if (canPrepare) return <TurnButton label={`Ready for ${s.config.targetSeconds ?? "the target"} seconds`} onPress={() => p.onCommand({ action: "prepare" })} disabled={!readyToAct} />;
    if (mine && s.phase === "countdown") return <TurnButton secondary label="Wait a moment" onPress={() => p.onCommand({ action: "cancel" })} disabled={p.blocked} />;
    return null;
  };
  const record = s?.lastResult;
  const showRecord = record?.kind === "object" && record.status === "valid";
  const timingPair = s ? completedTimingPair(s) : null;
  return <View style={styles.root} testID="duel-live-screen">
    {p.camera}
    <LinearGradient pointerEvents="none" colors={["rgba(10,19,14,0.94)", "rgba(10,19,14,0.70)", "rgba(10,19,14,0)"]} locations={[0, 0.68, 1]} style={styles.topShade} />
    <LinearGradient pointerEvents="none" colors={["rgba(10,19,14,0)", "rgba(10,19,14,0.82)", "rgba(10,19,14,0.96)"]} locations={[0, 0.45, 1]} style={styles.bottomShade} />
    <View pointerEvents="box-none" style={[styles.chrome, { paddingTop: p.insetTop + 8, paddingBottom: Math.max(16, p.insetBottom) }]}>
      <View style={styles.header}>
        <PressScale accessibilityRole="button" accessibilityLabel="Leave game" onPress={p.onLeave} style={styles.icon}><XIcon size={22} color={white} /></PressScale>
        <Text style={styles.gameTitle}>{findDuelGame(s?.gameId)?.title ?? "Duel"}</Text>
        {p.zoom?.available && s?.phase !== "complete" ? <GameZoomButton zoom={p.zoom} disabled={p.blocked || ["countdown", "playing", "verifying"].includes(s?.phase ?? "")} style={styles.icon} /> : null}
        {s?.phase === "complete" ? <View style={styles.headerSpacer} /> : <PressScale accessibilityRole="button" accessibilityLabel="Switch camera" onPress={p.onSwitchCamera} disabled={p.blocked || ["countdown", "playing", "verifying"].includes(s?.phase ?? "")} style={styles.icon}><CameraRotateIcon size={22} color={white} /></PressScale>}
      </View>
      {s ? <View style={styles.players}>
        {[me, friend].map((player, index) => player && <View key={player.userId} style={[styles.player, s.phase !== "complete" && s.activeUserId === player.userId && styles.activePlayer]}>
          <View style={styles.playerHeading}><Text numberOfLines={1} style={styles.name}>{player.name}</Text>
            {s.gameId !== "pawrange" ? <Text accessibilityLabel={`${player.score} points`} style={styles.score}>{player.score}</Text> : <Text accessibilityLabel={`Best estimated object size: ${bestObjectLabel(s, player.userId)}`} style={styles.score}>{bestObjectLabel(s, player.userId)}</Text>}
          </View>
          <Text style={styles.playerStatus}>{s.phase === "complete" ? "Finished" : s.activeUserId === player.userId ? index === 0 ? "Your turn" : "Their turn" : player.ready ? "Ready for next turn" : "Watching"}</Text>
        </View>)}
      </View> : null}
      {instruction && !p.terminal ? <View style={styles.instruction}>
        <Text accessibilityRole="header" accessibilityLabel={instruction.title} numberOfLines={2} style={[styles.heading, p.compact && styles.compactHeading]}>{instruction.title}</Text>
        <Text style={styles.detail}>{s?.gameId === "pawrange" && s.phase === "verifying" && p.captureFinished ? "Photo captured. Your dog can relax" : instruction.detail}</Text>
        {s?.gameId === "one-more" && s.config.sequence.length > 0 ? <View style={styles.progress} accessibilityLabel={`${s.progress.index} of ${s.progress.total} moves checked`}>
          {s.config.sequence.map((pose, index) => <View key={`${index}:${pose}`} style={styles.step}>
            {index < s.progress.index ? <CheckIcon size={15} color={accent.deep} /> : <Text style={styles.stepNumber}>{index + 1}</Text>}
            <Text style={styles.stepLabel}>{poseName[pose]}</Text>
          </View>)}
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
        {s?.gameId === "pawrange" && record?.status === "skipped" ? <Text style={styles.status}>Turn skipped · No object recorded</Text> : null}
        {s?.phase === "complete" && s.gameId !== "pawrange" ? <Text style={styles.finalScore}>{me?.score ?? 0} : {friend?.score ?? 0}</Text> : null}
      </View>
      <View style={styles.controls}>
        {timingPair ? <View style={styles.timingPair} accessibilityLabel={`Round ${timingPair.round} timing comparison`}>
          {timingPair.rows.map((row, index) => <View key={row.userId} style={styles.timingRow}>
            <Text numberOfLines={1} style={styles.timingName}>{row.name}{index === 0 ? ` · Round ${timingPair.round}` : ""}</Text>
            <Text style={styles.recordMeta}>{row.label}</Text>
          </View>)}
        </View> : null}
        {s ? <View style={styles.meta}><Text style={styles.metaText}>{s.gameId === "one-more" ? `Set ${s.setNumber} of ${s.setCount}` : `Round ${s.roundNumber} of ${s.roundCount}`}</Text>
          <Text style={styles.metaText}>{s.mode === "dev" ? "Dev simulation" : s.gameId === "pawrange" ? "Estimated size" : s.gameId === "one-more" ? "Repeat + add" : "Closest timing"}</Text></View> : null}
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
  players: { flexDirection: "row", gap: space.sm }, player: { ...turnStyles.player, gap: space.xs },
  activePlayer: { borderColor: accent.deep }, playerHeading: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { ...type.supporting, flex: 1, color: white, fontWeight: "500" }, score: { ...turnStyles.score },
  playerStatus: { ...type.caption, color: muted }, instruction: { gap: space.sm },
  heading: { ...type.pageTitle, color: white }, compactHeading: { fontSize: 26, lineHeight: 30 },
  detail: { ...type.supporting, color: muted }, openCamera: { flex: 1, minHeight: space.section, alignItems: "center", justifyContent: "center" },
  controls: { gap: space.sm, width: "100%", maxWidth: 440, alignSelf: "center" },
  status: { ...type.supporting, color: muted, textAlign: "center" },
  meta: { flexDirection: "row", justifyContent: "space-between", gap: space.sm }, metaText: { ...type.caption, color: muted },
  progress: { flexDirection: "row", flexWrap: "wrap", gap: space.sm }, step: { flexDirection: "row", alignItems: "center", gap: space.xs },
  stepNumber: { ...type.caption, color: muted }, stepLabel: { ...type.supporting, color: white },
  countdown: { ...turnStyles.countdown }, finalScore: { color: white, fontSize: 56, lineHeight: 64, fontVariant: ["tabular-nums"] },
  error: { ...turnStyles.error },
  quiet: { minHeight: layout.iconButton, alignItems: "center", justifyContent: "center" }, quietText: { ...type.supporting, color: muted },
  stances: { flexDirection: "row", justifyContent: "center", gap: space.lg }, stance: { minWidth: 64, minHeight: layout.iconButton, alignItems: "center", justifyContent: "center" }, selected: { color: accent.deep },
  record: { flexDirection: "row", gap: space.md, maxWidth: 320, borderRadius: radius.input, padding: space.md, backgroundColor: "rgba(16,28,21,0.8)" },
  timingPair: { gap: space.xs, paddingBottom: space.sm }, timingRow: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  timingName: { ...type.caption, flex: 1, color: muted },
  photo: { width: 64, height: 64, borderRadius: space.sm }, recordText: { flex: 1, justifyContent: "center", gap: space.xs }, recordName: { ...type.cardTitle, color: white }, recordMeta: { ...type.caption, color: muted },
});
