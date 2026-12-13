import { MissingGame } from "./GameFlowUI";
import { useGameFlowParams } from "./SoloScreens";
import LongestHoldCameraScreen from "./LongestHoldCameraScreen";
import SoloVerifiedCameraScreen from "./SoloVerifiedCameraScreen";

export default function SoloCameraScreen() {
  const { game, routeParams } = useGameFlowParams();
  if (!game || game.id === "paws-says") return <MissingGame />;
  if (game.id === "longest-sit") return <LongestHoldCameraScreen game={game} initialStance={routeParams.stance} />;
  return <SoloVerifiedCameraScreen key={game.id} game={game} />;
}
