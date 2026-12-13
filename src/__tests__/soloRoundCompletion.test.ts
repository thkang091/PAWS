import type { HoldCaptureTiming } from "../features/game/flow/longestHoldCapture";
import { SOLO_ROUND_SECONDS, soloTimeLimitSeconds } from "../features/game/flow/gameFlow";
import { isCompleteSoloRound } from "../features/game/flow/soloRoundCompletion";

const completed: HoldCaptureTiming = { cueVideoMs: 3100, cueUncertaintyMs: 350, elapsedSeconds: 20, capped: true };

test.each(["longest-sit", "trick-combo", "spot-sprint", "red-light-green-light"] as const)("%s uses the same 20-second completion window", gameId => {
  expect(SOLO_ROUND_SECONDS).toBe(20);
  expect(soloTimeLimitSeconds(gameId)).toBe(20);
});

test("complete capture metadata is eligible only when the actual video covers the entire round", () => {
  expect(isCompleteSoloRound(completed)).toBe(true);
  expect(isCompleteSoloRound(completed, 23100)).toBe(true);
  expect(isCompleteSoloRound(completed, 23400)).toBe(true);
  expect(isCompleteSoloRound(completed, 23099.999)).toBe(false);
  expect(isCompleteSoloRound(completed, 10000)).toBe(false);
});

test.each([undefined, null])("missing metadata %s cannot make a legacy recording eligible", timing => {
  expect(isCompleteSoloRound(timing)).toBe(false);
});

test.each([
  ["uncapped manual stop", { elapsedSeconds: 6, capped: false }],
  ["uncapped full duration", { capped: false }],
  ["old 15-second limit", { elapsedSeconds: 15 }],
  ["old 30-second limit", { elapsedSeconds: 30 }],
  ["partial just before timeout", { elapsedSeconds: 19.999 }],
  ["oversized claimed duration", { elapsedSeconds: 20.001 }],
  ["non-finite duration", { elapsedSeconds: NaN }],
  ["negative cue", { cueVideoMs: -1 }],
  ["non-finite cue", { cueVideoMs: Infinity }],
  ["negative cue uncertainty", { cueUncertaintyMs: -1 }],
  ["excessive cue uncertainty", { cueUncertaintyMs: 750.001 }],
  ["non-finite cue uncertainty", { cueUncertaintyMs: NaN }],
] as const)("rejects %s before any analysis or submission", (_name, changes) => {
  expect(isCompleteSoloRound({ ...completed, ...changes })).toBe(false);
  expect(isCompleteSoloRound({ ...completed, ...changes }, 60000)).toBe(false);
});

test.each([NaN, Infinity, -Infinity, -1, 0])("invalid native video duration %s cannot authorize review submission", durationMs => {
  expect(isCompleteSoloRound(completed, durationMs)).toBe(false);
});

test("zero cue and the inclusive uncertainty boundaries remain valid without shortening the round", () => {
  expect(isCompleteSoloRound({ ...completed, cueVideoMs: 0, cueUncertaintyMs: 0 }, 20000)).toBe(true);
  expect(isCompleteSoloRound({ ...completed, cueUncertaintyMs: 750 }, 23100)).toBe(true);
  expect(isCompleteSoloRound({ ...completed, cueUncertaintyMs: 750 }, 22350)).toBe(false);
});
