import { createDuelLiveReview, REVIEW_HOST } from "../features/game/duel/duelLiveReviewFixtures";

test.each(["one-more", "just-right", "pawrange"] as const)("%s review snapshots are real reducer transitions", game => {
  const initial = createDuelLiveReview(game, "prepare");
  expect(initial.snapshot(REVIEW_HOST).phase).toBe("preparing");
  expect(initial.state.records).toHaveLength(0);
  const playing = createDuelLiveReview(game, "playing");
  expect(playing.state.phase).toBe(game === "pawrange" ? "verifying" : "playing");
  const second = createDuelLiveReview(game, "second");
  expect(second.state.activeUserId).not.toBe(REVIEW_HOST); expect(second.state.records).toHaveLength(1);
  const countdown = createDuelLiveReview(game, "countdown");
  expect(countdown.state.phase).toBe(game === "pawrange" ? "verifying" : "countdown");
  const handoff = createDuelLiveReview(game, "handoff");
  expect(handoff.state.activeUserId).not.toBe(REVIEW_HOST);
  expect(handoff.state.records).toHaveLength(1);
  const next = createDuelLiveReview(game, "next");
  // Just Right alternates the opening player between rounds.
  expect(next.state.activeUserId).toBe(game === "just-right" ? "review-friend" : REVIEW_HOST);
  expect(next.state.records).toHaveLength(2);
  if (game === "one-more") expect(next.state.config.sequence).toHaveLength(3);
  else expect(next.state.roundNumber).toBe(2);
  const complete = createDuelLiveReview(game, "complete");
  expect(complete.state.phase).toBe("complete");
  expect(complete.state.mode).toBe("dev"); expect(complete.state.result).not.toBeNull();
  expect("internal" in complete.snapshot(REVIEW_HOST)).toBe(false);
});
