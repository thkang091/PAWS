import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet, Text, View } from "react-native";
import Animated, {
  FadeIn,
  FadeOut,
  FadeOutDown,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CoinGlyph } from "@/components/ui/StatGlyphs";
import { elevation, motion, radius, space, text, type } from "@/constants/design";
import { enter } from "@/features/care/food/enter";
import { useCareSilver } from "@/features/care/state/careSilver";

/** Clear of the tab bar and the schedule's Add button. */
const ABOVE_TABS = 104;

/** A coin and "+5" rising above the tab bar when finished care pays silver, on whichever screen is open by then. */
export const CareSilverEarned = () => {
  const earned = useCareSilver();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  // The host stays mounted so the pill can animate out.
  return (
    <View pointerEvents="none" style={[styles.host, { bottom: insets.bottom + ABOVE_TABS }]}>
      {earned ? (
        <Animated.View
          entering={reduceMotion ? FadeIn.duration(motion.duration.select) : enter({ y: 28, scale: 0.9 }, { duration: motion.duration.enter })}
          exiting={(reduceMotion ? FadeOut : FadeOutDown).duration(motion.duration.exit)}
          style={styles.pill}
        >
          <Earned amount={earned.amount} beat={earned.beat} reduceMotion={reduceMotion} />
        </Animated.View>
      ) : null}
    </View>
  );
};

const Earned = ({ amount, beat, reduceMotion }: { amount: number; beat: number; reduceMotion: boolean }) => {
  const hop = useSharedValue(0);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${amount} silver earned`);
    if (reduceMotion) return;
    // The coin hops on every payment, so a second one landing in the same moment is felt too.
    hop.value = withSequence(withTiming(1, { duration: motion.duration.select, easing: motion.easing.out }), withSpring(0, motion.spring));
  }, [amount, beat, hop, reduceMotion]);
  const coin = useAnimatedStyle(() => ({
    transform: [{ translateY: -10 * hop.value }, { rotate: `${-14 * hop.value}deg` }, { scale: 1 + 0.16 * hop.value }],
  }));
  return (
    <>
      <Animated.View style={coin}>
        <CoinGlyph size={30} tone="silver" />
      </Animated.View>
      <Text style={styles.amount}>{`+${amount}`}</Text>
    </>
  );
};

const styles = StyleSheet.create({
  host: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    height: 56,
    paddingLeft: space.lg,
    paddingRight: space.xl,
    borderRadius: radius.pill,
    backgroundColor: text.primary,
    ...elevation,
    shadowOpacity: 0.2,
  },
  amount: { ...type.sectionTitle, fontWeight: "800", color: text.inverse, fontVariant: ["tabular-nums"] },
});
