import { useEffect, useState } from "react";
import { AppState, StyleSheet, Text, TextInput, View } from "react-native";
import { useVideoPlayer, VideoView } from "expo-video";
import { CheckIcon, PawPrintIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { accent, border, pastel, radius, space, text, type } from "@/constants/design";
import { GameButton, ui } from "../flow/GameFlowUI";
import { POSE_LABELS, type DuelFlowAction, type DuelFlowPlayer, type DuelFlowSnapshot, type DuelPose } from "./duelFlow";
import type { DuelRecording } from "./duelRecording";

export type DuelCommand = (action: DuelFlowAction, payload?: Record<string, unknown>, roundId?: string) => Promise<boolean>;

function playerStatus(player: DuelFlowPlayer, snapshot: DuelFlowSnapshot): string {
  if (snapshot.phase === "complete") return "Finished";
  if (snapshot.phase === "interrupted") return player.continued ? "Ready to retry" : "Round interrupted";
  if (snapshot.phase === "round_complete") return player.continued ? "Ready to continue" : "Round finished";
  if (player.submitted) return "Round finished";
  if (snapshot.phase === "review") return "Reviewing recording";
  if (snapshot.phase === "recording") return player.capturing ? "Recording" : "Connecting camera";
  if (snapshot.phase === "countdown") return player.capturing ? "Camera recording" : "Starting camera";
  if (player.cameraReady) return "Ready";
  if (snapshot.gameId === "rock-paper-woof") return player.choiceLocked ? "Choice locked" : "Choosing a pose";
  return "Setting up";
}

export function DuelPlayers({ snapshot }: { snapshot: DuelFlowSnapshot }) {
  const players = [...snapshot.players].sort((a, b) => Number(b.userId === snapshot.meUserId) - Number(a.userId === snapshot.meUserId));
  return <View style={styles.players} testID="duel-match-players">
    {players.map((player, index) => <View key={player.userId} style={[styles.player, { backgroundColor: index ? pastel.sky : pastel.butter }]}>
      <PawPrintIcon size={19} weight="fill" color={text.primary} />
      <View style={ui.flex}><Text style={ui.cardName} numberOfLines={1}>{player.name}</Text>
        <Text style={ui.small} accessibilityLiveRegion="polite">{playerStatus(player, snapshot)}</Text></View>
    </View>)}
  </View>;
}

export function DuelSetupOptions({ snapshot, busy, command }: { snapshot: DuelFlowSnapshot; busy: boolean; command: DuelCommand }) {
  const me = snapshot.players.find(player => player.userId === snapshot.meUserId)!;
  const host = snapshot.hostUserId === snapshot.meUserId;
  const frozen = busy || snapshot.players.some(player => player.cameraReady);
  const [choice, setChoice] = useState<DuelPose | null>(me.choice);
  const [objects, setObjects] = useState(() => Array.from({ length: 3 }, (_, index) => snapshot.config.objects[index] ?? ""));
  const savedObjects = snapshot.config.objects.length === 3 && snapshot.config.objects.every(name => name.trim());
  const sameObjects = objects.every((name, index) => name.trim() === snapshot.config.objects[index]);
  if (snapshot.gameId === "rock-paper-woof") return <View style={styles.stack}>
    <Text style={ui.sectionTitle}>{me.choiceLocked ? "Your choice is locked" : "Choose your pose"}</Text>
    <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Your secret pose">
      {(["sit", "down", "stand"] as const).map(pose => <PressScale key={pose} accessibilityRole="radio"
        accessibilityLabel={POSE_LABELS[pose]} accessibilityState={{ checked: (me.choice ?? choice) === pose, disabled: me.choiceLocked || busy }}
        disabled={me.choiceLocked || busy} onPress={() => setChoice(pose)} style={[styles.choice, (me.choice ?? choice) === pose && styles.selected]}>
        <Text style={styles.choiceName}>{POSE_LABELS[pose].split(" · ")[0]}</Text><Text style={ui.small}>{POSE_LABELS[pose].split(" · ")[1]}</Text>
      </PressScale>)}
    </View>
    {me.choiceLocked ? <Text style={ui.caption}>Your friend sees your choice after both recordings are finished.</Text>
      : <GameButton label="Lock choice" secondary disabled={!choice || busy} onPress={() => choice && void command("choice", { choice }, snapshot.roundId)} />}
  </View>;
  if (snapshot.gameId === "one-more") return <View style={[styles.rulePanel, { backgroundColor: pastel.mint }]}>
    <Text style={ui.caption}>Your shared sequence · {snapshot.config.sequence.length} {snapshot.config.sequence.length === 1 ? "move" : "moves"}</Text>
    <Text style={ui.sectionTitle}>{snapshot.config.sequence.map(pose => pose[0].toUpperCase() + pose.slice(1)).join(" → ")}</Text>
    <Text style={ui.caption}>Start from the first move each round. Complete the 20-second recording, even if you finish the sequence early.</Text>
  </View>;
  if (snapshot.gameId === "just-right") return <View style={[styles.rulePanel, { backgroundColor: pastel.lilac }]}>
    <Text style={ui.caption}>Shared target</Text><Text style={styles.target}>{snapshot.config.targetSeconds} seconds</Text>
    {host ? <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel="Shared hold pose">
      {(["sit", "down"] as const).map(stance => <PressScale key={stance} accessibilityRole="radio"
        accessibilityLabel={stance === "sit" ? "Sit" : "Down"} accessibilityState={{ checked: snapshot.config.stance === stance, disabled: frozen }}
        disabled={frozen} onPress={() => void command("configure", { stance }, snapshot.roundId)}
        style={[styles.choice, snapshot.config.stance === stance && styles.selected]}><Text style={ui.cardName}>{stance === "sit" ? "Sit" : "Down"}</Text></PressScale>)}
    </View> : <Text style={ui.cardName}>{snapshot.config.stance === "sit" ? "Sit" : "Down"}</Text>}
    <Text style={ui.caption}>Hold the pose, then release it when you think the target time has passed. The clock stays hidden while you play.</Text>
  </View>;
  return <View style={styles.stack}>
    <Text style={ui.sectionTitle}>Your three objects</Text>
    <Text style={ui.caption}>Agree on three familiar, light retrieval toys in increasing size. Mark a return area and keep the full route in view.</Text>
    {host ? objects.map((name, index) => <View key={index} style={styles.objectRow}>
      <Text style={styles.objectNumber}>{index + 1}</Text><TextInput value={name} onChangeText={value => setObjects(current => current.map((item, i) => i === index ? value : item))}
        accessibilityLabel={`Object ${index + 1}`} placeholder={`Object ${index + 1}`} placeholderTextColor={text.secondary} maxLength={60}
        editable={!frozen} style={styles.input} autoCorrect={false} returnKeyType="done" />
    </View>) : <View style={styles.rulePanel}>{savedObjects ? snapshot.config.objects.map((name, index) => <Text key={index} style={ui.body}>{index + 1}. {name}</Text>)
      : <Text style={ui.body}>Waiting for the host to name the objects.</Text>}</View>}
    {host && !sameObjects ? <GameButton label="Save objects" secondary disabled={frozen || objects.some(name => !name.trim())}
      onPress={() => void command("configure", { objects: objects.map(name => name.trim()) }, snapshot.roundId)} /> : null}
    {savedObjects ? <Text style={ui.cardName}>This round: {snapshot.config.objects[snapshot.roundNumber - 1]}</Text> : null}
  </View>;
}

export function DuelVideoReview({ recording, onPlayable }: { recording: DuelRecording; onPlayable: (duration: number | null) => void }) {
  const player = useVideoPlayer(recording.uri, instance => { instance.loop = false; instance.allowsExternalPlayback = false; });
  const [status, setStatus] = useState(player.status);
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    let active = true;
    const report = () => {
      if (active) onPlayable(player.status === "readyToPlay" && Number.isFinite(player.duration) && player.duration >= recording.durationSeconds ? player.duration : null);
    };
    report();
    const statusListener = player.addListener("statusChange", event => { if (active) { setStatus(event.status); report(); } });
    const sourceListener = player.addListener("sourceLoad", () => report());
    const appListener = AppState.addEventListener("change", state => { if (state !== "active") { try { player.pause(); } catch { /* Player may be released. */ } } });
    const timeout = setTimeout(() => { if (active && player.status !== "readyToPlay") { setTimedOut(true); onPlayable(null); } }, 15_000);
    return () => { active = false; clearTimeout(timeout); statusListener.remove(); sourceListener.remove(); appListener.remove(); try { player.pause(); } catch { /* Released native player. */ } };
  }, [player, recording.durationSeconds, onPlayable]);
  return <View style={styles.stack}>
    <View style={styles.video}><VideoView player={player} style={StyleSheet.absoluteFill} nativeControls contentFit="contain" fullscreenOptions={{ enable: false }} /></View>
    {status === "error" || timedOut ? <Text accessibilityRole="alert" style={styles.error}>This recording could not be opened. Retry the round with your friend.</Text> : null}
    <Text style={ui.caption}>Your video stays on this phone. Finish round shares only the completion status.</Text>
  </View>;
}

