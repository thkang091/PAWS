import { useCallback } from "react";
import { Stack, useFocusEffect, useNavigation } from "expo-router";

import { MissingGame } from "./GameFlowUI";
import { useGameFlowParams } from "./SoloScreens";
import LongestHoldCameraScreen from "./LongestHoldCameraScreen";
import SoloVerifiedCameraScreen from "./SoloVerifiedCameraScreen";

export default function SoloCameraScreen() {
  const { game, routeParams } = useGameFlowParams();
  const navigation = useNavigation();
  const hasCamera = !!game && game.id !== "paws-says";
  // Dragging right over the camera must never go back. The game stack sits inside the root stack,
  // whose own swipe would otherwise take over and leave the games altogether.
  useFocusEffect(useCallback(() => {
    const parent = navigation.getParent();
    if (!hasCamera || !parent) return;
    parent.setOptions({ gestureEnabled: false });
    return () => parent.setOptions({ gestureEnabled: true });
  }, [navigation, hasCamera]));

  if (!hasCamera) return <MissingGame />;
  return <>
    <Stack.Screen options={{ gestureEnabled: false }} />
    {game.id === "longest-sit" ? <LongestHoldCameraScreen game={game} initialStance={routeParams.stance} />
      : <SoloVerifiedCameraScreen key={game.id} game={game} />}
  </>;
}
