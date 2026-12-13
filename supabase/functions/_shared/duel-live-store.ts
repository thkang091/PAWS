import { DUEL_LIVE_RULES_VERSION, type DuelLiveEnvironment, type DuelLiveMode, type DuelLiveSeed, type DuelLiveState } from "./duel-live-contract.ts";
import { createDuelLiveState } from "./duel-live-rules.ts";

type RpcClient = { rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> };
function stored(value: unknown): DuelLiveState {
  if (!value || typeof value !== "object") throw new Error("DUEL_LIVE_INVALID_STATE");
  const s = value as DuelLiveState;
  if (s.rulesVersion !== DUEL_LIVE_RULES_VERSION || !Number.isInteger(s.revision) || s.revision < 1 ||
    !Array.isArray(s.players) || s.players.length !== 2 || !s.internal || !["ai", "dev"].includes(s.mode))
    throw new Error("DUEL_LIVE_INVALID_STATE");
  return s;
}

/** Service client only. RPCs reject app roles and independently recheck live room membership. */
export function createDuelLiveStore(client: RpcClient) {
  async function call(name: string, args: Record<string, unknown>) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw new Error(error.message);
    return data;
  }
  async function update(roomId: string, actorId: string, expectedRevision: number, state: DuelLiveState, requestKey?: string) {
    if (state.roomId !== roomId || state.revision !== expectedRevision + 1) throw new Error("DUEL_LIVE_INVALID_REVISION");
    return stored(await call("duel_live_commit", { target_room_id: roomId, actor_id: actorId,
      target_launch_id: state.launchId, expected_revision: expectedRevision, next_state: state,
      request_key: requestKey ?? null }));
  }
  async function load(roomId: string, actorId: string, mode: DuelLiveMode, env: DuelLiveEnvironment) {
    const value = await call("duel_live_context", { target_room_id: roomId, actor_id: actorId }) as { seed: DuelLiveSeed; state: unknown };
    if (value.state) return stored(value.state);
    const initial = createDuelLiveState(value.seed, mode, env);
    return update(roomId, actorId, 0, initial);
  }
  return { load, update };
}