export function DuelUnscoredResult({ snapshot }: { snapshot: DuelFlowSnapshot }) {
  return <View style={styles.stack}>
    <View style={styles.results}>{snapshot.players.map(player => <View key={player.userId} style={styles.result}>
      <Text style={ui.cardName} numberOfLines={1}>{player.name}</Text><Text style={styles.score}>—</Text>
      {snapshot.gameId === "rock-paper-woof" && player.choice ? <Text style={ui.caption}>{POSE_LABELS[player.choice]}</Text> : <Text style={ui.caption}>Not evaluated</Text>}
    </View>)}</View>
    <View style={styles.note}><CheckIcon size={18} color={text.primary} /><Text style={[ui.caption, ui.flex]}>Recording flow complete. Action checks aren’t connected yet, so no score or winner is assigned.</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  players: { flexDirection: "row", gap: space.sm }, player: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm, padding: space.md, borderRadius: radius.card, minHeight: 66 },
  stack: { gap: space.md }, choices: { flexDirection: "row", gap: space.sm },
  choice: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.xs, minHeight: 60, borderRadius: radius.input, borderWidth: 1, borderColor: border.soft, padding: space.sm },
  selected: { backgroundColor: accent.primary, borderColor: accent.deep }, choiceName: { ...type.cardTitle, color: text.primary },
  rulePanel: { gap: space.sm, padding: space.lg, borderRadius: radius.card, backgroundColor: pastel.mist }, target: { ...type.hero, color: text.primary },
  objectRow: { flexDirection: "row", alignItems: "center", gap: space.md }, objectNumber: { ...type.cardTitle, color: text.secondary, width: 16 },
  input: { flex: 1, minHeight: 48, paddingHorizontal: space.md, borderWidth: 1, borderColor: border.soft, borderRadius: radius.input, ...type.body, color: text.primary },
  video: { height: 240, backgroundColor: "#20241F", borderRadius: radius.card, overflow: "hidden" }, error: { ...type.supporting, color: "#A83D35" },
  results: { flexDirection: "row", gap: space.md }, result: { flex: 1, minWidth: 0, backgroundColor: pastel.mist, borderRadius: radius.card, padding: space.lg, gap: space.sm, alignItems: "center" },
  score: { fontSize: 48, lineHeight: 56, color: text.primary }, note: { flexDirection: "row", gap: space.sm, alignItems: "flex-start" },
});
