import type { DuelTurnGameId, DuelTurnOutcome, DuelTurnPlayer, DuelTurnSnapshot } from "./duelTurn";

/** Display conversion only. Server totals and leader ordering remain authoritative. */
const RULES: Record<DuelTurnGameId, { rounds: number; turnMaximum: number; explanation: string }> = {
  "one-more": { rounds: 5, turnMaximum: 1, explanation: "Each of the five completed sequences earns 20 match points." },
  "pawrange": { rounds: 3, turnMaximum: 1, explanation: "Each of the three returned toys contributes one third of the match score." },
  "just-right": { rounds: 3, turnMaximum: 100, explanation: "The match score averages the three timing scores. Closer to each target earns more points." },
};
const whole = (value: number) => Number.isFinite(value) && Number.isInteger(value) && value >= 0;

export function duelMatchScore100(
  match: Pick<DuelTurnSnapshot, "gameId" | "roundCount" | "phase">,
  player: Pick<DuelTurnPlayer, "score" | "completedTurns">,
): number | null {
  const rule = RULES[match.gameId];
  if (!rule || match.roundCount !== rule.rounds || !whole(player.score) || !whole(player.completedTurns) ||
    player.completedTurns > rule.rounds || player.score > player.completedTurns * rule.turnMaximum ||
    match.phase === "complete" && player.completedTurns !== rule.rounds) return null;
  // Always use the whole match, including turns not played yet. A perfect first
  // turn must not look like a completed 100-point match.
  return Math.floor(player.score * 100 / (rule.rounds * rule.turnMaximum));
}

export function duelTurnScore100(gameId: DuelTurnGameId, outcome: DuelTurnOutcome | null): number | null {
  const rule = RULES[gameId];
  if (!rule || !outcome || outcome.source !== "dev" || !whole(outcome.points) || outcome.points > rule.turnMaximum ||
    outcome.result === "fail" && outcome.points !== 0 ||
    gameId === "just-right" && outcome.result === "pass" ||
    gameId !== "just-right" && (outcome.result === "timed" || outcome.result === "pass" && outcome.points !== 1)) return null;
  return Math.floor(outcome.points * 100 / rule.turnMaximum);
}

export const duelMatchScoreRule = (gameId: DuelTurnGameId): string => RULES[gameId].explanation;

export function duelMatchScoreDetail(gameId: DuelTurnGameId, player: Pick<DuelTurnPlayer, "score">): string {
  const rule = RULES[gameId];
  return gameId === "just-right" ? `${player.score} / ${rule.rounds * rule.turnMaximum} timing points`
    : `${player.score} / ${rule.rounds} ${gameId === "one-more" ? "sequences passed" : "toys returned"}`;
}
