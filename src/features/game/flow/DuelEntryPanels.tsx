import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ArrowsClockwiseIcon, HourglassMediumIcon, PlusCircleIcon, RulerIcon } from "phosphor-react-native";
import { bg, border, radius, space, text, type } from "@/constants/design";
import { ui } from "./GameFlowUI";
import { MODE_THEME } from "./ModeHero";
import { AVAILABLE_DUEL_GAMES, type DuelGameId } from "../duel/duelFlow";

const duel = MODE_THEME.duel;

const GAME_INFO: Record<DuelGameId, { icon: ReactNode; line: string; meta: string }> = {
  "rock-paper-woof": { icon: <ArrowsClockwiseIcon size={20} color={duel.color} weight="bold" />, line: "Lock a pose in secret, then show it together", meta: "3 rounds" },
  "one-more": { icon: <PlusCircleIcon size={20} color={duel.color} weight="bold" />, line: "Repeat the sequence, then add a move", meta: "2 sets · Take turns" },
  "just-right": { icon: <HourglassMediumIcon size={20} color={duel.color} weight="bold" />, line: "Hold a pose for the shared target time", meta: "3 rounds · New target each round" },
  pawrange: { icon: <RulerIcon size={20} color={duel.color} weight="bold" />, line: "Verify what your dog is holding. Largest object wins", meta: "3 turns each · Estimated size" },
};

/** What a room can play, shown before a room exists. The host picks one once both players are ready. */
export function DuelGamesPreview() {
  return <View style={styles.section} testID="duel-games-preview">
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>Games</Text>
      <Text style={ui.small}>Host picks in the room</Text>
    </View>
    {AVAILABLE_DUEL_GAMES.map(game => {
      const info = GAME_INFO[game.id];
      return <View key={game.id} style={styles.game} accessible accessibilityLabel={`${game.title}, ${game.subtitle}. ${info.line}. ${info.meta}`}>
        <View style={styles.icon}>{info.icon}</View>
        <View style={styles.copy}>
          <View style={styles.names}>
            <Text style={ui.cardName} numberOfLines={1}>{game.title}</Text>
            <Text style={ui.small} numberOfLines={1}>{game.subtitle}</Text>
          </View>
          <Text style={ui.caption} numberOfLines={2}>{info.line}</Text>
          <Text style={styles.meta} numberOfLines={1}>{info.meta}</Text>
        </View>
      </View>;
    })}
  </View>;
}

const STEPS = [
  { title: "Create a room", detail: "You get a 6-character code and a QR." },
  { title: "Your friend joins", detail: "They scan the QR or type the code." },
  { title: "Ready, then play", detail: "Both tap ready. Take turns on the same challenge." },
];

export function DuelSteps({ remote = false }: { remote?: boolean }) {
  const steps = remote ? [
    { title: "Find a match", detail: "We look for another player for you." },
    ...STEPS.slice(2),
  ] : STEPS;
  return <View style={styles.section} testID="duel-steps">
    <Text accessibilityRole="header" style={styles.title}>How it works</Text>
    <View style={styles.steps}>
      {steps.map((step, index) => <View key={step.title} style={styles.step}>
        <View style={styles.disc}><Text style={styles.discText}>{index + 1}</Text></View>
        <View style={styles.copy}><Text style={ui.rowTitle}>{step.title}</Text><Text style={ui.small}>{step.detail}</Text></View>
      </View>)}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  header: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
  title: { fontSize: 22, lineHeight: 27, fontWeight: "800", letterSpacing: -0.5, color: text.primary },
  game: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.card, borderWidth: 1, borderColor: border.soft, backgroundColor: bg.canvas },
  icon: { width: 44, height: 44, borderRadius: 22, backgroundColor: duel.tint, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  names: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  meta: { ...type.caption, fontWeight: "700", color: duel.color },
  steps: { gap: space.md, padding: space.lg, borderRadius: radius.card, backgroundColor: duel.tint },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  disc: { width: 28, height: 28, borderRadius: 14, backgroundColor: duel.color, alignItems: "center", justifyContent: "center" },
  discText: { ...type.caption, fontWeight: "800", color: "#FFFFFF" },
});
