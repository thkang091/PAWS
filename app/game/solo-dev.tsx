import { useLocalSearchParams } from "expo-router";
import { MissingGame } from "@/features/game/flow/GameFlowUI";
import SoloVerifiedCameraScreen, { type SoloCameraPreview } from "@/features/game/flow/SoloVerifiedCameraScreen";
import { findPlayGame } from "@/features/game/flow/gameFlow";
import type { SoloFramingSnapshot } from "@/features/game/flow/soloFramingGuide";

const searching: SoloFramingSnapshot = { phase: "centering", hint: "Bring your dog to the center",
  distance: "unknown", visibility: "unknown", position: "unknown" };
const tracked: SoloFramingSnapshot = { phase: "tracking", box: { x: .24, y: .30, width: .50, height: .28 },
  hint: null, distance: "good", visibility: "good", position: "good" };
// These rectangles are explicit display fixtures, never native detection results.
const framingStates: Record<string, SoloFramingSnapshot> = {
  searching, tracking: tracked, detected: tracked,
  adjust: { ...tracked, box: { x: .85, y: .42, width: .10, height: .10 }, hint: "Move a little closer", distance: "adjust", position: "adjust" },
  reacquiring: { ...tracked, hint: null, distance: "unknown", visibility: "unknown", position: "unknown" },
  lost: { ...searching, phase: "lost", hint: "Bring your dog back into view" },
  unavailable: { ...searching, phase: "unavailable", hint: "Dog tracking unavailable" },
};

// Explicit rendering fixtures: never record, verify or write a personal result.
export default function SoloDevelopmentScreen() {
  const params = useLocalSearchParams<{ gameId?: string; stage?: string; framing?: string }>();
  const game = findPlayGame(params.gameId);
  if (!__DEV__ || !game || game.id === "longest-sit" || game.id === "paws-says") return <MissingGame />;
  const polygon = [{ x: .22, y: .37 }, { x: .78, y: .37 }, { x: .82, y: .58 }, { x: .18, y: .58 }];
  const activePreview = ["ready", "running", "red", "complete"].includes(params.stage ?? "");
  const framingState = params.framing ?? (activePreview ? "tracking" : params.stage ?? "searching");
  const framing = framingStates[framingState] ?? searching;
  const fixtures: Record<string, SoloCameraPreview> = {
    setup: { phase: "setup", framing }, target: { phase: "setup", polygon, framing },
    searching: { phase: "setup", framing: searching }, tracking: { phase: "setup", framing: tracked },
    detected: { phase: "setup", framing: tracked }, lost: { phase: "setup", framing: framingStates.lost },
    adjust: { phase: "setup", framing: framingStates.adjust }, reacquiring: { phase: "setup", framing: framingStates.reacquiring },
    unavailable: { phase: "setup", framing: framingStates.unavailable },
    ready: { phase: "countdown", polygon, framing },
    running: { phase: "running", elapsed: 6.2, completedTricks: 1, polygon, framing },
    red: { phase: "running", elapsed: 8.4, polygon, framing },
    canceled: { phase: "interrupted", polygon, framing },
    complete: { phase: "running", elapsed: 9.7, completedTricks: 3, polygon, framing },
  };
  const preview = fixtures[params.stage ?? "setup"];
  return preview ? <SoloVerifiedCameraScreen key={`${game.id}:${params.stage}:${framingState}`} game={game} preview={preview} /> : <MissingGame />;
}
