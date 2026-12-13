import { z } from "zod";
import type { DuelLiveCommand, DuelLiveMode, DuelLiveSnapshot } from "../../../../supabase/functions/_shared/duel-live-contract";

export type { DuelLiveCommand, DuelLiveMode, DuelLiveSnapshot };
const id = z.string().uuid();
const pose = z.enum(["sit", "down", "stand"]);
const time = z.number().finite().nonnegative();
const record = z.object({
  id, turnId: id, verificationId: z.string().nullable(), userId: id,
  kind: z.enum(["sequence", "timing", "object", "skip"]), status: z.enum(["valid", "failed", "inconclusive", "skipped"]),
  source: z.enum(["dev", "ai"]), round: z.number().int().positive(), set: z.number().int().positive(), at: time,
  sequenceLength: z.number().int().min(0).max(6).nullable(), lowerMs: time.nullable(), upperMs: time.nullable(),
  objectDescription: z.string().max(180).nullable(), sizeLower: z.number().int().min(1).max(4).nullable(),
  sizeUpper: z.number().int().min(1).max(4).nullable(), imagePath: z.string().max(600).nullable(),
  evidence: z.object({ capturedAtMs: time, uncertaintyMs: time.max(2000), frameId: z.string().min(1).max(300),
    model: z.string().max(100).nullable(), promptVersion: z.string().max(100).nullable(), limitations: z.array(z.string().max(300)).max(10) }).nullable(),
});
const snapshotSchema = z.object({
  roomId: id, launchId: id, matchId: id, turnId: id, revision: z.number().int().nonnegative(),
  gameId: z.enum(["one-more", "just-right", "pawrange"]), mode: z.enum(["dev", "ai"]), rulesVersion: z.literal("duel-live-v1"),
  phase: z.enum(["preparing", "countdown", "playing", "verifying", "inconclusive", "interrupted", "complete"]),
  hostUserId: id, activeUserId: id, nextUserId: id.nullable(), initialReady: z.boolean(),
  players: z.array(z.object({ userId: id, dogId: id, name: z.string().min(1).max(160), slot: z.union([z.literal(1), z.literal(2)]),
    ready: z.boolean(), choice: pose.nullable(), score: z.number().finite().nonnegative(), completedTurns: z.number().int().nonnegative() })).length(2),
  turnNumber: z.number().int().positive(), roundNumber: z.number().int().positive(), roundCount: z.number().int().positive(),
  setNumber: z.number().int().positive(), setCount: z.number().int().positive(), startsAt: time.nullable(), endsAt: time.nullable(), serverNow: time,
  config: z.object({ sequence: z.array(pose).max(6), stance: z.enum(["sit", "down"]), targetSeconds: z.number().int().min(3).max(8).nullable(), maxChainLength: z.number().int().min(1).max(6) }),
  progress: z.object({ index: z.number().int().nonnegative(), total: z.number().int().nonnegative(), observedPose: pose.nullable(),
    status: z.enum(["waiting", "observing", "unclear"]), message: z.string().max(500).nullable() }),
  verificationId: z.string().nullable(), records: z.array(record).max(100), lastResult: record.nullable(),
  result: z.object({ winnerIds: z.array(id).max(2), reason: z.enum(["complete", "tie", "unresolved"]) }).nullable(),
});

