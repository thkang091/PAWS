import { router } from "expo-router";
import { GameButton, GameHeading, GameScreen, MissingGame } from "./GameFlowUI";
import { useGameFlowParams } from "./SoloScreens";
import { getSoloRecording } from "./soloRecording";
import SoloPlayReviewScreen from "./SoloPlayReviewScreen";

/** All four Solo games share the captured-video review and server verification flow. */
export default function SoloReviewScreen() {
  const { game, params, routeParams } = useGameFlowParams();
  if (!game || game.id === "paws-says") return <MissingGame />;
  const recording = getSoloRecording(params.recordingId);
  if (!recording || recording.gameId !== game.id || recording.target !== routeParams.target) {
    return <GameScreen localSolo label={game.title} centered onBack={() => router.dismissTo("/game/challenge")}
      footer={<GameButton label="Back to setup" onPress={() => router.dismissTo({ pathname: "/game/play/[gameId]", params: routeParams })} />}>
      <GameHeading title="No recording to review" description="Start a new round to record a video." />
    </GameScreen>;
  }
  return <SoloPlayReviewScreen key={recording.id} game={game} recording={recording} routeParams={routeParams} />;
}
