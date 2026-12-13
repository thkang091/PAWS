import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { ModeIllustration, modeAspect } from "@/features/game/components/ModeIllustration";
import { radius, space } from "@/constants/design";

/** The Solo and Duel colours from the Game tab's mode cards, so a mode keeps its look one level in. */
export const MODE_THEME = {
  solo: { color: "#3F7A5C", ink: "#FFFFFF", soft: "#D6EBDD", tint: "#EAF3ED", art: "challenge" },
  duel: { color: "#B9552F", ink: "#FFFFFF", soft: "#F8DCCF", tint: "#FBEDE6", art: "duel" },
} as const;
export type ModeThemeKey = keyof typeof MODE_THEME;

export type HeroStat = { label: string; value: string };

/** A mode's coloured banner: badge, name, one line of what it is, the mode art, and optional stats. */
export function ModeHero({ mode, badge, title, headline, stats, children }: {
  mode: ModeThemeKey; badge: string; title: string; headline: string; stats?: readonly HeroStat[]; children?: ReactNode;
}) {
  const theme = MODE_THEME[mode];
  const artWidth = 150;
  return <View style={[styles.hero, { backgroundColor: theme.color }]} testID={`${mode}-mode-hero`}>
    <View style={styles.glow} pointerEvents="none" />
    <View style={styles.art} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ModeIllustration mode={theme.art} width={artWidth} />
    </View>
    <View style={[styles.copy, { minHeight: artWidth / modeAspect(theme.art) - space.md }]}>
      <View style={styles.badge}><Text style={[styles.badgeText, { color: theme.color }]} numberOfLines={1}>{badge}</Text></View>
      <Text accessibilityRole="header" style={[styles.title, { color: theme.ink }]} numberOfLines={1}>{title}</Text>
      <Text style={[styles.headline, { color: theme.soft }]} numberOfLines={3}>{headline}</Text>
    </View>
    {stats?.length ? <View style={styles.stats}>
      {stats.map(stat => <View key={stat.label} style={styles.stat} accessible accessibilityLabel={`${stat.label}: ${stat.value}`}>
        <Text style={[styles.statValue, { color: theme.ink }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{stat.value}</Text>
        <Text style={[styles.statLabel, { color: theme.soft }]} numberOfLines={1}>{stat.label}</Text>
      </View>)}
    </View> : null}
    {children}
  </View>;
}

const styles = StyleSheet.create({
  hero: { borderRadius: 30, padding: space.xl, overflow: "hidden", gap: space.lg },
  glow: { position: "absolute", width: 240, height: 240, borderRadius: 120, right: -90, top: -60, backgroundColor: "rgba(255,255,255,0.12)" },
  art: { position: "absolute", right: space.md, top: space.xl },
  copy: { gap: 4, paddingRight: 128 },
  badge: { alignSelf: "flex-start", height: 28, paddingHorizontal: 12, borderRadius: radius.pill, backgroundColor: "#FFFFFF", justifyContent: "center", marginBottom: space.sm },
  badgeText: { fontSize: 13, fontWeight: "800" },
  title: { fontSize: 34, lineHeight: 38, fontWeight: "800", letterSpacing: -1.1 },
  headline: { fontSize: 14, lineHeight: 19, fontWeight: "700" },
  stats: { flexDirection: "row", gap: space.sm },
  stat: { flex: 1, minWidth: 0, borderRadius: 18, paddingVertical: space.md, paddingHorizontal: space.sm, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", gap: 2 },
  statValue: { fontSize: 20, lineHeight: 24, fontWeight: "800", letterSpacing: -0.4 },
  statLabel: { fontSize: 12, lineHeight: 16, fontWeight: "700" },
});