export function parseDuelLive(value: unknown, roomId: string, userId: string, mode?: DuelLiveMode): DuelLiveSnapshot {
  const next = snapshotSchema.parse(value);
  const users = new Set(next.players.map(player => player.userId));
  const validRecord = (item: z.infer<typeof record>) => users.has(item.userId) && item.source === next.mode &&
    !(item.lowerMs !== null && item.upperMs !== null && item.lowerMs > item.upperMs) &&
    !(item.sizeLower !== null && item.sizeUpper !== null && item.sizeLower > item.sizeUpper) &&
    (item.imagePath === null || item.imagePath.startsWith(`${next.roomId}/${next.matchId}/${item.turnId}/`) &&
      !item.imagePath.includes("..") && !/[\\\\?#%]/.test(item.imagePath));
  if (next.roomId !== roomId || mode !== undefined && next.mode !== mode || users.size !== 2 || !users.has(userId) ||
    !next.players.some(player => player.userId === next.hostUserId && player.slot === 1) || !users.has(next.activeUserId) ||
    new Set(next.players.map(player => player.slot)).size !== 2 || next.nextUserId !== null && (!users.has(next.nextUserId) || next.nextUserId === next.activeUserId) ||
    next.roundNumber > next.roundCount || next.setNumber > next.setCount || next.progress.index > next.progress.total ||
    (next.startsAt === null) !== (next.endsAt === null) || next.startsAt !== null && next.endsAt! < next.startsAt ||
    (next.phase === "complete") !== (next.result !== null) || next.result?.winnerIds.some(user => !users.has(user)) ||
    next.result && new Set(next.result.winnerIds).size !== next.result.winnerIds.length ||
    new Set(next.records.map(item => item.id)).size !== next.records.length || next.records.some(item => !validRecord(item)) ||
    next.lastResult !== null && (!validRecord(next.lastResult) || !next.records.some(item => JSON.stringify(item) === JSON.stringify(next.lastResult)))) {
    throw new Error("DUEL_LIVE_INVALID_RESPONSE");
  }
  // ts-jest also compiles this module without strictNullChecks; the runtime
  // schema still requires every nullable field, matching the shared contract.
  return next as DuelLiveSnapshot;
}

export class DuelLiveGate {
  snapshot: DuelLiveSnapshot | null = null;
  private retired = new Set<string>();
  private retiredTurns = new Set<string>();
  private sequence = 0;
  accept(next: DuelLiveSnapshot, sequence: number, source?: { matchId: string; turnId: string }): boolean {
    const old = this.snapshot;
    if (!Number.isSafeInteger(sequence) || sequence < 0 || this.retired.has(next.matchId) ||
      this.retiredTurns.has(`${next.matchId}:${next.turnId}`) || old && (old.roomId !== next.roomId || old.mode !== next.mode)) return false;
    // Socket callbacks carry the scope in which their connection was opened.
    // An outcome may advance that turn, but a retired socket may never change it again.
    if (source && (!old || old.matchId !== source.matchId || old.turnId !== source.turnId || next.matchId !== source.matchId)) return false;
    if (old?.matchId === next.matchId && (next.revision < old.revision || next.revision === old.revision &&
      (next.turnId !== old.turnId || sequence < this.sequence || next.serverNow < old.serverNow ||
        JSON.stringify({ ...next, serverNow: 0 }) !== JSON.stringify({ ...old, serverNow: 0 })))) return false;
    if (old?.matchId === next.matchId) {
      if (old.launchId !== next.launchId || old.gameId !== next.gameId || old.hostUserId !== next.hostUserId ||
        next.turnNumber < old.turnNumber || next.roundNumber < old.roundNumber || next.setNumber < old.setNumber ||
        old.phase === "complete" && next.phase !== "complete" || next.players.some(player =>
          !old.players.some(prior => prior.userId === player.userId && prior.dogId === player.dogId && prior.slot === player.slot))) return false;
      if (old.turnId !== next.turnId) this.retiredTurns.add(`${old.matchId}:${old.turnId}`);
    }
    if (old && old.matchId !== next.matchId) {
      if (sequence < this.sequence) return false;
      this.retired.add(old.matchId);
    }
    this.snapshot = next; this.sequence = Math.max(this.sequence, sequence); return true;
  }
}

export type DuelLiveClock = { server: number; local: number; uncertainty: number; sampleServerNow: number };

/** The HTTP snapshot is already parsed. Its time sample remains useful when
 * a newer socket revision won the state race, but only inside that same turn. */
export function duelLiveClockSample(response: { snapshot: DuelLiveSnapshot; received: number; roundTripMs: number },
  current: DuelLiveSnapshot | null, previous: DuelLiveClock | null, now: number): DuelLiveClock | null {
  const { snapshot, received, roundTripMs } = response;
  if (!current || snapshot.roomId !== current.roomId || snapshot.launchId !== current.launchId ||
    snapshot.matchId !== current.matchId || snapshot.turnId !== current.turnId || snapshot.mode !== current.mode ||
    snapshot.gameId !== current.gameId || ![received, roundTripMs, now, snapshot.serverNow].every(Number.isFinite) ||
    received < 0 || roundTripMs < 0 || roundTripMs > 3000 || now < received || now - received > 3000 ||
    snapshot.serverNow < current.serverNow - 3000 || previous &&
      (received <= previous.local || snapshot.serverNow <= previous.sampleServerNow)) return null;
  return { server: snapshot.serverNow + roundTripMs / 2, local: received, uncertainty: roundTripMs / 2 + 100,
    sampleServerNow: snapshot.serverNow };
}

export function duelLiveError(error: unknown): string {
  const code = error instanceof Error ? error.message : String(error);
  if (/NOT_DEPLOYED|NOT_CONFIGURED|FUNCTION_NOT_FOUND|404|PGRST202|42883/i.test(code)) return "This game update is not available on the server yet";
  if (/STALE|CONFLICT/.test(code)) return "The turn changed. Syncing with your friend";
  if (/AUTH|TOKEN|401/.test(code)) return "Sign in again to rejoin your game";
  if (/CLOSED|INACTIVE|NOT_FOUND|EXPIRED/.test(code)) return "This game has ended. Return to your room";
  if (/CAMERA|CAPTURE/.test(code)) return "Keep the camera open and try again";
  if (/DEV_DISABLED|MODE/.test(code)) return "This game does not allow development controls";
  if (/NOT_YOUR_TURN|ACTOR/.test(code)) return "It is your friend’s turn";
  if (/RATE|BUSY|429/.test(code)) return "Still checking. Please wait a moment";
  if (/CHOICE|POSE/.test(code)) return "Choose a different move to add";
  return "Could not connect. Your saved results are safe";
}
export const duelLiveTerminal = (error: unknown) => /DUEL_.*(?:CLOSED|INACTIVE|EXPIRED|ROOM_CHANGED|NOT_MEMBER|NOT_FOUND)|AUTH_REQUIRED|DUEL_LIVE_HTTP_401/.test(String(error));

function transportEndpoint(value: string, development = false): string {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("DUEL_LIVE_INVALID_ENDPOINT"); }
  if (url.username || url.password || url.search || url.hash || url.protocol !== "https:" &&
    !(development && url.protocol === "http:" && ["localhost", "127.0.0.1", "10.0.2.2"].includes(url.hostname))) throw new Error("DUEL_LIVE_INVALID_ENDPOINT");
  return url.toString().replace(/\/$/, "");
}

function validToken(token: string): boolean {
  return typeof token === "string" && token.length > 0 && token.length <= 8192 && !/[\s\x00-\x1f\x7f]/.test(token);
}

export function duelLiveEndpoint(supabaseUrl: string, override?: string, development = false): string {
  const value = override && development ? override : `${supabaseUrl.replace(/\/$/, "")}/functions/v1/duel-live`;
  return transportEndpoint(value, development);
}

export async function requestDuelLive(options: {
  endpoint: string; accessToken: string; apiKey: string; roomId: string; userId: string;
  command: DuelLiveCommand; turnId?: string | null; mode?: DuelLiveMode; signal?: AbortSignal;
  fetcher?: typeof fetch; development?: boolean;
}): Promise<{ snapshot: DuelLiveSnapshot; received: number; roundTripMs: number }> {
  const endpoint = transportEndpoint(options.endpoint, options.development);
  if (!validToken(options.accessToken) || !validToken(options.apiKey)) throw new Error("DUEL_LIVE_AUTH_REQUIRED");
  const started = performance.now(), abort = new AbortController();
  const cancel = () => abort.abort();
  const checkAborted = () => { if (abort.signal.aborted) throw new Error("DUEL_LIVE_REQUEST_CANCELLED"); };
  options.signal?.addEventListener("abort", cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const timer = setTimeout(cancel, 15000);
  try {
    checkAborted();
    const response = await (options.fetcher ?? fetch)(endpoint, {
      method: "POST", headers: { Authorization: `Bearer ${options.accessToken}`, apikey: options.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: options.roomId, command: options.command, turnId: options.turnId ?? undefined, mode: options.mode }), signal: abort.signal,
      redirect: "error", credentials: "omit", cache: "no-store",
    });
    checkAborted();
    if (response.redirected || response.url && new URL(response.url).origin !== new URL(endpoint).origin) throw new Error("DUEL_LIVE_INVALID_RESPONSE");
    const raw = await response.text();
    checkAborted();
    if (raw.length > 500000) throw new Error("DUEL_LIVE_INVALID_RESPONSE");
    let result: { snapshot?: unknown; error?: unknown };
    try { result = JSON.parse(raw); } catch { throw new Error(response.status === 404 ? "DUEL_LIVE_NOT_DEPLOYED" : "DUEL_LIVE_INVALID_RESPONSE"); }
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error("DUEL_LIVE_INVALID_RESPONSE");
    if (!response.ok || result.error) throw new Error(typeof result.error === "string" && /^[A-Z0-9_]+$/.test(result.error) ? result.error : `DUEL_LIVE_HTTP_${response.status}`);
    const snapshot = parseDuelLive(result.snapshot, options.roomId, options.userId, options.mode);
    const received = performance.now();
    return { snapshot, received, roundTripMs: received - started };
  } finally { clearTimeout(timer); options.signal?.removeEventListener("abort", cancel); }
}

export type LiveFrameMessage = { seq: number; capturedAtMs: number; uncertaintyMs: number; jpegBase64: string; width: number; height: number };
export type LiveSocketEvent =
  | { type: "ready"; epoch: string; serverNowMs: number; snapshot: unknown }
  | { type: "snapshot"; snapshot: unknown; seq?: number }
  | { type: "frame_ack"; seq: number; status: "accepted" | "busy" | "dropped" }
  | { type: "error"; code: string; retryable?: boolean };

const socketEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("ready"), epoch: id, serverNowMs: time, snapshot: snapshotSchema }),
  z.object({ type: z.literal("snapshot"), snapshot: snapshotSchema, seq: z.number().int().nonnegative().optional() }),
  z.object({ type: z.literal("frame_ack"), seq: z.number().int().nonnegative(), status: z.enum(["accepted", "busy", "dropped"]) }),
  z.object({ type: z.literal("error"), code: z.string().regex(/^[A-Z0-9_]{1,100}$/), retryable: z.boolean().optional() }),
]);
const frameSchema = z.object({ seq: z.number().int().nonnegative(), capturedAtMs: time, uncertaintyMs: time.max(2000),
  jpegBase64: z.string().min(32).max(Math.ceil(512 * 1024 / 3) * 4).regex(/^\/9j\/[A-Za-z0-9+/]*={0,2}$/),
  width: z.number().int().min(64).max(2048), height: z.number().int().min(64).max(2048) });

