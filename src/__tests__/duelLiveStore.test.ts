import { createDuelLiveStore } from "../../supabase/functions/_shared/duel-live-store";
import { createDuelLiveState, reduceDuelLive } from "../../supabase/functions/_shared/duel-live-rules";
import type { DuelLiveSeed, DuelLiveState } from "../../supabase/functions/_shared/duel-live-contract";

const seed: DuelLiveSeed = { roomId: "room", launchId: "launch", gameId: "one-more", hostUserId: "a", players: [
  { userId: "a", dogId: "da", name: "A", slot: 1 }, { userId: "b", dogId: "db", name: "B", slot: 2 },
] };
const environment = () => { let serial = 0; return { now: 100000, randomInt: () => 0, id: () => `id-${++serial}` }; };

test("store loads persisted authority without regenerating random targets or changing mode", async () => {
  const env = environment(), state = createDuelLiveState(seed, "ai", env);
  const rpc = jest.fn(async () => ({ data: { seed, state }, error: null }));
  const loaded = await createDuelLiveStore({ rpc }).load("room", "b", "dev", env);
  expect(loaded).toBe(state); expect(loaded.mode).toBe("ai"); expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0]).toEqual(["duel_live_context", { target_room_id: "room", actor_id: "b" }]);
});

test("initial load accepts the already-committed winner of a creation race", async () => {
  const env = environment(), winner = createDuelLiveState(seed, "ai", env);
  const rpc = jest.fn(async (name: string) => ({ data: name === "duel_live_context" ? { seed, state: null } : winner, error: null }));
  const loaded = await createDuelLiveStore({ rpc }).load("room", "b", "dev", env);
  expect(loaded).toBe(winner); expect(loaded.mode).toBe("ai");
  expect(rpc).toHaveBeenLastCalledWith("duel_live_commit", expect.objectContaining({ expected_revision: 0, actor_id: "b" }));
});

test("store writes one revision with launch binding and preserves server conflicts", async () => {
  const env = environment(), state = createDuelLiveState(seed, "dev", env);
  const next = reduceDuelLive(state, "a", { action: "prepare", choice: "sit" }, env);
  const rpc = jest.fn(async () => ({ data: null, error: { message: "DUEL_LIVE_STALE" } }));
  const store = createDuelLiveStore({ rpc });
  await expect(store.update("other-room", "a", 1, next)).rejects.toThrow("INVALID_REVISION");
  await expect(store.update("room", "a", 2, next)).rejects.toThrow("INVALID_REVISION");
  expect(rpc).not.toHaveBeenCalled();
  await expect(store.update("room", "a", 1, next, "prepare-key")).rejects.toThrow("STALE");
  expect(rpc).toHaveBeenLastCalledWith("duel_live_commit", { target_room_id: "room", actor_id: "a", target_launch_id: "launch",
    expected_revision: 1, next_state: next, request_key: "prepare-key" });
});

test("malformed persisted state fails closed before a snapshot can be returned", async () => {
  const env = environment(), state = createDuelLiveState(seed, "ai", env);
  const broken = { ...state, internal: undefined } as unknown as DuelLiveState;
  const rpc = jest.fn(async () => ({ data: { seed, state: broken }, error: null }));
  await expect(createDuelLiveStore({ rpc }).load("room", "a", "ai", env)).rejects.toThrow("INVALID_STATE");
});
