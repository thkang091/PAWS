/** Duel progression is independent of action recognition. These are unscored practice flows. */
export const DUEL_GAME_IDS = ["rock-paper-woof", "one-more", "just-right", "pawrange"] as const;
export type DuelGameId = typeof DUEL_GAME_IDS[number];
export type DuelPose = "sit" | "down" | "stand";
export type DuelFlowPhase = "preparing" | "countdown" | "recording" | "review" | "round_complete" | "complete" | "interrupted";
export type DuelFlowAction = "get" | "choice" | "configure" | "ready" | "capturing" | "submit" | "continue" | "interrupt" | "retry";
export type DuelFlowConfig = { sequence: DuelPose[]; stance: "sit" | "down"; targetSeconds: number; objects: string[] };
export type DuelFlowPlayer = {
  userId: string; dogId: string; name: string; choice: DuelPose | null;
  choiceLocked: boolean; cameraReady: boolean; capturing: boolean; submitted: boolean; continued: boolean;
};
export type DuelFlowSnapshot = {
  roomId: string; matchId: string; roundId: string; gameId: DuelGameId; phase: DuelFlowPhase;
  revision: number; roundNumber: number; roundCount: number; durationSeconds: number;
  startsAt: string | null; endsAt: string | null; serverTime: string; hostUserId: string; meUserId: string;
  config: DuelFlowConfig; players: DuelFlowPlayer[];
  verification: "disabled"; score: null; winnerUserId: null;
};

type DuelGame = { id: DuelGameId; title: string; subtitle: string; description: string; rounds: number };
export const DUEL_GAMES: readonly DuelGame[] = [
  { id: "rock-paper-woof", title: "가위바위멍", subtitle: "Rock, Paper, Woof", description: "Lock a pose in secret, then perform it together.", rounds: 3 },
  { id: "one-more", title: "하나 더!", subtitle: "One More!", description: "Follow the same sequence. Add one move each round.", rounds: 5 },
  { id: "just-right", title: "딱 맞춰!", subtitle: "Just Right!", description: "Hold a pose for the target time, then release it.", rounds: 3 },
  { id: "pawrange", title: "포오렌지", subtitle: "Pawrange", description: "Verify what your dog is holding. Compare your largest objects.", rounds: 3 },
];
// Preserve paused game definitions and stored snapshots while hiding new entry.
type PausedDuelGameId = "rock-paper-woof";
export const isDuelGamePaused = (id: unknown): id is PausedDuelGameId => id === "rock-paper-woof";
export const AVAILABLE_DUEL_GAMES = DUEL_GAMES.filter((game): game is DuelGame & { id: Exclude<DuelGameId, PausedDuelGameId> } => !isDuelGamePaused(game.id));
export const DEFAULT_DUEL_GAME_ID: DuelGameId = "one-more";
export const POSE_LABELS: Record<DuelPose, string> = { sit: "Sit · Rock", down: "Down · Paper", stand: "Stand · Scissors" };
export const findDuelGame = (id: string | null | undefined) => DUEL_GAMES.find(game => game.id === id);
export const isDuelGameId = (id: unknown): id is DuelGameId => DUEL_GAME_IDS.includes(id as DuelGameId);

/** Derive UI time from a server deadline, never from receipt of a Realtime event. */
export function duelClock(snapshot: DuelFlowSnapshot, serverNowMs: number) {
  const start = snapshot.startsAt ? Date.parse(snapshot.startsAt) : null;
  const end = snapshot.endsAt ? Date.parse(snapshot.endsAt) : null;
  return {
    beforeStart: start !== null && serverNowMs < start,
    countdown: start === null ? 0 : Math.max(0, Math.ceil((start - serverNowMs) / 1000)),
    remaining: end === null ? snapshot.durationSeconds : Math.min(snapshot.durationSeconds, Math.max(0, Math.ceil((end - serverNowMs) / 1000))),
    ended: end !== null && serverNowMs >= end,
  };
}

export function duelCue(snapshot: DuelFlowSnapshot): string {
  switch (snapshot.gameId) {
    case "rock-paper-woof": return POSE_LABELS[snapshot.players.find(p => p.userId === snapshot.meUserId)?.choice ?? "sit"];
    case "one-more": return snapshot.config.sequence.map(p => p[0].toUpperCase() + p.slice(1)).join(" → ");
    case "just-right": return snapshot.config.stance === "down" ? "Down, then release" : "Sit, then release";
    case "pawrange": return snapshot.config.objects[snapshot.roundNumber - 1] || "Your agreed object";
  }
}
