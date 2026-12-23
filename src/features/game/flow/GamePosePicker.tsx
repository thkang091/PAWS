import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { G, Path } from "react-native-svg";
import { CheckIcon } from "phosphor-react-native";
import { PressScale } from "@/components/ui/PressScale";
import { PawsDog } from "@/components/mascot/PawsDog";
import { FOCUS_POSES } from "@/components/mascot/focusPosePaths";
import { accent, bg, border, layout, mascot, radius, space, text, type } from "@/constants/design";
import { GameButton } from "./GameFlowUI";
import { PlayroomSheet } from "./PlayroomSheet";

export type GamePose = "sit" | "down" | "stand";
const names: Record<GamePose, string> = { sit: "Sit", down: "Down", stand: "Stand" };

type Props = {
  poses: readonly GamePose[];
  selection: readonly GamePose[];
  count: number;
  onConfirm: (poses: GamePose[]) => void;
  disabled?: boolean;
  excludedPoses?: readonly GamePose[];
  title?: string;
  hint?: string;
  confirmLabel?: string;
  sequenceOffset?: number;
};

/** Original PAWS drawings: seated communication dog, lying puppy, standing young dog. */
function PoseArt({ pose }: { pose: GamePose }) {
  if (pose !== "sit") return <PawsDog size={80} pose={pose === "down" ? "puppy" : "young"} />;
  const seated = FOCUS_POSES.communication;
  return <Svg width={72} height={64} viewBox="468 304 500 472">
    <G transform={seated.transform}>
      {seated.coat.map((d, index) => <Path key={`coat-${index}`} d={d} fill={mascot.coat} />)}
      {seated.ink.map((d, index) => <Path key={`ink-${index}`} d={d} fill={mascot.ink} />)}
    </G>
  </Svg>;
}

/** A draft is local to the sheet. Closing never changes a ready state or saved sequence. */
export function GamePosePicker({ poses, selection, count, onConfirm, disabled = false,
  excludedPoses = [], title, hint, confirmLabel, sequenceOffset = 0 }: Props) {
  const [visible, setVisible] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [draft, setDraft] = useState<(GamePose | null)[]>([]);
  useEffect(() => { if (disabled) setVisible(false); }, [disabled]);
  const open = (index: number) => {
    if (disabled) return;
    setDraft(Array.from({ length: count }, (_, slot) => selection[slot] ?? null));
    setActiveIndex(index);
    setVisible(true);
  };
  const unavailable = (pose: GamePose, index: number) => excludedPoses.includes(pose) ||
    draft[index - 1] === pose || draft[index + 1] === pose;
  const complete = draft.length === count && draft.every((pose, index) =>
    !!pose && poses.includes(pose) && !unavailable(pose, index));
  const select = (pose: GamePose) => {
    if (disabled || unavailable(pose, activeIndex)) return;
    const next = draft.slice(); next[activeIndex] = pose;
    setDraft(next);
    const empty = next.findIndex((value, index) => index > activeIndex && !value);
    const anyEmpty = next.findIndex(value => !value);
    setActiveIndex(empty >= 0 ? empty : anyEmpty >= 0 ? anyEmpty : activeIndex);
  };
  const confirm = () => {
    // Recheck current constraints because readiness or the previous move can change while open.
    if (disabled || !complete) return;
    setVisible(false);
    onConfirm(draft as GamePose[]);
  };
  return <>
    <View style={[styles.triggers, count === 1 && styles.singleTrigger]} testID="game-pose-picker">
      {Array.from({ length: count }, (_, index) => {
        const pose = selection[index], number = index + sequenceOffset + 1;
        // Empty slots sit back on the camera; a chosen move, or a single move to pick, stands out.
        const light = !!pose || count === 1;
        return <PressScale key={index} testID={`pose-picker-slot-${index + 1}`} accessibilityRole="button"
          accessibilityLabel={pose ? `Change move ${number}: ${names[pose]}` : `Choose move ${number}`}
          accessibilityHint="Opens the pose choices from the bottom"
          accessibilityState={{ disabled, expanded: visible }} disabled={disabled} onPress={() => open(index)}
          style={[styles.trigger, light && styles.lightTrigger, disabled && styles.disabled]}>
          <Text style={[styles.triggerNumber, light && styles.lightNumber]}>{number}</Text>
          <Text style={[styles.triggerLabel, light && styles.lightLabel]}>{pose ? names[pose] : "Choose"}</Text>
        </PressScale>;
      })}
    </View>
    <PlayroomSheet visible={visible} rise title={title ?? (count === 1 ? "Choose your next move" : "Choose your moves")} onClose={() => setVisible(false)}>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {count > 1 ? <View style={styles.sequence} accessibilityLabel="Draft move order">
        {draft.map((pose, index) => <PressScale key={index} testID={`pose-draft-slot-${index + 1}`}
          accessibilityRole="button" accessibilityLabel={`Edit move ${index + sequenceOffset + 1}${pose ? `: ${names[pose]}` : ""}`}
          accessibilityState={{ selected: activeIndex === index }} onPress={() => setActiveIndex(index)}
          style={[styles.sequenceSlot, activeIndex === index && styles.activeSlot]}>
          <Text style={styles.slotNumber}>{index + sequenceOffset + 1}</Text>
          <Text style={styles.slotLabel}>{pose ? names[pose] : "Choose"}</Text>
        </PressScale>)}
      </View> : null}
      <View style={styles.choiceGroup}>
        <Text accessibilityLiveRegion="polite" style={styles.chooseLabel}>Choose move {activeIndex + sequenceOffset + 1}</Text>
        <View style={styles.choices}>
          {poses.map(pose => {
            const locked = unavailable(pose, activeIndex), selected = draft[activeIndex] === pose;
            return <PressScale key={pose} testID={`pose-choice-${pose}`} accessibilityRole="button"
              accessibilityLabel={`Choose ${names[pose]} for move ${activeIndex + sequenceOffset + 1}`}
              accessibilityState={{ disabled: locked || disabled, selected }} disabled={locked || disabled}
              onPress={() => select(pose)} style={[styles.choice, selected && styles.selectedChoice, locked && styles.disabled]}>
              <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.art}><PoseArt pose={pose} /></View>
              <View style={styles.choiceName}><Text style={styles.poseLabel}>{names[pose]}</Text>
                {selected ? <CheckIcon size={16} color={text.primary} /> : null}</View>
            </PressScale>;
          })}
        </View>
        {count > 1 ? <Text style={styles.rule}>Use a different pose for neighboring moves</Text> : null}
      </View>
      <GameButton label={confirmLabel ?? (count === 1 ? "Use this move" : "Use this sequence")}
        disabled={disabled || !complete} onPress={confirm} />
    </PlayroomSheet>
  </>;
}

