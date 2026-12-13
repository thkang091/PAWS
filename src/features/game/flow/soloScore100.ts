import type { SoloVideoAssessment, SoloVideoConfiguration, SoloVideoContext } from "@/features/dog-perception/video";

/** Display scale only. Authenticated receipts and their timing rules stay intact. */
export const SOLO_SCORE_VERSION = "solo-score100-v1";
const ROUND_MS = 20_000;
type GameId = SoloVideoConfiguration["gameId"];
type ScoreRule = Readonly<{
  metric: SoloVideoAssessment["metric"];
  fastestMs: number | null;
  explanation: string;
}>;
const RULES: Readonly<Record<GameId, ScoreRule>> = Object.freeze({
  "longest-sit": Object.freeze({ metric: "hold_time", fastestMs: null,
    explanation: "5 points per verified second of the first uninterrupted hold. 20 verified seconds = 100. Uncertain time is excluded." }),
  "spot-sprint": Object.freeze({ metric: "zone_hold", fastestMs: null,
    explanation: "5 points per verified second of the longest uninterrupted stay with all four paws inside. 20 verified seconds = 100." }),
  // Three 400ms holds plus four minimum 125ms transition margins.
  // These anchors are fixed: less precise video must never earn extra points.
  "trick-combo": Object.freeze({ metric: "combo_time", fastestMs: 1_700,
    explanation: "Complete all 3 tricks in order. Faster is better: 100 points at 1.7s, decreasing evenly to 0 at 20s. An incomplete or wrong-order sequence scores 0." }),
  // First 5s light cycle plus the required 400ms finish confirmation.
  "red-light-green-light": Object.freeze({ metric: "finish_time", fastestMs: 5_400,
    explanation: "Complete a red stop, obey the lights and finish on green. Faster earns more points on the 20-second round scale; 5.4s earns 100. A confirmed missed round scores 0." }),
});

export function soloScoreRule(gameId: GameId): ScoreRule {
  return RULES[gameId];
}

export type SoloScore100 = Readonly<{
  points: number | null;
  maximum: 100;
  version: typeof SOLO_SCORE_VERSION;
  explanation: string;
}>;

/** Consume an already validated assessment. This derives presentation points;
 * it never changes status, grants save authority, or manufactures a time score. */
export function scoreSoloVideo(context: SoloVideoContext, assessment: SoloVideoAssessment): SoloScore100 {
  const rule = soloScoreRule(context.configuration.gameId);
  const output = (points: number | null): SoloScore100 => Object.freeze({ points, maximum: 100,
    version: SOLO_SCORE_VERSION, explanation: rule?.explanation ?? "No score is available for this game." });
  if (!rule || assessment.metric !== rule.metric) return output(null);
  if (assessment.status === "unclear") return output(null);
  // Only an explicit, parsed not_performed verdict is a zero, never uncertainty.
  if (assessment.status === "not_performed") return output(assessment.scoreMs === null ? 0 : null);
  if (assessment.status !== "verified") return output(null);
  const ms = assessment.scoreMs;
  if (typeof ms !== "number" || !Number.isInteger(ms) || ms <= 0 || ms > ROUND_MS) return output(null);
  if (context.configuration.gameId === "trick-combo" && assessment.completedTricks !== 3) return output(null);
  if (context.configuration.gameId === "red-light-green-light" && assessment.completedRedStops < 1) return output(null);
  if (rule.fastestMs !== null && ms < rule.fastestMs) return output(null);
  const numerator = rule.fastestMs === null ? ms : ROUND_MS - ms;
  const denominator = rule.fastestMs === null ? ROUND_MS : ROUND_MS - rule.fastestMs;
  // Never round a nearly complete hold up to a perfect score.
  return output(Math.min(100, Math.max(0, Math.floor(numerator * 100 / denominator))));
}
