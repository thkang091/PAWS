import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import * as Haptics from "expo-haptics";

/** One short buzz when a round starts and each time its cue changes. Null means no round is running. */
export function useGameCueHaptic(cue: string | null) {
  const previous = useRef(cue);
  useEffect(() => {
    if (previous.current === cue) return;
    previous.current = cue;
    if (cue !== null && Platform.OS !== "web") void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
  }, [cue]);
}