/** A lost connection is never repaired by replaying old camera frames. */
export class DuelLiveSocket {
  private socket: WebSocket | null = null;
  private epoch: string | null = null;
  private disposed = false;
  private pending: number | null = null;
  private lastSent = -Infinity;
  private lastSequence = -1;
  private lastCaptured = -Infinity;
  private matchId: string | null = null;
  private timeout: ReturnType<typeof setTimeout> | null = null;
  private ackTimeout: ReturnType<typeof setTimeout> | null = null;
  constructor(private readonly options: { endpoint: string; accessToken: string; roomId: string; turnId: string;
    onEvent: (event: LiveSocketEvent) => void; onClose: () => void; factory?: (url: string) => WebSocket; development?: boolean }) {}

  private releasePending() {
    this.pending = null;
    if (this.ackTimeout) clearTimeout(this.ackTimeout);
    this.ackTimeout = null;
  }

  private finish(notify: boolean) {
    if (this.disposed) return;
    this.disposed = true; this.epoch = null; this.releasePending();
    if (this.timeout) clearTimeout(this.timeout); this.timeout = null;
    const ws = this.socket; this.socket = null;
    if (ws) {
      ws.onopen = null; ws.onmessage = null; ws.onerror = null; ws.onclose = null;
      try { ws.close(); } catch { /* Native socket may already be gone. */ }
    }
    if (notify) this.options.onClose();
  }

