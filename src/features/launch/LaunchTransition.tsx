import { usePathname } from "expo-router";
import { useEffect, useRef } from "react";
import { StyleSheet, View, useWindowDimensions } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import { accent, motion } from "@/constants/design";
import { LAUNCH_PAW_SIZE, PAW_BOX, pawLanding, type Rect } from "@/features/launch/launchGeometry";
import { finishLaunch, getLaunchTarget, useLaunchPending } from "@/features/launch/launchHandoff";
import { Paw } from "@/features/welcome/components/Paw";

/** Never hold the first screen back for longer than this while looking for where the paw lands. */
const LONGEST_WAIT = 400;
/** Frames a screen gets to show a PAWS mark before the paw just fades away. */
const FRAMES_WITHOUT_MARK = 3;

/** Critically damped: nothing was thrown, so nothing bounces. */
const SETTLE = { duration: 460, dampingRatio: 1 } as const;

/** The yellow clears once the paw is already small, so the paw never covers the screen it reveals. */
const FIELD_DELAY = 80;
const FIELD_EASING = Easing.bezier(0.4, 0, 0.2, 1);

/**
 * iOS zooms the app icon into the splash screen. This picks up from that exact picture, a paw on
 * yellow, and carries the paw into the first screen. Touches go straight through to the app.
 */
export const LaunchTransition = () => (useLaunchPending() ? <Handoff /> : null);

const Handoff = () => {
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const pathname = usePathname();

  const latest = useRef({ window, insets, pathname });
  latest.current = { window, insets, pathname };

  const field = useSharedValue(1);
  const pawOpacity = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const scale = useSharedValue(1);

  useEffect(() => {
    const startedAt = Date.now();
    let frame = 0;
    let framesWithoutMark = 0;
    let left = false;

    const fadeAway = () => {
      left = true;
      // A short fade is the Reduce Motion version, so it must still play when that setting is on.
      const timing = { duration: motion.duration.enter, easing: motion.easing.out, reduceMotion: ReduceMotion.Never };
      if (!reduceMotion) scale.value = withTiming(1.12, timing);
      pawOpacity.value = withTiming(0, timing);
      field.value = withTiming(0, timing, () => scheduleOnRN(finishLaunch));
    };

    const land = (mark: Rect) => {
      left = true;
      const to = pawLanding(mark, latest.current.window);
      field.value = withDelay(FIELD_DELAY, withTiming(0, { duration: motion.duration.reveal, easing: FIELD_EASING }));
      x.value = withSpring(to.x, SETTLE);
      y.value = withSpring(to.y, SETTLE);
      scale.value = withSpring(to.scale, SETTLE, () => scheduleOnRN(finishLaunch));
    };

    const look = () => {
      if (left) return;
      const late = Date.now() - startedAt > LONGEST_WAIT;
      const mark = getLaunchTarget();
      // "/" only redirects, so the first real screen has not appeared yet.
      const onScreen = latest.current.pathname !== "/";
      if (late || (reduceMotion && onScreen)) return fadeAway();
      if (mark) {
        mark.measureInWindow((mx, my, width, height) => {
          // The mark is first laid out before the safe area moves it below the status bar.
          if (!left && width > 0 && my >= latest.current.insets.top) land({ x: mx, y: my, width, height });
        });
      } else if (onScreen && ++framesWithoutMark > FRAMES_WITHOUT_MARK) {
        return fadeAway();
      }
      frame = requestAnimationFrame(look);
    };

    frame = requestAnimationFrame(look);
    return () => cancelAnimationFrame(frame);
  }, [field, pawOpacity, reduceMotion, scale, x, y]);

  const fieldStyle = useAnimatedStyle(() => ({ opacity: field.value }));
  const pawStyle = useAnimatedStyle(() => ({
    opacity: pawOpacity.value,
    transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }],
  }));

  return (
    <View
      style={[StyleSheet.absoluteFill, styles.center]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.field, fieldStyle]} />
      <Animated.View style={pawStyle}>
        <Paw size={LAUNCH_PAW_SIZE} viewBox={`${PAW_BOX.x} ${PAW_BOX.y} ${PAW_BOX.size} ${PAW_BOX.size}`} />
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  center: {
    alignItems: "center",
    justifyContent: "center",
  },
  field: {
    backgroundColor: accent.deep,
  },
});
