import { Redirect } from "expo-router";

const Review = __DEV__ ? require("@/features/game/duel/DuelLiveReview").DuelLiveReview : null;

export default function DuelLiveReviewRoute() {
  return Review ? <Review /> : <Redirect href="/(tabs)/game" />;
}
