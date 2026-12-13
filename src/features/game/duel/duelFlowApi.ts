import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { DUEL_GAME_IDS, type DuelFlowAction, type DuelFlowSnapshot } from "./duelFlow";

const pose = z.enum(["sit", "down", "stand"]);
const instant = z.string().refine(value => Number.isFinite(Date.parse(value)), "Invalid server timestamp");
const schema = z.object({
  roomId: z.string().uuid(), matchId: z.string().uuid(), roundId: z.string().uuid(), gameId: z.enum(DUEL_GAME_IDS),
  phase: z.enum(["preparing", "countdown", "recording", "review", "round_complete", "complete", "interrupted"]),
  revision: z.number().int().positive(), roundNumber: z.number().int().min(1).max(5), roundCount: z.number().int().min(1).max(5),
  durationSeconds: z.literal(20), startsAt: instant.nullable(), endsAt: instant.nullable(), serverTime: instant,
  hostUserId: z.string().uuid(), meUserId: z.string().uuid(),
  config: z.object({ sequence: z.array(pose).max(5), stance: z.enum(["sit", "down"]), targetSeconds: z.number().min(0).max(20), objects: z.array(z.string().max(60)).max(3) }),
  players: z.array(z.object({
    userId: z.string().uuid(), dogId: z.string().uuid(), name: z.string().min(1), choice: pose.nullable(),
    choiceLocked: z.boolean(), cameraReady: z.boolean(), capturing: z.boolean(), submitted: z.boolean(), continued: z.boolean(),
  })).min(1).max(2),
  verification: z.literal("disabled"), score: z.null(), winnerUserId: z.null(),
});

export function parseDuelFlow(value: unknown, roomId: string, userId: string): DuelFlowSnapshot {
  const next = schema.parse(value);
  if (next.roomId !== roomId || next.meUserId !== userId || !next.players.some(p => p.userId === userId) ||
      new Set(next.players.map(p => p.userId)).size !== next.players.length || next.roundNumber > next.roundCount) {
    throw new Error("DUEL_FLOW_INVALID_RESPONSE");
  }
  if (!["round_complete", "complete"].includes(next.phase) && next.players.some(p => p.userId !== userId && p.choice !== null)) {
    throw new Error("DUEL_FLOW_PRIVATE_CHOICE");
  }
  if ((next.startsAt === null) !== (next.endsAt === null) || (next.startsAt && next.endsAt &&
      Date.parse(next.endsAt) - Date.parse(next.startsAt) !== next.durationSeconds * 1000)) throw new Error("DUEL_FLOW_INVALID_TIMELINE");
  return next as DuelFlowSnapshot;
}

export function duelFlowError(error: unknown): string {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  if (/DUEL_GAME_PAUSED/.test(message)) return "Rock, Paper, Woof is on hold. Choose another game in your room.";
  if (/PGRST202|42883|Could not find the function/.test(message)) return "These game rounds aren’t available on this server yet.";
  if (/DUEL_.*(NOT_FOUND|CLOSED|EXPIRED|NOT_PLAYING|ROOM_CHANGED|INACTIVE)/.test(message)) return "This game has ended. Return to your room.";
  if (/DUEL_.*(STALE|ROUND_MISMATCH)/.test(message)) return "The round changed. Refreshing the game…";
  if (/DUEL_.*HOST/.test(message)) return "Only the host can set up this game.";
  if (/DUEL_.*(LOCKED|READY)/.test(message)) return "The round is already locked. Wait for your friend or restart the round.";
  if (/DUEL_.*(CONFIG|CHOICE|INVALID)/.test(message)) return "Check the game setup and try again.";
  return "Couldn’t sync the game. Check your connection and retry.";
}

export function duelFlowTerminal(error: unknown): boolean {
  const message = error && typeof error === "object" && "message" in error ? String(error.message) : "";
  return /DUEL_(?:AUTH_REQUIRED|ROOM_NOT_FOUND|ROOM_CLOSED|FLOW_NOT_FOUND|FLOW_INACTIVE|GAME_PAUSED)\b/.test(message);
}

export async function requestDuelFlow(client: SupabaseClient, roomId: string, userId: string,
  action: DuelFlowAction, roundId: string | null = null, payload: Record<string, unknown> = {}, signal?: AbortSignal) {
  const began = performance.now();
  const abort = new AbortController();
  const cancel = () => abort.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener("abort", cancel, { once: true });
  const timeout = setTimeout(() => abort.abort(), 12000);
  try {
    const { data, error } = await client.rpc("duel_flow_action", {
      target_room_id: roomId, action_name: action, expected_round_id: roundId, action_payload: payload,
    }).abortSignal(abort.signal);
    if (error) throw error;
    const received = performance.now();
    return { snapshot: parseDuelFlow(data, roomId, userId), received, roundTripMs: received - began };
  } finally { clearTimeout(timeout); signal?.removeEventListener("abort", cancel); }
}

/** Account/room-bound response gate, including late replies from a previous match. */
export class DuelFlowResponseGate {
  snapshot: DuelFlowSnapshot | null = null;
  private sequence = 0;
  accept(next: DuelFlowSnapshot, sequence: number): boolean {
    const current = this.snapshot;
    if (current && (current.roomId !== next.roomId || current.meUserId !== next.meUserId)) return false;
    if (current?.matchId === next.matchId && next.revision < current.revision) return false;
    if (current?.matchId === next.matchId && next.revision === current.revision && sequence < this.sequence) return false;
    if (current?.matchId !== next.matchId && sequence < this.sequence) return false;
    this.snapshot = next;
    this.sequence = Math.max(sequence, this.sequence);
    return true;
  }
}
