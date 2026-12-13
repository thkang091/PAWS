import { bestObjectLabel, completedTimingPair, duelLiveInstruction, liveRecordLabel, sizeLabel } from "../features/game/duel/duelLivePresentation";
import { createDuelLiveReview, REVIEW_FRIEND, REVIEW_HOST } from "../features/game/duel/duelLiveReviewFixtures";

test("Just Right explains the required baseline before announcing a confirmed hold", () => {
  const game = createDuelLiveReview("just-right", "prepare");
  expect(duelLiveInstruction(game.snapshot(REVIEW_HOST), REVIEW_HOST).detail).toContain("Start standing");
  game.prepareActor(REVIEW_HOST); game.prepareActor(REVIEW_FRIEND);
  expect(duelLiveInstruction(game.snapshot(REVIEW_HOST), REVIEW_HOST).detail).toContain("Start standing");
  game.advanceCue();
  expect(duelLiveInstruction(game.snapshot(REVIEW_HOST), REVIEW_HOST).title).toBe("Ask your dog to sit");
  for (const posture of ["stand", "sit", "sit"] as const) game.command(REVIEW_HOST, { action: "dev_observation", observation: { visibility: "clear", posture } });
  expect(game.state.progress.index).toBe(1);
  expect(duelLiveInstruction(game.snapshot(REVIEW_HOST), REVIEW_HOST).title).toBe("Hold, then release");
  expect(duelLiveInstruction(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND).title).toBe("Watch MJ");
});

test("One More waiting instructions follow ready state and the first player's choice", () => {
  const game = createDuelLiveReview("one-more", "prepare");
  expect(duelLiveInstruction(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND).title).toBe("MJ is choosing");
  game.command(REVIEW_HOST, { action: "prepare", choice: "sit" });
  expect(duelLiveInstruction(game.snapshot(REVIEW_HOST), REVIEW_HOST).title).toBe("Waiting for your friend");
  expect(duelLiveInstruction(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND).title).toBe("Get ready after MJ");
  game.command(REVIEW_FRIEND, { action: "prepare", choice: "down" }); game.advanceCue();
  expect(duelLiveInstruction(game.snapshot(REVIEW_FRIEND), REVIEW_FRIEND).detail).toBe("Your next move is ready");
});

test("timing comparison reveals both durations only after a pair and during idle gaps", () => {
  const game = createDuelLiveReview("just-right", "prepare");
  expect(completedTimingPair(game.snapshot(REVIEW_HOST))).toBeNull();
  game.completeTurn();
  const first = game.snapshot(REVIEW_HOST);
  expect(first.records[0].lowerMs).toBeNull(); expect(liveRecordLabel(first.records[0])).toBe("Waiting for both turns");
  expect(completedTimingPair(first)).toBeNull();
  game.completeTurn();
  const pair = completedTimingPair(game.snapshot(REVIEW_HOST));
  expect(pair?.round).toBe(1);
  expect(pair?.rows.map(row => row.name)).toEqual(["MJ", "Your friend"]);
  expect(pair?.rows.every(row => /^\d+\.\d–\d+\.\d sec$/.test(row.label))).toBe(true);
  game.prepareActor(game.state.activeUserId);
  expect(game.state.phase).toBe("countdown"); expect(completedTimingPair(game.snapshot(REVIEW_HOST))).toBeNull();
  game.advanceCue(); expect(completedTimingPair(game.snapshot(REVIEW_HOST))).toBeNull();
});

test("final timing comparison selects only the latest completed round", () => {
  const game = createDuelLiveReview("just-right", "complete");
  const pair = completedTimingPair(game.snapshot(REVIEW_FRIEND));
  expect(pair?.round).toBe(3); expect(pair?.rows).toHaveLength(2);
  expect(pair?.rows.map(row => row.userId)).toEqual([REVIEW_HOST, REVIEW_FRIEND]);
});

test("skipping Pawrange never appears as an object record or estimated zero size", () => {
  const game = createDuelLiveReview("pawrange", "prepare");
  game.command(REVIEW_HOST, { action: "skip" });
  const snapshot = game.snapshot(REVIEW_HOST);
  expect(liveRecordLabel(snapshot.lastResult!)).toBe("Turn skipped");
  expect(bestObjectLabel(snapshot, REVIEW_HOST)).toBe("—");
  const complete = createDuelLiveReview("pawrange", "complete").snapshot(REVIEW_HOST);
  expect(bestObjectLabel(complete, REVIEW_HOST)).toBe("L"); expect(bestObjectLabel(complete, REVIEW_FRIEND)).toBe("M");
  expect(duelLiveInstruction(complete, REVIEW_HOST).title).toBe("You won this game");
  expect(duelLiveInstruction(complete, REVIEW_FRIEND).title).toBe("MJ wins");
});

test("size presentation keeps uncertainty and excludes invalid exact-looking values", () => {
  expect(sizeLabel(2, 3)).toBe("M–L"); expect(sizeLabel(3, 3)).toBe("L");
  for (const [low, high] of [[0, 0], [3, 2], [1.5, 2], [1, 5], [null, null]]) expect(sizeLabel(low, high)).toBe("—");
});
