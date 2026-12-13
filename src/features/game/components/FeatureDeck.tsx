import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";

import { PressScale } from "@/components/ui/PressScale";
import { layout, space, text } from "@/constants/design";
import { play } from "@/features/game/look";
import type { HeroSlide } from "./HeroDeck";

const H = 210;
const GAP = 12;

/**
 * The news at the top of Game, one card at a time: a solid card in the slide's deep colour, its badge, title and line
 * on the left, its art on the right and a yellow button. Swiping snaps card by card; the dots follow.
 */
export const FeatureDeck = ({ slides }: { slides: readonly HeroSlide[] }) => {
  const { width } = useWindowDimensions();
  const cardW = width - layout.gutter * 2;
  const step = cardW + GAP;
  return (
    <ScrollView
      horizontal
      decelerationRate="fast"
      snapToInterval={step}
      disableIntervalMomentum
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: layout.gutter, gap: GAP }}
    >
      {slides.map((s, i) => (
        <PressScale key={s.key} accessibilityRole="button" accessibilityLabel={`${s.badge}. ${s.title}. ${s.line}${s.meta ? `. ${s.meta}` : ""}. ${s.cta.replace("!", "")}`} scaleTo={0.98} onPress={s.onPress} style={[styles.card, { width: cardW, backgroundColor: s.to }]}>
          <View style={styles.art} pointerEvents="none">
            {s.art}
          </View>
          <View style={styles.copy}>
            <View style={styles.badge}>
              <Text style={[styles.badgeText, { color: s.to }]} numberOfLines={1}>
                {s.badge}
              </Text>
            </View>
            <Text style={[styles.title, { color: s.ink }]} numberOfLines={2}>
              {s.title}
            </Text>
            <Text style={[styles.line, { color: s.soft }]} numberOfLines={2}>
              {s.line}
            </Text>
          </View>
          <View style={styles.foot}>
            <View style={styles.cta}>
              <Text style={styles.ctaText}>{s.cta.replace("!", "")}</Text>
            </View>
            {s.meta ? <Text style={[styles.meta, { color: s.soft }]}>{s.meta}</Text> : null}
            {slides.length > 1 ? (
              <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {slides.map((d, j) => (
                  <View key={d.key} style={[styles.dot, j === i && styles.dotOn]} />
                ))}
              </View>
            ) : null}
          </View>
        </PressScale>
      ))}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  card: { minHeight: H, borderRadius: 26, padding: space.xl, overflow: "hidden", justifyContent: "space-between", backgroundColor: play.feature },
  art: { position: "absolute", right: -6, top: 18, width: 132, height: 132, alignItems: "center", justifyContent: "center", opacity: 0.95 },
  copy: { width: "62%", gap: 6 },
  badge: { alignSelf: "flex-start", height: 24, paddingHorizontal: 9, borderRadius: 12, backgroundColor: "#FFFFFF", justifyContent: "center" },
  badgeText: { fontSize: 12, fontWeight: "800", letterSpacing: 0.2 },
  title: { fontSize: 24, lineHeight: 28, fontWeight: "800", letterSpacing: -0.6, marginTop: 4 },
  line: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  foot: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.lg },
  cta: { minHeight: 44, paddingHorizontal: 20, borderRadius: 22, backgroundColor: play.action, alignItems: "center", justifyContent: "center" },
  ctaText: { fontSize: 15, fontWeight: "800", color: text.primary },
  meta: { flex: 1, fontSize: 12, fontWeight: "800" },
  dots: { marginLeft: "auto", flexDirection: "row", gap: 5 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.4)" },
  dotOn: { width: 16, backgroundColor: "#FFFFFF" },
});
