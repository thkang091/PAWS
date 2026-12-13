import { useLocalSearchParams } from "expo-router";
import { MissingGame } from "@/features/game/flow/GameFlowUI";
import LongestHoldCameraScreen, { type HoldCameraPreview } from "@/features/game/flow/LongestHoldCameraScreen";
import { findPlayGame } from "@/features/game/flow/gameFlow";
import { createSoloFramingGuide, type SoloFramingSnapshot } from "@/features/game/flow/soloFramingGuide";

// Explicit development-only rendering fixtures. No native recording, video
// verification or personal record write is reachable through this route.
export default function HoldDevelopmentScreen() {
  const params = useLocalSearchParams<{ stage?: string; framing?: string }>();
  if (!__DEV__) return <MissingGame />;
  const guide = createSoloFramingGuide();
  const searching = guide.getSnapshot();
  const tracked = guide.update({ state: "tracking", box: { x: .24, y: .34, width: .52, height: .25 }, confidence: .9, timestampMs: 0 }, 0);
  const reacquiring = guide.update({ state: "lost", confidence: 0, timestampMs: 300 }, 300);
  const adjustObservation = { state: "tracking" as const, box: { x: .85, y: .42, width: .10, height: .10 }, confidence: .9, timestampMs: 1000 };
  guide.update(adjustObservation, 1000);
  const adjust = guide.update({ ...adjustObservation, timestampMs: 1900 }, 1900);
  const lost: SoloFramingSnapshot = { phase: "lost", hint: "Bring your dog back into view", distance: "unknown", visibility: "unknown", position: "unknown" };
  const previews: Record<string, HoldCameraPreview> = {
    searching: { phase: "setup", stance: "sit", framing: searching },
    detected: { phase: "setup", stance: "sit", framing: tracked },
    tracking: { phase: "setup", stance: "sit", framing: tracked },
    adjust: { phase: "setup", stance: "sit", framing: adjust },
    reacquiring: { phase: "setup", stance: "sit", framing: reacquiring },
    lost: { phase: "setup", stance: "sit", framing: lost },
    unavailable: { phase: "setup", stance: "sit", framing: { ...searching, phase: "unavailable" } },
    ready: { phase: "countdown", stance: "sit", framing: tracked },
    sit: { phase: "running", stance: "sit", elapsed: 0.2, framing: tracked },
    down: { phase: "running", stance: "down", elapsed: 0.2, framing: tracked },
    holding: { phase: "running", stance: "down", elapsed: 8.4, live: "holding", framing: tracked },
    unclear: { phase: "running", stance: "sit", elapsed: 8.4, live: "unclear", framing: lost },
    interrupted: { phase: "interrupted", stance: "sit" },
  };
  const preview = previews[params.stage ?? "ready"];
  if (!preview) return <MissingGame />;
  const framingStates: Record<string, SoloFramingSnapshot> = { tracking: tracked, lost, searching, adjust, reacquiring,
    unavailable: { ...searching, phase: "unavailable" } };
  const framing = framingStates[params.framing ?? ""] ?? preview.framing;
  return <LongestHoldCameraScreen key={`${params.stage}:${params.framing}`} game={findPlayGame("longest-sit")!} initialStance={preview.stance} preview={{ ...preview, framing }} />;
}
