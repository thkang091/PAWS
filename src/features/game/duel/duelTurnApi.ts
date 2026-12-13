import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DUEL_TURN_GAMES, type DuelTurnAction, type DuelTurnSnapshot } from "./duelTurn";

const instant = z.string().refine(value => Number.isFinite(Date.parse(value)));
const schema = z.object({
  roomId: z.string().uuid(), matchId: z.string().uuid(), turnId: z.string().uuid(), gameId: z.enum(DUEL_TURN_GAMES),
  phase: z.enum(["setup", "handoff", "countdown", "playing", "awaiting_result", "turn_result", "complete", "interrupted"]),
  revision: z.number().int().positive(), serverTime: instant,
  hostUserId: z.string().uuid(), meUserId: z.string().uuid(), activeUserId: z.string().uuid(), nextUserId: z.string().uuid().nullable(),
  roundNumber: z.number().int().min(1).max(5), roundCount: z.number().int().min(1).max(5),
  turnNumber: z.number().int().min(1).max(10), turnCount: z.number().int().min(1).max(10), startsAt: instant.nullable(), endsAt: instant.nullable(),
  config: z.object({ sequence: z.array(z.enum(["sit", "down", "stand"])).max(5), stance: z.enum(["sit", "down"]),
    targetSeconds: z.number().min(0).max(20), objects: z.array(z.string().min(1).max(60)).max(3) }),
  players: z.array(z.object({ userId: z.string().uuid(), dogId: z.string().uuid(), name: z.string().min(1),
    slot: z.number().int().min(1).max(2), ready: z.boolean(), score: z.number().int().min(0).max(500), completedTurns: z.number().int().min(0).max(5) })).length(2),
  outcome: z.object({ userId: z.string().uuid(), result: z.enum(["pass", "fail", "timed"]), measuredMs: z.number().int().min(0).max(20000).nullable(),
    errorMs: z.number().int().min(0).max(20000).nullable(), points: z.number().int().min(0).max(100), source: z.literal("dev") }).nullable(),
  verificationMode: z.literal("development"), competitive: z.literal(false),
});

export function parseDuelTurn(value: unknown, roomId: string, userId: string): DuelTurnSnapshot {
  const next = schema.parse(value);
  const users = new Set(next.players.map(player => player.userId));
  if (next.roomId !== roomId || next.meUserId !== userId || users.size !== 2 || !users.has(userId) || !users.has(next.hostUserId) ||
    !users.has(next.activeUserId) || next.nextUserId !== null && (!users.has(next.nextUserId) || next.nextUserId === next.activeUserId) ||
    new Set(next.players.map(player => player.slot)).size !== 2 || next.roundNumber !== Math.ceil(next.turnNumber / 2) ||
    next.turnCount !== next.roundCount * 2 || next.turnNumber > next.turnCount ||
    next.roundCount !== (next.gameId === "one-more" ? 5 : 3) || next.outcome && next.outcome.userId !== next.activeUserId) {
    throw new Error("DUEL_TURN_INVALID_RESPONSE");
  }
  if ((next.startsAt === null) !== (next.endsAt === null) || next.startsAt && next.endsAt && Date.parse(next.endsAt) - Date.parse(next.startsAt) !== 20000 ||
      ["countdown", "playing", "awaiting_result"].includes(next.phase) && !next.startsAt) throw new Error("DUEL_TURN_INVALID_TIMELINE");
  return next as DuelTurnSnapshot;
}

const message = (error: unknown) => error && typeof error === "object" && "message" in error ? String(error.message) : "";
export function duelTurnError(error: unknown): string {
  const value = message(error);
  if (/DUEL_GAME_PAUSED/.test(value)) return "Rock, Paper, Woof is on hold. Choose another game in your room.";
  if (/PGRST202|42883|Could not find the function/.test(value)) return "The new turn flow is not available on this server yet.";
  if (/DUEL_.*(NOT_FOUND|CLOSED|EXPIRED|INACTIVE)/.test(value)) return "This game has ended. Return to your room.";
  if (/DUEL_.*STALE/.test(value)) return "The turn changed. Syncing with your friend…";
  if (/DUEL_.*(NOT_YOUR_TURN|NOT_ACTIVE|ACTIVE_PLAYER|ACTOR)/.test(value)) return "It’s your friend’s turn. Watch their attempt.";
  if (/DUEL_.*HOST/.test(value)) return "The host sets up this game.";
  if (/DUEL_.*(ALREADY|CONFLICT|DUPLICATE)/.test(value)) return "This result was already submitted. Syncing the score…";
  if (/DUEL_.*CONFIG/.test(value)) return "Set the shared goal before getting ready.";
  if (/DUEL_.*(LOCKED|READY|PHASE)/.test(value)) return "The game has moved on. Syncing the current turn…";
  if (/DUEL_.*(INVALID|RESULT)/.test(value)) return "Check the value and try again.";
  return "Connection lost. Retry to rejoin this turn.";
}
export const duelTurnTerminal = (error: unknown) => /DUEL_(?:AUTH_REQUIRED|ROOM_NOT_FOUND|ROOM_CLOSED|TURN_NOT_FOUND|TURN_INACTIVE|GAME_PAUSED)\b/.test(message(error));

export async function requestDuelTurn(client: SupabaseClient, roomId: string, userId: string, action: DuelTurnAction,
  turnId: string | null = null, payload: Record<string, unknown> = {}, signal?: AbortSignal) {
  const began = performance.now(), abort = new AbortController();
  const cancel = () => abort.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(cancel, 12000);
  try {
    const { data, error } = await client.rpc("duel_turn_action", {
      target_room_id: roomId, action_name: action, expected_turn_id: turnId, action_payload: payload,
    }).abortSignal(abort.signal);
    if (error) throw error;
    const received = performance.now();
    return { snapshot: parseDuelTurn(data, roomId, userId), received, roundTripMs: received - began };
  } finally { clearTimeout(timeout); signal?.removeEventListener("abort", cancel); }
}

export class DuelTurnResponseGate {
  snapshot: DuelTurnSnapshot | null = null;
  private sequence = 0;
  private retired = new Set<string>();
  accept(next: DuelTurnSnapshot, sequence: number): boolean {
    const current = this.snapshot;
    if (this.retired.has(next.matchId) || current && (current.roomId !== next.roomId || current.meUserId !== next.meUserId)) return false;
    if (current?.matchId === next.matchId && (next.revision < current.revision ||
      next.revision === current.revision && (sequence < this.sequence || next.turnId !== current.turnId))) return false;
    if (current && current.matchId !== next.matchId) {
      if (sequence < this.sequence) return false;
      this.retired.add(current.matchId);
    }
    this.snapshot = next; this.sequence = Math.max(sequence, this.sequence); return true;
  }
}
