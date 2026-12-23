import { MissingGame } from "./GameFlowUI";
import { useGameFlowParams } from "./SoloScreens";
import LongestHoldCameraScreen from "./LongestHoldCameraScreen";
import SoloVerifiedCameraScreen from "./SoloVerifiedCameraScreen";
import { useNoSwipeBack } from "./useNoSwipeBack";

export default function SoloCameraScreen() {
  const { game, routeParams } = useGameFlowParams();
  const hasCamera = !!game && game.id !== "paws-says";
  useNoSwipeBack(hasCamera);
  if (!hasCamera) return <MissingGame />;
  if (game.id === "longest-sit") return <LongestHoldCameraScreen game={game} initialStance={routeParams.stance} />;
  return <SoloVerifiedCameraScreen key={game.id} game={game} />;
}
