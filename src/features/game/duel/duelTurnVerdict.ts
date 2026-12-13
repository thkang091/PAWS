import { createDuelRequestId } from "../flow/duelRoomApi";
import { canSubmitDuelDevResult, type DuelTurnResult, type DuelTurnSnapshot } from "./duelTurn";

export type DuelJudgementContext = Pick<DuelTurnSnapshot, "roomId" | "matchId" | "turnId" | "gameId" | "activeUserId" | "config" | "roundNumber">;
export type DuelJudgement = { result: DuelTurnResult; measuredMs?: number; source: "dev" | "ai" };
export type DuelJudgementEvidence = { videoUri?: string; cueStartedAtMs?: number; cueEndedAtMs?: number };

/** Future AI integration implements this port. No model, upload or invented verdict runs here. */
export interface DuelOutcomeProvider {
  readonly source: "dev" | "ai";
  evaluate(context: DuelJudgementContext, evidence: DuelJudgementEvidence, signal: AbortSignal): Promise<DuelJudgement>;
}

/** Only explicit manual input can construct a development outcome. The server calculates points. */
export function createDuelDevResult(snapshot: DuelTurnSnapshot, result: DuelTurnResult, measuredMs?: number): Record<string, unknown> {
  if (!canSubmitDuelDevResult(snapshot)) throw new Error("DUEL_TURN_NOT_YOUR_TURN");
  if (snapshot.gameId === "just-right") {
    if (result !== "timed" && result !== "fail") throw new Error("DUEL_TURN_INVALID_RESULT");
    if (result === "timed" && (!Number.isInteger(measuredMs) || measuredMs! < 0 || measuredMs! > 20000)) throw new Error("DUEL_TURN_INVALID_RESULT");
  } else if (result === "timed") throw new Error("DUEL_TURN_INVALID_RESULT");
  if (result !== "timed" && measuredMs !== undefined) throw new Error("DUEL_TURN_INVALID_RESULT");
  return { requestId: createDuelRequestId(), result, ...(result === "timed" ? { measuredMs } : {}) };
}

export const duelVerification = { mode: "development", aiAvailable: false, competitive: false } as const;
