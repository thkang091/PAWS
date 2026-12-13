import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";

import { PressScale } from "@/components/ui/PressScale";
import { layout, space, text } from "@/constants/design";
import { play, playType } from "@/features/game/look";

export type ModeTile = {
  key: string;
  title: string;
  /** A short label for what's going on (Your turn, Just you). */
  badge: string;
  /** One line of real news under the name. */
  headline: string;
  tint: string;
  art: ReactNode;
  /** A wide tile takes the whole row. */
  wide?: boolean;
  onPress: () => void;
};

/** The modes as pastel tiles, two to a row, each with its name, its news and its picture in the corner. */
export const ModeGrid = ({ tiles }: { tiles: readonly ModeTile[] }) => (
  <View style={styles.grid}>
    {tiles.map((t) => (
      <PressScale key={t.key} accessibilityRole="button" accessibilityLabel={`${t.title}. ${t.badge}. ${t.headline}`} scaleTo={0.97} onPress={t.onPress} style={[styles.tile, t.wide ? styles.wide : styles.half, { backgroundColor: t.tint }]}>
        <View style={[styles.art, t.wide && styles.artWide]} pointerEvents="none">
          {t.art}
        </View>
        <View style={t.wide ? styles.copyWide : styles.copy}>
          <View style={styles.badge}>
            <Text style={styles.badgeText} numberOfLines={1}>
              {t.badge}
            </Text>
          </View>
          <Text style={styles.title} numberOfLines={1}>
            {t.title}
          </Text>
          <Text style={styles.headline} numberOfLines={2}>
            {t.headline}
          </Text>
        </View>
      </PressScale>
    ))}
  </View>
);

const styles = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10, paddingHorizontal: layout.gutter },
  tile: { borderRadius: 22, padding: space.lg, overflow: "hidden" },
  half: { flexBasis: "46%", flexGrow: 1, minHeight: 196 },
  wide: { flexBasis: "100%", minHeight: 116 },
  art: { position: "absolute", right: 4, bottom: 4 },
  artWide: { right: 10, bottom: 8 },
  copy: { gap: 4, paddingBottom: 84 },
  copyWide: { gap: 4, width: "62%" },
  badge: { alignSelf: "flex-start", height: 22, paddingHorizontal: 8, borderRadius: 11, backgroundColor: play.card, justifyContent: "center", marginBottom: 2 },
  badgeText: { fontSize: 11, fontWeight: "800", letterSpacing: 0.2, color: text.primary },
  title: { ...playType.section, fontSize: 20 },
  headline: { fontSize: 12.5, lineHeight: 17, fontWeight: "600", color: play.muted },
});
