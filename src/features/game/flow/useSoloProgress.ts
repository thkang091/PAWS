import { useCallback, useState } from "react";
import { useFocusEffect } from "expo-router";
import { listSoloPlayRecords } from "./soloPlayRecords";
import { EMPTY_SOLO_PROGRESS, summarizeSoloProgress, type SoloProgress } from "./soloProgress";
import { usePlayOwner } from "./SoloPlayHistoryScreen";

/** Local Solo play summary for the current user and dog. Refreshes when the screen regains focus. */
export function useSoloProgress(): { progress: SoloProgress; ready: boolean } {
  const { owner, ownerKey } = usePlayOwner();
  const [state, setState] = useState<{ key: string; progress: SoloProgress } | null>(null);
  useFocusEffect(useCallback(() => {
    let active = true;
    if (!owner) return () => { active = false; };
    listSoloPlayRecords(owner).then(records => {
      if (active) setState({ key: ownerKey, progress: summarizeSoloProgress(records, Date.now()) });
    }, () => { if (active) setState({ key: ownerKey, progress: EMPTY_SOLO_PROGRESS }); });
    return () => { active = false; };
    // ownerKey captures the owner's identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownerKey]));
  const current = state && state.key === ownerKey ? state : null;
  return { progress: current?.progress ?? EMPTY_SOLO_PROGRESS, ready: !!current };
}
