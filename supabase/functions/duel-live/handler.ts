import type { DuelLiveCommand, DuelLiveEnvironment, DuelLiveFrame, DuelLiveMode, DuelLiveSnapshot, DuelLiveState } from "../_shared/duel-live-contract.ts";
import { applyDuelLiveObservation, claimDuelLiveEpoch, reduceDuelLive, toDuelLiveSnapshot } from "../_shared/duel-live-rules.ts";
import { createDuelGeminiObserver, decodeDuelJpeg, DUEL_GEMINI_LIMITS, DUEL_GEMINI_MODEL, DUEL_GEMINI_PROMPT_VERSION, parseDuelGeminiImage,
  type DuelGeminiObserver, type DuelGeminiSocket } from "../_shared/duel-live-gemini.ts";

export interface DuelLiveStorePort {
  load(roomId: string, actorId: string, mode: DuelLiveMode, env: DuelLiveEnvironment): Promise<DuelLiveState>;
  update(roomId: string, actorId: string, expectedRevision: number, next: DuelLiveState, requestKey?: string): Promise<DuelLiveState>;
}
export type DuelLiveGatewayDependencies = {
  apiKey: string;
  allowDev: boolean;
  authenticate(accessToken: string): Promise<{ id: string } | null>;
  store: DuelLiveStorePort;
  createProviderSocket(url: string): DuelGeminiSocket;
  upgrade(request: Request): { socket: DuelGeminiSocket; response: Response };
  keepAlive(promise: Promise<unknown>): void;
  crypto: Pick<Crypto, "randomUUID" | "subtle" | "getRandomValues">;
  media: {
    upload(path: string, image: Uint8Array): Promise<void>;
    remove(path: string): Promise<void>;
    sign(path: string, expiresSeconds: number): Promise<string>;
  };
  now?: () => number;
  createObserver?: () => DuelGeminiObserver;
  authenticationTimeoutMs?: number;
};
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUEST_ID = /^[a-zA-Z0-9_-]{8,100}$/;
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const fail = (code: string): never => { throw new Error(`DUEL_LIVE_${code}`); };
const codeFor = (error: unknown) => error instanceof Error && /^DUEL_LIVE_[A-Z_]+$/.test(error.message) ? error.message : "DUEL_LIVE_INTERNAL";
const retryable = (code: string) => /STALE|BUSY|RATE|TIMEOUT|UNAVAILABLE|CLOSED|RECONNECT|CONNECTION|INTERNAL/.test(code);
const statusFor = (code: string) => /AUTH/.test(code) ? 401 : /NOT_MEMBER|NOT_YOUR_TURN|DEV_DISABLED/.test(code) ? 403 :
  /STALE|BUSY|CONFLICT/.test(code) ? 409 : /RATE|CAPACITY/.test(code) ? 429 : /UNAVAILABLE|TIMEOUT|INTERNAL/.test(code) ? 503 : 422;
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
async function bodyJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json") || !request.body) return fail("INVALID_REQUEST");
  const reader = request.body.getReader(), pieces: Uint8Array[] = []; let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength; if (size > 24 * 1024) { await reader.cancel(); return fail("INVALID_REQUEST"); }
      pieces.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let at = 0;
  for (const piece of pieces) { bytes.set(piece, at); at += piece.length; }
  try { const result: unknown = JSON.parse(new TextDecoder().decode(bytes)); if (object(result)) return result; } catch { /* Sanitized below. */ }
  return fail("INVALID_REQUEST");
}
function command(value: unknown): DuelLiveCommand {
  if (!object(value) || typeof value.action !== "string") return fail("INVALID_REQUEST");
  const keys: Record<string, string[]> = { get: [], configure: ["stance"], prepare: ["choice"], cancel: [], verify: ["requestId"], retry: [], skip: [], interrupt: [], dev_observation: ["observation", "capturedAtMs"] };
  if (!Object.prototype.hasOwnProperty.call(keys, value.action) || Object.keys(value).some(key => key !== "action" && !keys[value.action as string].includes(key))) return fail("INVALID_REQUEST");
  if (value.action === "configure" && !["sit", "down"].includes(String(value.stance)) ||
      value.action === "prepare" && value.choice !== undefined && !["sit", "down", "stand"].includes(String(value.choice)) ||
      value.action === "verify" && (typeof value.requestId !== "string" || !REQUEST_ID.test(value.requestId)) ||
      value.action === "dev_observation" && !object(value.observation)) return fail("INVALID_REQUEST");
  return value as DuelLiveCommand;
}
function validFramePhase(state: DuelLiveState, turnId: string, actorId: string, verificationId?: unknown): void {
  if (state.mode !== "ai") return fail("AI_MODE_REQUIRED");
  if (state.activeUserId !== actorId) return fail("NOT_YOUR_TURN");
  if (state.turnId !== turnId) return fail("STALE_TURN");
  if (state.gameId === "pawrange") {
    if (state.phase !== "verifying" || !state.verificationId || state.verificationId !== verificationId) return fail("VERIFY_REQUIRED");
  } else if (!["countdown", "playing"].includes(state.phase)) return fail("NOT_PLAYING");
}