  private fail(code: string) {
    if (this.disposed) return;
    try { this.options.onEvent({ type: "error", code }); } finally { this.finish(true); }
  }

  connect() {
    if (this.socket || this.disposed) return;
    let ws: WebSocket;
    try {
      const endpoint = transportEndpoint(this.options.endpoint, this.options.development);
      if (!validToken(this.options.accessToken) || !id.safeParse(this.options.roomId).success || !id.safeParse(this.options.turnId).success)
        throw new Error("DUEL_LIVE_AUTH_REQUIRED");
      ws = (this.options.factory ?? (url => new WebSocket(url)))(endpoint.replace(/^http/, "ws"));
    } catch (error) { this.fail(error instanceof Error && /^DUEL_LIVE_/.test(error.message) ? error.message : "DUEL_LIVE_CONNECTION_ERROR"); return; }
    this.socket = ws;
    this.timeout = setTimeout(() => this.fail("DUEL_LIVE_CONNECT_TIMEOUT"), 20000);
    ws.onopen = () => {
      if (this.disposed || this.socket !== ws) return;
      try { ws.send(JSON.stringify({ type: "auth", accessToken: this.options.accessToken, roomId: this.options.roomId, turnId: this.options.turnId })); }
      catch { this.fail("DUEL_LIVE_CONNECTION_ERROR"); }
    };
    ws.onmessage = event => {
      if (this.disposed || this.socket !== ws) return;
      if (typeof event.data !== "string" || event.data.length > 500000) return this.fail("DUEL_LIVE_INVALID_RESPONSE");
      let parsed: ReturnType<typeof socketEventSchema.safeParse>;
      try { parsed = socketEventSchema.safeParse(JSON.parse(event.data)); }
      catch { return this.fail("DUEL_LIVE_INVALID_RESPONSE"); }
      if (!parsed.success) return this.fail("DUEL_LIVE_INVALID_RESPONSE");
      const data = parsed.data;
      if (data.type === "ready") {
        if (this.epoch || data.snapshot.roomId !== this.options.roomId || data.snapshot.turnId !== this.options.turnId || data.snapshot.mode !== "ai")
          return this.fail("DUEL_LIVE_STALE_STREAM");
        this.epoch = data.epoch; this.matchId = data.snapshot.matchId;
        if (this.timeout) clearTimeout(this.timeout); this.timeout = null;
      } else if (data.type !== "error" && !this.epoch) return this.fail("DUEL_LIVE_AUTH_REQUIRED");
      if (data.type === "snapshot" && (data.snapshot.roomId !== this.options.roomId || data.snapshot.matchId !== this.matchId || data.snapshot.mode !== "ai"))
        return this.fail("DUEL_LIVE_STALE_STREAM");
      if (data.type === "frame_ack" && data.seq === this.pending) this.releasePending();
      if (data.type === "error") this.releasePending();
      this.options.onEvent(data);
      if (data.type === "snapshot" && (data.snapshot.turnId !== this.options.turnId || data.snapshot.phase === "complete") ||
        data.type === "error" && (!this.epoch || data.retryable === false)) this.finish(true);
    };
    ws.onerror = () => this.fail("DUEL_LIVE_CONNECTION_ERROR");
    ws.onclose = () => this.finish(true);
  }
  get ready() { return !!this.epoch && this.socket?.readyState === 1 && !this.disposed; }
  get available() { return this.ready && this.pending === null && performance.now() - this.lastSent >= 1050; }
  send(frame: LiveFrameMessage, verificationId?: string | null): boolean {
    if (!this.available || !this.socket || !this.epoch) return false;
    const parsed = frameSchema.safeParse(frame);
    if (!parsed.success || frame.seq <= this.lastSequence || frame.capturedAtMs <= this.lastCaptured ||
      verificationId != null && !/^[a-zA-Z0-9_-]{8,100}$/.test(verificationId)) return false;
    this.pending = frame.seq; this.lastSent = performance.now(); this.lastSequence = frame.seq; this.lastCaptured = frame.capturedAtMs;
    this.ackTimeout = setTimeout(() => this.fail("DUEL_LIVE_FRAME_TIMEOUT"), 10000);
    try { this.socket.send(JSON.stringify({ type: "frame", epoch: this.epoch, frame: parsed.data, ...(verificationId ? { verificationId } : {}) })); return true; }
    catch { this.fail("DUEL_LIVE_CONNECTION_ERROR"); return false; }
  }
  close() { this.finish(false); }
}
