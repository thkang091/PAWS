import type { DuelPose } from "./duelFlow";

export const DUEL_TURN_GAMES = ["one-more", "just-right", "pawrange"] as const;
export type DuelTurnGameId = typeof DUEL_TURN_GAMES[number];
export type DuelTurnPhase = "setup" | "handoff" | "countdown" | "playing" | "awaiting_result" | "turn_result" | "complete" | "interrupted";
export type DuelTurnAction = "get" | "configure" | "ready" | "start" | "dev_result" | "advance" | "retry" | "interrupt";
export type DuelTurnResult = "pass" | "fail" | "timed";
export type DuelTurnPlayer = { userId: string; dogId: string; name: string; slot: number; ready: boolean; score: number; completedTurns: number };
export type DuelTurnOutcome = { userId: string; result: DuelTurnResult; measuredMs: number | null; errorMs: number | null; points: number; source: "dev" };
export type DuelTurnSnapshot = {
  roomId: string; matchId: string; turnId: string; gameId: DuelTurnGameId; phase: DuelTurnPhase; revision: number;
  serverTime: string; hostUserId: string; meUserId: string; activeUserId: string; nextUserId: string | null;
  roundNumber: number; roundCount: number; turnNumber: number; turnCount: number;
  startsAt: string | null; endsAt: string | null;
  config: { sequence: DuelPose[]; stance: "sit" | "down"; targetSeconds: number; objects: string[] };
  players: DuelTurnPlayer[]; outcome: DuelTurnOutcome | null; verificationMode: "development"; competitive: false;
};

export function duelTurnClock(snapshot: DuelTurnSnapshot, serverNowMs: number) {
  const start = snapshot.startsAt ? Date.parse(snapshot.startsAt) : null;
  const end = snapshot.endsAt ? Date.parse(snapshot.endsAt) : null;
  return { beforeStart: start !== null && serverNowMs < start,
    countdown: start === null ? 0 : Math.max(0, Math.ceil((start - serverNowMs) / 1000)),
    remaining: end === null ? 20 : Math.min(20, Math.max(0, Math.ceil((end - serverNowMs) / 1000))),
    ended: end !== null && serverNowMs >= end };
}

export function duelTurnCue(snapshot: DuelTurnSnapshot): string {
  switch (snapshot.gameId) {
    case "one-more": return snapshot.config.sequence.map(pose => pose[0].toUpperCase() + pose.slice(1)).join(" → ");
    case "just-right": return snapshot.config.stance === "down" ? "Down, then release" : "Sit, then release";
    case "pawrange": return `Bring back ${snapshot.config.objects[snapshot.roundNumber - 1] || "the agreed object"}`;
  }
}

export const canSubmitDuelDevResult = (snapshot: DuelTurnSnapshot) => snapshot.activeUserId === snapshot.meUserId &&
  (snapshot.phase === "playing" || snapshot.phase === "awaiting_result");

/** Waiting participants leaving the app never mark the other player's attempt as failed. */
export const shouldInterruptDuelTurn = (snapshot: DuelTurnSnapshot, userId: string) =>
  snapshot.activeUserId === userId && (snapshot.phase === "countdown" || snapshot.phase === "playing");

export function duelTurnLeaders(snapshot: DuelTurnSnapshot): DuelTurnPlayer[] {
  if (snapshot.phase !== "complete") return [];
  const high = Math.max(...snapshot.players.map(player => player.score));
  return snapshot.players.filter(player => player.score === high);
}
