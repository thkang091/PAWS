import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { space } from "@/constants/design";
import { GameButton, ui } from "../flow/GameFlowUI";
import { turnStyles } from "./duelTurnStyles";
import type { DuelLiveCommand, DuelLiveSnapshot } from "./duelLiveClient";
import type { DuelLiveObservation } from "../../../../supabase/functions/_shared/duel-live-contract";

export function DuelLiveDevControls({ snapshot, userId, busy, command }: {
  snapshot: DuelLiveSnapshot; userId: string; busy: boolean;
  command: (command: DuelLiveCommand) => Promise<unknown>;
}) {
  const [object, setObject] = useState("Soft toy");
  const mine = snapshot.activeUserId === userId;
  const disabled = busy || !mine || !["playing", "countdown", "verifying"].includes(snapshot.phase);
  const observe = (observation: DuelLiveObservation) => void command({ action: "dev_observation", observation });
  return <View style={styles.stack}>
    <Text style={ui.caption}>Simulated match only. These inputs never count as AI results.</Text>
    {snapshot.gameId === "pawrange" ? <>
      <TextInput accessibilityLabel="Simulated object name" value={object} onChangeText={setObject} maxLength={100} editable={!busy} autoCapitalize="sentences" returnKeyType="done" style={styles.input} />
      <View style={styles.row}>{["S", "M", "L", "XL"].map((label, index) => <GameButton key={label} label={label} secondary disabled={disabled || !object.trim()} style={styles.option}
        onPress={() => observe({ visibility: "clear", posture: "stand", mouthRelation: "held_in_mouth", humanSupport: "not_observed", objectDescription: object.trim(), sizeLower: index + 1, sizeUpper: index + 1, sizeBasis: "object_absolute_estimate" })} />)}</View>
    </> : <>
      <Text style={ui.caption}>Send each observed pose twice, at least one second apart. Timing starts at the pose transition.</Text>
      <View style={styles.row}>{(["sit", "down", "stand"] as const).map(pose => <GameButton key={pose} label={pose[0].toUpperCase() + pose.slice(1)} secondary disabled={disabled} style={styles.option} onPress={() => observe({ visibility: "clear", posture: pose })} />)}</View>
    </>}
    <GameButton secondary label="Cannot see clearly" disabled={disabled} onPress={() => observe({ visibility: "obscured", posture: "unknown" })} />
  </View>;
}

const styles = StyleSheet.create({
  stack: { gap: space.md },
  row: { flexDirection: "row", gap: space.sm },
  option: { flex: 1 },
  input: { ...turnStyles.input, flex: 0 },
});
