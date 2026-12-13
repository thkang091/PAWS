import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { getSupabaseClient } from "@/lib/supabase";
import { useAuth } from "@/providers/AuthProvider";
import type { DuelFlowAction, DuelFlowSnapshot } from "./duelFlow";
import { DuelFlowResponseGate, duelFlowError, duelFlowTerminal, requestDuelFlow } from "./duelFlowApi";

type View = { scope: string; snapshot: DuelFlowSnapshot | null; busy: boolean; error: string | null; connected: boolean; terminal: boolean };
type Runtime = {
  scope: string; alive: boolean; active: boolean; gate: DuelFlowResponseGate; sequence: number; acceptedSequence: number;
  visibility: number; aborts: Set<AbortController>;
  queue: Promise<boolean>; pending: number; read: Promise<boolean> | null; anchor: { server: number; local: number } | null;
  request: (action: DuelFlowAction, payload?: Record<string, unknown>, roundId?: string | null) => Promise<boolean>;
};

export function useDuelFlow(roomId: string) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const scope = `${userId ?? ""}:${roomId}`;
  const currentScope = useRef(scope); currentScope.current = scope;
  const runtime = useRef<Runtime | null>(null);
  const [view, setView] = useState<View>({ scope, snapshot: null, busy: false, error: null, connected: false, terminal: false });
  const [serverNowMs, setServerNowMs] = useState(0);

  useEffect(() => {
    const client = getSupabaseClient();
    setView({ scope, snapshot: null, busy: false, error: null, connected: false, terminal: false });
    setServerNowMs(0);
    if (!userId || !client || !/^[\da-f-]{36}$/i.test(roomId)) return;
    const state: Runtime = { scope, alive: true, active: AppState.currentState === "active", gate: new DuelFlowResponseGate(),
      sequence: 0, acceptedSequence: 0, visibility: 0, aborts: new Set(), queue: Promise.resolve(true), pending: 0, read: null, anchor: null, request: async () => false };
    runtime.current = state;
    const live = () => state.alive && currentScope.current === scope;
    const update = (change: Partial<View>) => { if (live()) setView(previous => ({ ...previous, scope, ...change })); };
    state.request = async (action, payload = {}, roundId = null) => {
      if (!live()) return false;
      const sequence = ++state.sequence;
      const abort = new AbortController(); state.aborts.add(abort);
      try {
        const result = await requestDuelFlow(client, roomId, userId, action, roundId, payload, abort.signal);
        if (!live()) return false;
        if (!state.gate.accept(result.snapshot, sequence)) return false;
        state.acceptedSequence = Math.max(sequence, state.acceptedSequence);
        // Do not turn an unusually slow sample into a large clock correction.
        if (!state.anchor || result.roundTripMs < 2000) {
          state.anchor = { server: Date.parse(result.snapshot.serverTime) + result.roundTripMs / 2, local: result.received };
          setServerNowMs(state.anchor.server);
        }
        update({ snapshot: result.snapshot, connected: true, error: null, terminal: false });
        if (action === "ready" && payload.ready === true && !state.active) {
          await state.request("interrupt", {}, result.snapshot.roundId);
          return false;
        }
        return true;
      } catch (error) {
        if (sequence >= state.acceptedSequence) update({ connected: false, error: duelFlowError(error), terminal: duelFlowTerminal(error) });
        return false;
      } finally { state.aborts.delete(abort); }
    };
    const refresh = () => {
      if (!live() || !state.active || state.pending || state.read) return;
      const read = state.request("get"); state.read = read;
      void read.finally(() => { if (state.read === read) state.read = null; });
    };
    refresh();
    const poll = setInterval(refresh, 1000);
    const clock = setInterval(() => { if (live() && state.active && state.anchor) setServerNowMs(state.anchor.server + performance.now() - state.anchor.local); }, 100);
    const heartbeat = setInterval(() => {
      if (live() && state.active) void client.rpc("heartbeat_duel_room", { target_room_id: roomId }).then(() => undefined);
    }, 20000);
    const channel = client.channel(`duel-flow:${roomId}:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "duel_rooms", filter: `id=eq.${roomId}` }, refresh)
      .subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
    const app = AppState.addEventListener("change", status => {
      state.active = status === "active";
      if (state.active) { refresh(); return; }
      state.visibility++;
      const snapshot = state.gate.snapshot;
      if (snapshot && (["countdown", "recording"].includes(snapshot.phase) || snapshot.phase === "preparing" &&
          snapshot.players.some(p => p.userId === userId && p.cameraReady))) {
        void state.queue.finally(() => { if (live()) void state.request("interrupt", {}, snapshot.roundId); });
      }
    });
    return () => {
      state.alive = false; clearInterval(poll); clearInterval(clock); clearInterval(heartbeat); app.remove();
      for (const abort of state.aborts) abort.abort();
      void client.removeChannel(channel);
      if (runtime.current === state) runtime.current = null;
    };
  }, [scope, roomId, userId]);

  const refresh = useCallback(async () => {
    const state = runtime.current;
    if (!state || state.scope !== currentScope.current || !state.alive) return false;
    if (state.read) return state.read;
    const read = state.request("get"); state.read = read;
    try { return await read; } finally { if (state.read === read) state.read = null; }
  }, []);
  const command = useCallback((action: DuelFlowAction, payload: Record<string, unknown> = {}, roundId?: string): Promise<boolean> => {
    const state = runtime.current;
    if (!state || !state.alive || state.scope !== currentScope.current) return Promise.resolve(false);
    const expected = roundId ?? state.gate.snapshot?.roundId ?? null;
    const visibility = state.visibility;
    state.pending++;
    setView(previous => ({ ...previous, busy: true }));
    const job = state.queue.catch(() => false).then(async () => {
      if (!state.alive || state.scope !== currentScope.current) return false;
      await state.read;
      if ((!state.active || visibility !== state.visibility) && action !== "interrupt" && !(action === "ready" && payload.ready === false)) return false;
      return state.request(action, payload, expected);
    });
    state.queue = job;
    void job.finally(() => {
      state.pending--;
      if (state.alive && state.scope === currentScope.current) setView(previous => ({ ...previous, busy: state.pending > 0 }));
    });
    return job;
  }, []);
  const matches = view.scope === scope;
  return { snapshot: matches ? view.snapshot : null, serverNowMs, busy: matches && view.busy,
    error: matches ? view.error : null, connected: matches && view.connected, terminal: matches && view.terminal, refresh, command };
}