const styles = StyleSheet.create({
  triggers: { flexDirection: "row", gap: space.sm, width: "100%" },
  singleTrigger: { maxWidth: 160, alignSelf: "center" },
  trigger: { flex: 1, minHeight: 64, minWidth: layout.iconButton, alignItems: "center", justifyContent: "center",
    paddingVertical: space.sm, borderRadius: radius.input, backgroundColor: "rgba(16,28,21,0.66)" },
  lightTrigger: { backgroundColor: accent.soft },
  triggerNumber: { ...type.caption, color: "#D7E0D3" }, lightNumber: { color: text.secondary },
  triggerLabel: { ...type.body, fontWeight: "600", color: "#FFFFFF" }, lightLabel: { color: text.primary },
  disabled: { opacity: 0.4 },
  hint: { ...type.supporting, color: text.secondary },
  sequence: { flexDirection: "row", gap: space.sm },
  sequenceSlot: { flex: 1, minHeight: layout.controlHeight, borderWidth: 1, borderColor: border.default,
    borderRadius: radius.control, alignItems: "center", justifyContent: "center", gap: space.xs },
  activeSlot: { backgroundColor: accent.soft, borderColor: accent.deep },
  slotNumber: { ...type.caption, color: text.secondary }, slotLabel: { ...type.supporting, color: text.primary, fontWeight: "500" },
  choiceGroup: { gap: space.md }, chooseLabel: { ...type.supporting, color: text.primary, fontWeight: "500" },
  choices: { flexDirection: "row", gap: space.sm },
  choice: { flex: 1, minWidth: 0, paddingVertical: space.md, borderWidth: 1, borderColor: border.soft,
    borderRadius: radius.input, backgroundColor: bg.subtle, gap: space.sm, alignItems: "center" },
  selectedChoice: { backgroundColor: accent.soft, borderColor: accent.deep },
  art: { height: 72, justifyContent: "flex-end", alignItems: "center", width: "100%" },
  choiceName: { flexDirection: "row", minHeight: space.xl, alignItems: "center", gap: space.xs },
  poseLabel: { ...type.supporting, color: text.primary, fontWeight: "500" }, rule: { ...type.caption, color: text.secondary },
});