/** Browser and mobile share this server-authoritative endpoint. No caller can post an AI verdict. */
export function createDuelLiveGateway(deps: DuelLiveGatewayDependencies) {
  const now = deps.now ?? Date.now;
  const env = (): DuelLiveEnvironment => ({ now: now(), id: () => deps.crypto.randomUUID(),
    randomInt: max => Math.floor(deps.crypto.getRandomValues(new Uint32Array(1))[0] / 0x1_0000_0000 * max) });
  const userSockets = new Map<string, { close: () => void }>();
  const requestRates = new Map<string, { at: number; count: number }>();
  const limit = (actorId: string) => {
    const stamp = now();
    for (const [id, entry] of requestRates) if (stamp - entry.at > 60_000) requestRates.delete(id);
    const prior = requestRates.get(actorId);
    if (prior && stamp - prior.at < 60_000) { if (++prior.count > 180) fail("RATE_LIMIT"); }
    else requestRates.set(actorId, { at: stamp, count: 1 });
  };
  async function update(roomId: string, actorId: string, mode: DuelLiveMode,
    transform: (state: DuelLiveState) => DuelLiveState, key?: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const state = await deps.store.load(roomId, actorId, mode, env());
      const next = transform(state);
      if (next === state) return state;
      try { return await deps.store.update(roomId, actorId, state.revision, next, key); }
      catch (error) { if (codeFor(error) !== "DUEL_LIVE_STALE" || attempt === 2) throw error; }
    }
    return fail("STALE");
  }
  const snapshot = (state: DuelLiveState, actorId: string) => toDuelLiveSnapshot(state, actorId, now());
  const modeFor = (value: unknown): DuelLiveMode => {
    if (value !== undefined && value !== "ai" && value !== "dev") return fail("INVALID_MODE");
    if (value === "dev" && !deps.allowDev) return fail("DEV_DISABLED");
    return value === "dev" ? "dev" : "ai";
  };
  const auth = async (token: unknown) => {
    if (typeof token !== "string" || token.length < 1 || token.length > 8192) return fail("AUTH_REQUIRED");
    const actor = await deps.authenticate(token); if (!actor) return fail("AUTH_REQUIRED"); limit(actor.id); return actor;
  };

  async function http(request: Request): Promise<Response> {
    const bearer = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") ?? "");
    const actor = await auth(bearer?.[1]);
    const body = await bodyJson(request);
    if (typeof body.roomId !== "string" || !UUID.test(body.roomId)) return fail("INVALID_ROOM");
    const mode = modeFor(body.mode);
    if (body.mediaRecordId !== undefined) {
      if (Object.keys(body).some(key => !["roomId", "mediaRecordId", "mode"].includes(key)) || typeof body.mediaRecordId !== "string" || !UUID.test(body.mediaRecordId)) return fail("INVALID_REQUEST");
      const state = await deps.store.load(body.roomId, actor.id, mode, env());
      if (!state.players.some(player => player.userId === actor.id)) return fail("NOT_MEMBER");
      const record = state.records.find(entry => entry.id === body.mediaRecordId);
      if (!record?.imagePath || !record.imagePath.startsWith(`${state.roomId}/${state.matchId}/`) || record.imagePath.includes("..")) return fail("MEDIA_NOT_FOUND");
      return json({ url: await deps.media.sign(record.imagePath, 60), expiresAt: now() + 60_000 });
    }
    if (Object.keys(body).some(key => !["roomId", "mode", "turnId", "command"].includes(key)) ||
        body.turnId !== undefined && (typeof body.turnId !== "string" || !UUID.test(body.turnId))) return fail("INVALID_REQUEST");
    const requested = command(body.command);
    if (requested.action !== "get" && !body.turnId) return fail("STALE_TURN");
    if (requested.action === "dev_observation" && (!deps.allowDev || mode !== "dev")) return fail("DEV_DISABLED");
    if (mode === "ai" && !deps.apiKey && ["prepare", "verify", "retry"].includes(requested.action)) return fail("AI_UNAVAILABLE");
    const state = await update(body.roomId, actor.id, mode, current => {
      if (current.mode !== mode) return fail("MODE_LOCKED");
      if (requested.action !== "get" && current.turnId !== body.turnId) {
        // Retrying a committed Verify is a read, never another object/turn.
        if (requested.action === "verify" && current.internal.requestIds.includes(requested.requestId)) return current;
        return fail("STALE_TURN");
      }
      return reduceDuelLive(current, actor.id, requested, env());
    });
    return json({ snapshot: snapshot(state, actor.id) });
  }

  function websocket(request: Request): Response {
    const { socket, response } = deps.upgrade(request);
    let done = false, authenticated = false, authenticating = false, busy = false;
    let actorId = "", roomId = "", turnId = "", epoch = "", observer: DuelGeminiObserver | null = null;
    let lastSeq = -1, lastCapture = -Infinity, lastReceived = -Infinity, frames = 0;
    let resolveLifetime!: () => void;
    const lifetime = new Promise<void>(resolve => { resolveLifetime = resolve; }); deps.keepAlive(lifetime);
    const authTimer = setTimeout(() => close("DUEL_LIVE_AUTH_REQUIRED"), deps.authenticationTimeoutMs ?? 5000);
    const sessionTimer = setTimeout(() => close("DUEL_LIVE_PROVIDER_RECONNECT"), DUEL_GEMINI_LIMITS.sessionMs);
    const send = (value: unknown) => { if (!done && socket.readyState === 1) socket.send(JSON.stringify(value)); };
    const registration = { close: () => close("DUEL_LIVE_STALE_STREAM") };
    function close(code?: string) {
      if (done) return;
      if (code) send({ type: "error", code, retryable: retryable(code) });
      done = true; clearTimeout(authTimer); clearTimeout(sessionTimer); observer?.close();
      if (userSockets.get(actorId) === registration) userSockets.delete(actorId);
      resolveLifetime();
      try { socket.close(1000, "session ended"); } catch { /* Already closed. */ }
    }
    socket.onclose = () => close(); socket.onerror = () => close("DUEL_LIVE_CONNECTION_LOST");
    socket.onmessage = event => {
      if (done) return;
      if (typeof event.data !== "string" || event.data.length > (authenticated ? 720 * 1024 : 12 * 1024)) return close("DUEL_LIVE_INVALID_REQUEST");
      let message: Record<string, unknown>;
      try { const value: unknown = JSON.parse(event.data); if (!object(value)) throw Error(); message = value; }
      catch { return close("DUEL_LIVE_INVALID_REQUEST"); }
      if (!authenticated) {
        if (authenticating || message.type !== "auth" || Object.keys(message).some(key => !["type", "accessToken", "roomId", "turnId"].includes(key)) ||
            typeof message.roomId !== "string" || !UUID.test(message.roomId) || typeof message.turnId !== "string" || !UUID.test(message.turnId)) return close("DUEL_LIVE_AUTH_REQUIRED");
        authenticating = true;
        void (async (): Promise<void> => {
          const actor = await auth(message.accessToken); if (done) return;
          if (!deps.apiKey) return fail("AI_UNAVAILABLE");
          if (userSockets.size >= 32 && !userSockets.has(actor.id)) return fail("CAPACITY");
          actorId = actor.id; roomId = message.roomId as string; turnId = message.turnId as string; epoch = deps.crypto.randomUUID();
          // Authorize before opening a paid provider session, but do not claim readiness yet.
          // An AI epoch can start the countdown, so it must mean Gemini has completed setup.
          let state = await deps.store.load(roomId, actorId, "ai", env());
          if (state.mode !== "ai") return fail("AI_MODE_REQUIRED");
          if (state.activeUserId !== actorId) return fail("NOT_YOUR_TURN");
          if (state.turnId !== turnId) return fail("STALE_TURN");
          if (!["preparing", "countdown", "playing", "verifying", "inconclusive", "interrupted"].includes(state.phase)) return fail("PHASE");
          if (done) return;
          userSockets.get(actorId)?.close(); userSockets.set(actorId, registration);
          clearTimeout(authTimer);
          observer = deps.createObserver?.() ?? createDuelGeminiObserver({ apiKey: deps.apiKey, createSocket: deps.createProviderSocket, now });
          await observer.open(); if (done) return;
          // Re-read/revalidate under CAS: membership/turn may change during provider warmup.
          state = await update(roomId, actorId, "ai", current => {
            if (done) return fail("CANCELLED");
            if (current.mode !== "ai") return fail("AI_MODE_REQUIRED");
            return claimDuelLiveEpoch(current, actorId, turnId, epoch, env());
          });
          if (done) return;
          authenticated = true; clearTimeout(authTimer);
          send({ type: "ready", epoch, serverNowMs: now(), snapshot: snapshot(state, actorId) });
        })().catch(error => close(codeFor(error)));
        return;
      }
      if (message.type === "close") return close();
      if (message.type !== "frame" || message.epoch !== epoch || Object.keys(message).some(key => !["type", "epoch", "frame", "verificationId"].includes(key))) return close("DUEL_LIVE_INVALID_REQUEST");
      if (busy) { send({ type: "frame_ack", seq: object(message.frame) ? message.frame.seq : null, status: "busy" }); return; }
      busy = true;
      void (async (): Promise<void> => {
        const received = now(), image = parseDuelGeminiImage(message.frame, received);
        if (image.seq <= lastSeq || image.capturedAtMs <= lastCapture) return fail("STALE_FRAME");
        if (received - lastReceived < DUEL_GEMINI_LIMITS.frameIntervalMs || image.capturedAtMs - lastCapture < 900) {
          send({ type: "frame_ack", seq: image.seq, status: "dropped" }); return;
        }
        if (++frames > DUEL_GEMINI_LIMITS.maximumFramesPerSession) return fail("PROVIDER_RECONNECT");
        const state = await deps.store.load(roomId, actorId, "ai", env());
        validFramePhase(state, turnId, actorId, message.verificationId);
        if (state.internal.epoch !== epoch) return fail("STALE_STREAM");
        if (state.gameId === "pawrange" && state.internal.verificationStartedAt !== null && image.capturedAtMs < state.internal.verificationStartedAt - 8000) return fail("STALE_FRAME");
        lastSeq = image.seq; lastCapture = image.capturedAtMs; lastReceived = received;
        send({ type: "frame_ack", seq: image.seq, status: "accepted" });
        const windowId = deps.crypto.randomUUID();
        const observation = await observer!.observe({ id: windowId, gameId: state.gameId, image });
        if (done) return;
        const raw = decodeDuelJpeg(image.jpegBase64);
        const digest = await deps.crypto.subtle.digest("SHA-256", Uint8Array.from(raw.bytes).buffer);
        const sha = Array.from(new Uint8Array(digest)).map(byte => byte.toString(16).padStart(2, "0")).join("");
        const frame: DuelLiveFrame = { epoch, seq: image.seq, capturedAtMs: image.capturedAtMs,
          uncertaintyMs: image.uncertaintyMs, frameId: `${epoch}:${image.seq}:${sha}`,
          model: DUEL_GEMINI_MODEL, promptVersion: DUEL_GEMINI_PROMPT_VERSION };
        if (done) return;
        let path: string | null = null, committed = false, receivedCommitResponse = false, commitAttempted = false;
        try {
          if (state.gameId === "pawrange" && observation.visibility === "clear" && observation.mouthRelation === "held_in_mouth" &&
              observation.humanSupport === "not_observed" && observation.sizeLower != null && observation.sizeUpper != null) {
            path = `${roomId}/${state.matchId}/${turnId}/${state.verificationId}/${windowId}.jpg`;
            await deps.media.upload(path, raw.bytes); frame.imagePath = path;
          }
          if (done) return;
          const next = await update(roomId, actorId, "ai", current => {
            if (done) return fail("CANCELLED");
            validFramePhase(current, turnId, actorId, message.verificationId);
            const next = applyDuelLiveObservation(current, actorId, turnId, frame, observation, env());
            commitAttempted = true;
            return next;
          }, windowId);
          receivedCommitResponse = true;
          committed = !!path && next.records.some(record => record.imagePath === path);
          send({ type: "snapshot", seq: image.seq, snapshot: snapshot(next, actorId) });
          if (next.turnId !== turnId || next.phase === "complete") close();
        } finally {
          // An RPC transport error may follow a successful commit. Never delete possibly referenced
          // evidence in that case; an orphan sweep can remove unreferenced objects later.
          if (path && (receivedCommitResponse || !commitAttempted) && !committed) await deps.media.remove(path).catch(() => undefined);
        }
      })().catch(error => {
        const code = codeFor(error); send({ type: "error", code, retryable: retryable(code) });
        if (/PROVIDER|STALE_STREAM|AUTH|NOT_MEMBER|NOT_YOUR_TURN|STALE_TURN/.test(code)) close();
      }).finally(() => { busy = false; });
    };
    return response;
  }
  return async (request: Request): Promise<Response> => {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    try {
      if (request.headers.get("upgrade")?.toLowerCase() === "websocket") return websocket(request);
      if (request.method !== "POST") return json({ error: "DUEL_LIVE_METHOD_NOT_ALLOWED" }, 405);
      return await http(request);
    } catch (error) { const code = codeFor(error); return json({ error: code }, statusFor(code)); }
  };
}
