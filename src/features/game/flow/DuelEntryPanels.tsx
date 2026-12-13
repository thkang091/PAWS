import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ArrowsClockwiseIcon, HourglassMediumIcon, PlusCircleIcon, RulerIcon } from "phosphor-react-native";
import { space, text, type } from "@/constants/design";
import { play, playType } from "@/features/game/look";
import { ui } from "./GameFlowUI";
import { AVAILABLE_DUEL_GAMES, type DuelGameId } from "../duel/duelFlow";

const glyph = (Icon: typeof RulerIcon) => <Icon size={20} color={text.primary} weight="bold" />;

const GAME_INFO: Record<DuelGameId, { icon: ReactNode; line: string; meta: string }> = {
  "rock-paper-woof": { icon: glyph(ArrowsClockwiseIcon), line: "Lock a pose in secret, then show it together", meta: "3 rounds" },
  "one-more": { icon: glyph(PlusCircleIcon), line: "Repeat the sequence, then add a move", meta: "2 sets · Take turns" },
  "just-right": { icon: glyph(HourglassMediumIcon), line: "Hold a pose for the shared target time", meta: "3 rounds · New target each round" },
  pawrange: { icon: glyph(RulerIcon), line: "Verify what your dog is holding. Largest object wins", meta: "3 turns each · Estimated size" },
};

/** What a room can play, shown before a room exists, as one list. The host picks one once both players are ready. */
export function DuelGamesPreview() {
  return <View style={styles.section} testID="duel-games-preview">
    <View style={styles.header}>
      <Text accessibilityRole="header" style={playType.section}>Games</Text>
      <Text style={ui.small}>Host picks in the room</Text>
    </View>
    <View style={styles.list}>
      {AVAILABLE_DUEL_GAMES.map((game, index) => {
        const info = GAME_INFO[game.id];
        return <View key={game.id} style={[styles.game, index > 0 && styles.divided]} accessible accessibilityLabel={`${game.title}, ${game.subtitle}. ${info.line}. ${info.meta}`}>
          <View style={styles.icon}>{info.icon}</View>
          <View style={styles.copy}>
            <View style={styles.names}>
              <Text style={styles.name} numberOfLines={1}>{game.title}</Text>
              <Text style={styles.subtitle} numberOfLines={1}>{game.subtitle}</Text>
            </View>
            <Text style={ui.small} numberOfLines={2}>{info.line}</Text>
            <Text style={styles.meta} numberOfLines={1}>{info.meta}</Text>
          </View>
        </View>;
      })}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  section: { gap: space.md },
  header: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", gap: space.sm },
  list: { borderRadius: 20, borderWidth: 1, borderColor: play.line, backgroundColor: play.card, overflow: "hidden" },
  game: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  divided: { borderTopWidth: 1, borderTopColor: play.divider },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: play.modeTint.duel, alignItems: "center", justifyContent: "center" },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  names: { flexDirection: "row", alignItems: "baseline", gap: space.sm },
  name: { fontSize: 16, lineHeight: 20, fontWeight: "800", color: text.primary },
  subtitle: { ...type.caption, fontWeight: "700", color: text.secondary, flexShrink: 1 },
  meta: { ...type.caption, fontWeight: "700", color: text.primary },
});
