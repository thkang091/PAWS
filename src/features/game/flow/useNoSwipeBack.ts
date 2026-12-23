import { useCallback } from "react";
import { useFocusEffect, useNavigation } from "expo-router";

/**
 * Dragging right over a camera must never go back. The game stack sits inside the root stack,
 * whose own swipe would otherwise take over, so both are turned off while the screen is shown.
 */
export function useNoSwipeBack(enabled = true) {
  const navigation = useNavigation();
  useFocusEffect(useCallback(() => {
    if (!enabled) return;
    const stacks = [navigation, navigation.getParent()];
    stacks.forEach(stack => stack?.setOptions({ gestureEnabled: false }));
    return () => stacks.forEach(stack => stack?.setOptions({ gestureEnabled: true }));
  }, [navigation, enabled]));
}
