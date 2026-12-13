import type { DogPoseFrame as HoldPoseFrame } from "../../dog-perception/types";
import { classifyDogPosture } from "../../dog-perception/posture";
import { isSoloGameConfig, SOLO_GAME_POLICY, type SoloTrick } from "./soloGameVerification";

export type SoloComboLiveSnapshot = Readonly<{
  completedTricks: number;
  status: "waiting" | "tracking" | "reacquiring" | "wrong_order" | "complete";
  /** Advisory history only. It never grants final verification or a score. */
  interrupted: boolean;
  wrongOrderObserved: boolean;
}>;

/** Incremental screen guidance. Final order, visibility and timing are checked
 * independently from the saved video by verifySoloGame. Live dropouts do not
 * erase cues already shown, and can never contribute time to a later dwell. */
export function createSoloComboLiveTracker(selectedTricks: readonly SoloTrick[]) {
  if (!isSoloGameConfig({ gameId: "trick-combo", tricks: selectedTricks })) throw new Error("Choose three ordered supported tricks.");
  const tricks = [...selectedTricks];
  let snapshot: SoloComboLiveSnapshot = Object.freeze({ completedTricks: 0, status: "waiting", interrupted: false, wrongOrderObserved: false });
  let previous: { timestampMs: number; width: number; height: number } | null = null;
  let candidate: SoloTrick | null = null;
  let candidateStart: number | null = null;
  const publish = (patch: Partial<SoloComboLiveSnapshot>) => {
    snapshot = Object.freeze({ ...snapshot, ...patch });
    return snapshot;
  };
  const clearCandidate = () => { candidate = null; candidateStart = null; };
  return {
    getSnapshot: () => snapshot,
    reset() {
      previous = null; clearCandidate();
      return publish({ completedTricks: 0, status: "waiting", interrupted: false, wrongOrderObserved: false });
    },
    interrupt(): SoloComboLiveSnapshot {
      clearCandidate();
      return publish({ status: "reacquiring", interrupted: true });
    },
    push(frame: HoldPoseFrame): SoloComboLiveSnapshot {
      if (snapshot.completedTricks === 3) return snapshot;
      if (!frame || !Number.isFinite(frame.timestampMs) || frame.timestampMs < 0 ||
          previous && frame.timestampMs <= previous.timestampMs) {
        clearCandidate();
        return publish({ status: "reacquiring", interrupted: true });
      }
      const discontinuity = !!previous && (frame.timestampMs - previous.timestampMs > SOLO_GAME_POLICY.maximumSampleGapMs ||
        frame.frameWidth !== previous.width || frame.frameHeight !== previous.height);
      previous = { timestampMs: frame.timestampMs, width: frame.frameWidth, height: frame.frameHeight };
      if (discontinuity) { clearCandidate(); publish({ interrupted: true }); }
      const pose = classifyDogPosture(frame);
      if (pose === "unknown") {
        clearCandidate();
        return publish({ status: "reacquiring", interrupted: true });
      }
      if (candidate !== pose) { candidate = pose; candidateStart = frame.timestampMs; }
      if (frame.timestampMs - (candidateStart ?? frame.timestampMs) < SOLO_GAME_POLICY.postureDwellMs) {
        return publish({ status: discontinuity ? "reacquiring" : "tracking" });
      }
      if (pose === tricks[snapshot.completedTricks]) {
        const completedTricks = snapshot.completedTricks + 1;
        clearCandidate();
        return publish({ completedTricks, status: completedTricks === 3 ? "complete" : "tracking" });
      }
      if (snapshot.completedTricks > 0 && pose !== tricks[snapshot.completedTricks - 1]) {
        return publish({ status: "wrong_order", wrongOrderObserved: true });
      }
      return publish({ status: "waiting" });
    },
  };
}

export type SoloComboLiveTracker = ReturnType<typeof createSoloComboLiveTracker>;
