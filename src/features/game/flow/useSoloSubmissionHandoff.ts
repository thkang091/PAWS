import { useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

/** Leave review as sending starts, without pausing its app-level job. */
export function useSoloSubmissionHandoff(uploadStarted: boolean, enabled: boolean, onLeave: () => void) {
  const current = useRef({ uploadStarted, enabled, onLeave });
  current.current = { uploadStarted, enabled, onLeave };
  useFocusEffect(useCallback(() => {
    if (!uploadStarted || !enabled) return;
    let focused = true, navigated = false;
    const leaveWhenActive = () => {
      if (!focused || navigated || !current.current.enabled || !current.current.uploadStarted ||
        (AppState.currentState !== null && AppState.currentState !== "active")) return;
      navigated = true;
      current.current.onLeave();
    };
    leaveWhenActive();
    const listener = AppState.addEventListener("change", leaveWhenActive);
    return () => { focused = false; listener.remove(); };
  }, [uploadStarted, enabled]));
}
