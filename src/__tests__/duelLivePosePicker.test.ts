import { duelLiveInstruction, oneMoreChoiceContext } from "../features/game/duel/duelLivePresentation";
import { createDuelLiveReview, REVIEW_FRIEND, REVIEW_HOST } from "../features/game/duel/duelLiveReviewFixtures";

test("One More numbers the actor's first move and the friend's next move separately", () => {
  const game = createDuelLiveReview("one-more", "prepare");
  expect(oneMoreChoiceContext(game.snapshot(REVIEW_HOST), REVIEW_HOST)).toEqual({ previousPose: null, sequenceOffset: 0 });
  game.command(REVIEW_HOST, { action: "prepare", choice: "sit" });
  expect(oneMoreChoiceContext(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND)).toEqual({ previousPose: "sit", sequenceOffset: 1 });
});

test("an expired or editable actor choice is not mistaken for the preceding move", () => {
  const game = createDuelLiveReview("one-more", "prepare");
  game.command(REVIEW_HOST, { action: "prepare", choice: "sit" });
  expect(oneMoreChoiceContext(game.snapshot(REVIEW_HOST), REVIEW_HOST)).toEqual({ previousPose: null, sequenceOffset: 0 });
  game.command(REVIEW_FRIEND, { action: "prepare", choice: "down" });
  game.completeTurn();
  expect(game.state.activeUserId).toBe(REVIEW_FRIEND);
  expect(oneMoreChoiceContext(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND)).toEqual({ previousPose: "sit", sequenceOffset: 1 });
  expect(oneMoreChoiceContext(game.snapshot(REVIEW_HOST), REVIEW_HOST)).toEqual({ previousPose: "down", sequenceOffset: 2 });
});

test("the sixth move asks the waiting player to watch rather than prepare an unused seventh", () => {
  const game = createDuelLiveReview("one-more", "prepare");
  for (let i = 0; i < 5; i++) game.completeTurn();
  if (game.state.phase === "preparing") game.prepareActor(game.state.activeUserId);
  game.advanceCue();
  const viewer = game.state.nextUserId!;
  expect(game.state.config.sequence).toHaveLength(6);
  expect(duelLiveInstruction(game.snapshot(viewer), viewer).detail).toBe("The next set starts after this turn");
});
