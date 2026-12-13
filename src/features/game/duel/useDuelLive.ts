import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useAuth } from "@/providers/AuthProvider";
import { getSupabaseClient } from "@/lib/supabase";
import { env } from "@/config/env";
import { DuelRoomApi } from "../flow/duelRoomApi";
import { DuelLiveGate, duelLiveClockSample, duelLiveEndpoint, duelLiveError, duelLiveTerminal, parseDuelLive, requestDuelLive,
  type DuelLiveClock, type DuelLiveCommand, type DuelLiveMode, type DuelLiveSnapshot } from "./duelLiveClient";

type State = { scope: string; snapshot: DuelLiveSnapshot | null; busy: boolean; connected: boolean; error: string | null; terminal: boolean };
type Runtime = {
  scope: string; alive: boolean; active: boolean; terminal: boolean; visibility: number; gate: DuelLiveGate; sequence: number; pending: number;
  queue: Promise<unknown>; read: Promise<DuelLiveSnapshot | null> | null; aborts: Set<AbortController>;
  clock: DuelLiveClock | null;
  request: (command: DuelLiveCommand, turnId?: string | null) => Promise<DuelLiveSnapshot | null>;
  accept: (value: unknown, source?: { matchId: string; turnId: string }) => boolean;
};

export function useDuelLive(roomId: string, mode: DuelLiveMode = "ai") {
  const { user, isLoading: authLoading } = useAuth(); const userId = user?.id ?? "";
  const scope = `${userId}:${roomId}:${mode}`;
  const currentScope = useRef(scope); currentScope.current = scope;
  const runtime = useRef<Runtime | null>(null);
  const [view, setView] = useState<State>({ scope, snapshot: null, busy: false, connected: false, error: null, terminal: false });
  const [serverNowMs, setServerNowMs] = useState(Date.now());
  let endpoint = "";
  try { if (env.isValid) endpoint = duelLiveEndpoint(env.data.supabaseUrl, process.env.EXPO_PUBLIC_DUEL_LIVE_URL, __DEV__); }
  catch { /* An invalid local override must not crash the game screen. */ }

  useEffect(() => {
    const client = getSupabaseClient();
    const validRoom = /^[\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(roomId);
    const issue = authLoading ? null : !userId ? "Sign in to join this game" : !validRoom ? "This game room link is invalid" :
      !client || !endpoint || !env.isValid ? "The game connection is not configured" : null;
    setView({ scope, snapshot: null, busy: false, connected: false, error: issue, terminal: !!issue && (!userId || !validRoom) });
    if (authLoading || issue || !client || !env.isValid) return;
    const apiKey = env.data.supabaseAnonKey;
    const state: Runtime = { scope, alive: true, active: AppState.currentState === "active", terminal: false, visibility: 0, gate: new DuelLiveGate(), sequence: 0,
      pending: 0, queue: Promise.resolve(), read: null, aborts: new Set(), clock: null, request: async () => null, accept: () => false };
    runtime.current = state;
    const live = () => state.alive && currentScope.current === scope;
    const update = (patch: Partial<State>) => { if (live()) setView(previous => ({ ...previous, scope, ...patch })); };
    const accept = (next: DuelLiveSnapshot, seq: number, source?: { matchId: string; turnId: string }) => {
      if (!live() || state.terminal || !state.gate.accept(next, seq, source)) return false;
      update({ snapshot: next, connected: true, error: null, terminal: false }); return true;
    };
    state.accept = (value, source) => {
      if (!live() || state.terminal) return false;
      try { return accept(parseDuelLive(value, roomId, userId, mode), ++state.sequence, source); }
      catch { update({ error: "Could not read the updated game. Reconnecting" }); return false; }
    };
    state.request = async (command, turnId = null) => {
      const canRequest = () => live() && !state.terminal && (state.active || command.action === "cancel" || command.action === "interrupt");
      if (!canRequest()) return null;
      const seq = ++state.sequence, visibility = state.visibility;
      const abort = new AbortController(); state.aborts.add(abort);
      try {
        const { data } = await client.auth.getSession();
        if (!canRequest()) return null;
        if (data.session?.user.id !== userId || !data.session.access_token) throw new Error("DUEL_LIVE_AUTH_REQUIRED");
        const response = await requestDuelLive({ endpoint, accessToken: data.session.access_token, apiKey, roomId, userId, command, turnId, mode,
          signal: abort.signal, development: __DEV__ });
        if (!live() || state.terminal) return null;
        // A mutation already on the wire may finish after backgrounding. Disarm
        // it even if a newer socket revision won the response race meanwhile.
        if (["prepare", "retry", "verify"].includes(command.action) && (visibility !== state.visibility || !state.active)) {
          await state.request({ action: response.snapshot.activeUserId === userId &&
            ["countdown", "playing", "verifying"].includes(response.snapshot.phase) ? "interrupt" : "cancel" }, response.snapshot.turnId);
          return null;
        }
        const accepted = accept(response.snapshot, seq);
        const sample = duelLiveClockSample(response, state.gate.snapshot, state.clock, performance.now());
        if (sample) state.clock = sample;
        return accepted ? state.gate.snapshot : null;
      } catch (error) {
        if (live() && !state.terminal && seq >= state.sequence) {
          state.terminal = duelLiveTerminal(error);
          if (state.terminal) state.aborts.forEach(pending => pending.abort());
          update({ connected: false, error: duelLiveError(error), terminal: state.terminal });
        }
        return null;
      } finally { state.aborts.delete(abort); }
    };
    const refresh = () => {
      if (!live() || state.terminal || !state.active || state.read || state.pending) return;
      state.read = state.request({ action: "get" }).finally(() => { state.read = null; });
    };
    refresh();
    const poll = setInterval(refresh, 1250);
    const clock = setInterval(() => { if (live() && state.clock) setServerNowMs(state.clock.server + performance.now() - state.clock.local); }, 100);
    const heartbeat = setInterval(() => { if (live() && !state.terminal && state.active) void new DuelRoomApi(client).heartbeat(roomId).catch(() => {}); }, 20000);
    const listener = AppState.addEventListener("change", status => {
      state.visibility++; state.active = status === "active";
      const next = state.gate.snapshot;
      if (!state.active && next) {
        const mine = next.activeUserId === userId;
        if (mine && next.gameId !== "pawrange" && ["countdown", "playing"].includes(next.phase)) void state.request({ action: "interrupt" }, next.turnId);
        else if (next.players.find(player => player.userId === userId)?.ready) void state.request({ action: "cancel" }, next.turnId);
      } else refresh();
    });
    const channel = client.channel(`duel-live:${roomId}:${userId}`)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "duel_rooms", filter: `id=eq.${roomId}` }, refresh)
      .subscribe(status => { if (status === "SUBSCRIBED") refresh(); });
    return () => {
      state.alive = false; state.aborts.forEach(abort => abort.abort());
      listener.remove(); clearInterval(poll); clearInterval(clock); clearInterval(heartbeat); void client.removeChannel(channel);
      if (runtime.current === state) runtime.current = null;
    };
  }, [scope, roomId, userId, endpoint, mode, authLoading]);

  const command = useCallback((value: DuelLiveCommand, turnId?: string | null) => {
    const state = runtime.current;
    if (!state?.alive || state.terminal || !state.active || state.scope !== currentScope.current) return Promise.resolve(null);
    const expectedTurn = turnId ?? state.gate.snapshot?.turnId ?? null;
    state.pending++; setView(previous => ({ ...previous, busy: true }));
    const run = () => state.request(value, expectedTurn);
    const result = state.queue.then(run, run);
    state.queue = result.catch(() => null);
    return result.finally(() => { state.pending--; if (state.alive && state.scope === currentScope.current) setView(previous => ({ ...previous, busy: state.pending > 0 })); });
  }, []);
  const refresh = useCallback(() => command({ action: "get" }), [command]);
  const accept = useCallback((value: unknown, source?: { matchId: string; turnId: string }) =>
    runtime.current?.scope === currentScope.current && !!runtime.current?.accept(value, source), []);
  const frameTime = useCallback((monotonicMs: number, captureUncertainty: number) => {
    const state = runtime.current;
    if (!state?.clock || state.terminal || !state.active || state.scope !== currentScope.current ||
      performance.now() - state.clock.local > 10000 || !Number.isFinite(monotonicMs) || !Number.isFinite(captureUncertainty) ||
      monotonicMs < 0 || captureUncertainty < 0) throw new Error("DUEL_LIVE_CLOCK_NOT_READY");
    return { capturedAtMs: state.clock.server + monotonicMs - state.clock.local, uncertaintyMs: state.clock.uncertainty + captureUncertainty };
  }, []);
  const snapshot = view.scope === scope ? view.snapshot : null;
  return { ...view, snapshot, busy: view.scope !== scope || view.busy, userId, endpoint, command, refresh, accept, frameTime, serverNowMs };
}
