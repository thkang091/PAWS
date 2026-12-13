import { duelMatchScore100, duelMatchScoreDetail, duelTurnScore100 } from "../features/game/duel/duelTurnScore";
import { duelTurnLeaders, type DuelTurnGameId, type DuelTurnOutcome, type DuelTurnSnapshot } from "../features/game/duel/duelTurn";

const match = (gameId: DuelTurnGameId, complete = false) => ({ gameId,
  roundCount: gameId === "one-more" ? 5 : 3, phase: complete ? "complete" as const : "turn_result" as const });
const outcome = (points: number, result: DuelTurnOutcome["result"] = "pass"): DuelTurnOutcome => ({
  userId: "test-player", source: "dev", points, result, measuredMs: result === "timed" ? 3500 : null,
  errorMs: result === "timed" ? 500 : null,
});

test.each([
  ["one-more", 1, 1, 20], ["one-more", 4, 5, 80], ["one-more", 5, 5, 100],
  ["pawrange", 1, 1, 33], ["pawrange", 2, 3, 66], ["pawrange", 3, 3, 100],
  ["just-right", 100, 1, 33], ["just-right", 200, 2, 66], ["just-right", 250, 3, 83], ["just-right", 300, 3, 100],
] as const)("%s match total %i after %i turns displays %i of 100", (gameId, score, completedTurns, expected) => {
  expect(duelMatchScore100(match(gameId), { score, completedTurns })).toBe(expected);
});

test.each(["one-more", "pawrange", "just-right"] as const)("%s keeps a fixed full-match denominator during play", gameId => {
  const score = gameId === "just-right" ? 100 : 1;
  expect(duelMatchScore100(match(gameId), { score, completedTurns: 1 })).toBeLessThan(100);
  expect(duelMatchScore100(match(gameId), { score: 0, completedTurns: 0 })).toBe(0);
  expect(duelMatchScore100(match(gameId, true), { score, completedTurns: 1 })).toBeNull();
});

test("Pawrange's two-round walkthrough is still progress toward three toys", () => {
  const players = [{ score: 2, completedTurns: 2 }, { score: 1, completedTurns: 2 }];
  expect(players.map(player => duelMatchScore100(match("pawrange"), player))).toEqual([66, 33]);
  expect(duelMatchScoreDetail("pawrange", players[0])).toBe("2 / 3 toys returned");
  expect(players.map(player => duelMatchScore100(match("pawrange", true), player))).toEqual([null, null]);
  expect(duelMatchScore100({ ...match("pawrange"), roundCount: 2 }, players[0])).toBeNull();
});

test.each([
  ["one-more", 1, "pass", 100], ["one-more", 0, "fail", 0],
  ["pawrange", 1, "pass", 100], ["pawrange", 0, "fail", 0],
  ["just-right", 0, "fail", 0], ["just-right", 0, "timed", 0],
  ["just-right", 50, "timed", 50], ["just-right", 100, "timed", 100],
] as const)("%s %s-point %s turn displays %s of 100", (gameId, points, result, expected) => {
  expect(duelTurnScore100(gameId, outcome(points, result))).toBe(expected);
});

test("invalid totals are unavailable instead of being clamped into a perfect score", () => {
  for (const score of [-1, NaN, Infinity, 1.5, 6]) expect(duelMatchScore100(match("one-more"), { score, completedTurns: 5 })).toBeNull();
  expect(duelMatchScore100(match("just-right"), { score: 101, completedTurns: 1 })).toBeNull();
  expect(duelMatchScore100(match("pawrange"), { score: 3, completedTurns: 4 })).toBeNull();
  expect(duelMatchScore100({ ...match("one-more"), roundCount: 1 }, { score: 1, completedTurns: 1 })).toBeNull();
});

test("invalid outcomes and missing results never display an invented score", () => {
  expect(duelTurnScore100("one-more", null)).toBeNull();
  expect(duelTurnScore100("one-more", outcome(100))).toBeNull();
  expect(duelTurnScore100("one-more", outcome(1, "timed"))).toBeNull();
  expect(duelTurnScore100("one-more", outcome(1, "fail"))).toBeNull();
  expect(duelTurnScore100("just-right", outcome(1, "pass"))).toBeNull();
  expect(duelTurnScore100("just-right", outcome(101, "timed"))).toBeNull();
  expect(duelTurnScore100("just-right", { ...outcome(50, "timed"), source: "ai" } as unknown as DuelTurnOutcome)).toBeNull();
});

test("rounding never changes the authoritative ordering and raw timing remains visible", () => {
  const players = [{ userId: "a", score: 249, completedTurns: 3 }, { userId: "b", score: 250, completedTurns: 3 }];
  const snapshot = { ...match("just-right", true), players } as DuelTurnSnapshot;
  expect(players.map(player => duelMatchScore100(snapshot, player))).toEqual([83, 83]);
  expect(duelTurnLeaders(snapshot).map(player => player.userId)).toEqual(["b"]);
  expect(duelMatchScoreDetail("just-right", players[1])).toBe("250 / 300 timing points");
  expect(players.map(player => player.score)).toEqual([249, 250]);
});
