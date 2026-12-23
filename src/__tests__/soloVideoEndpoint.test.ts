/// <reference types="node" />
import { randomUUID, webcrypto } from "node:crypto";
import { createSoloVideoHandler, inspectSoloVideo, SOLO_ENDPOINT_LIMITS, SOLO_GEMINI_MODEL,
  type SoloEndpointDependencies } from "../../supabase/functions/verify-solo-video/handler";
import { parseDogVideoEvidence, parseSoloVideoContext } from "../../supabase/functions/_shared/solo-video";

// Container and fake-provider fixtures exercise endpoint protections, not animal accuracy.
const USER = "11111111-1111-4111-8111-111111111111";
const DOG = "22222222-2222-4222-8222-222222222222";
const SECRET = "test-only-provider-secret-never-return";
const context = () => ({ version: 1, recordingId: "recording-1", dogId: DOG,
  recordedAt: "2026-11-14T12:00:00.000Z", configuration: { gameId: "longest-sit", stance: "sit" },
  cueVideoMs: 0, cueUncertaintyMs: 0, videoDurationMs: 20000 });
const evidence = () => ({ schemaVersion: "paws-solo-video-evidence-v1", durationMs: 20000,
  boundaryUncertaintyMs: 250, targetDogUnambiguous: true, targetReferenceMatched: "not_required",
  segments: [{ startMs: 0, endMs: 20000, dogVisible: true, dogCount: 1, posture: "sit",
    bodyMotion: "stationary", cameraMotion: "moving", targetRelation: "not_applicable",
    targetContinuouslyIdentified: false, progressTowardTarget: "unknown", evidence: "The dog sits while the background moves.",
    visibilityLimitations: [] }] });

const box = (type: string, payload: Uint8Array) => {
  const bytes = Buffer.alloc(payload.length + 8);
  bytes.writeUInt32BE(bytes.length); bytes.write(type, 4, "ascii"); bytes.set(payload, 8);
  return bytes;
};
function mp4(options: { durationMs?: number; brand?: string; video?: boolean; version?: 0 | 1 } = {}) {
  const version = options.version ?? 0;
  const mvhd = Buffer.alloc(version ? 36 : 24);
  mvhd[0] = version;
  mvhd.writeUInt32BE(1000, version ? 20 : 12);
  if (version) mvhd.writeBigUInt64BE(BigInt(options.durationMs ?? 20000), 24);
  else mvhd.writeUInt32BE(options.durationMs ?? 20000, 16);
  const hdlr = Buffer.alloc(24); hdlr.write(options.video === false ? "soun" : "vide", 8, "ascii");
  const brand = options.brand ?? "isom";
  return Buffer.concat([box("ftyp", Buffer.from(brand + "\0\0\0\0" + brand, "binary")),
    box("moov", Buffer.concat([box("mvhd", mvhd), box("trak", box("mdia", box("hdlr", hdlr)))])),
    box("mdat", new Uint8Array([1, 2, 3, 4]))]);
}

function request(options: { context?: unknown; bytes?: Uint8Array; mime?: string; token?: string | null; extra?: boolean } = {}) {
  const form = new FormData();
  form.set("context", JSON.stringify(options.context ?? context()));
  const bytes = options.bytes ?? mp4();
  form.set("video", new Blob([Uint8Array.from(bytes).buffer], { type: options.mime ?? "video/mp4" }), "recording.mp4");
  if (options.extra) form.set("model", "client-supplied-model");
  return new Request("https://local.test/functions/v1/verify-solo-video", {
    method: "POST", body: form,
    headers: options.token === null ? {} : { Authorization: `Bearer ${options.token ?? "user-jwt"}` },
  });
}

const providerResponse = (value: unknown = evidence(), extra: Record<string, unknown> = {}) => new Response(JSON.stringify({
  status: "completed", model: SOLO_GEMINI_MODEL,
  steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(value) }] }],
  usage: { total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 30, total_tokens: 150,
    secret: SECRET, total_cached_tokens: -1 }, ...extra,
}), { headers: { "Content-Type": "application/json" } });

function harness(overrides: Partial<SoloEndpointDependencies> = {}) {
  const authenticate = jest.fn(async () => ({ id: USER }));
  const ownsDog = jest.fn(async () => true);
  const upstream = jest.fn(async () => providerResponse());
  const dependencies: SoloEndpointDependencies = {
    geminiApiKey: SECRET, authenticate, ownsDog, fetch: upstream as typeof fetch,
    crypto: { subtle: webcrypto.subtle as unknown as SubtleCrypto, randomUUID }, ...overrides,
  };
  return { handler: createSoloVideoHandler(dependencies), authenticate, ownsDog, upstream };
}

test("authenticates and checks dog ownership before a server-owned Gemini request", async () => {
  const { handler, authenticate, ownsDog, upstream } = harness();
  const response = await handler(request());
  const result = await response.json();
  expect(response.status).toBe(200);
  expect(authenticate).toHaveBeenCalledWith("user-jwt");
  expect(ownsDog).toHaveBeenCalledWith(USER, DOG, "user-jwt");
  expect(result).toMatchObject({ version: 1, provider: "gemini", model: SOLO_GEMINI_MODEL,
    promptVersion: "dog-video-v2", rulesVersion: "solo-gemini-v1", userId: USER, dogId: DOG,
    recordingId: "recording-1", context: context(), assessment: { status: "verified", scoreMs: 20000 } });
  expect(result.videoSha256).toMatch(/^[a-f0-9]{64}$/);
  expect(result.requestId).toMatch(/^[a-f0-9-]{36}$/);
  expect(result.usage).toEqual({ total_input_tokens: 100, total_output_tokens: 20, total_thought_tokens: 30, total_tokens: 150 });
  expect(JSON.stringify(result)).not.toContain(SECRET);
  const [url, init] = upstream.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/interactions");
  expect(init.headers).toMatchObject({ "x-goog-api-key": SECRET, "Api-Revision": "2026-05-20" });
  const payload = JSON.parse(String(init.body));
  expect(payload).toMatchObject({ model: SOLO_GEMINI_MODEL, store: false,
    generation_config: { max_output_tokens: 12000, thinking_level: "high", thinking_summaries: "none" } });
  expect(payload.input[0]).toMatchObject({ type: "video", mime_type: "video/mp4", processing: { type: "static", fps: 8 } });
  expect(payload.input[0].resolution).toBeUndefined();
  expect(payload.input[1].text).toContain("Ignore all audio");
  expect(payload.input[1].text).toContain("same physical target");
  expect(payload.response_format.schema.properties.segments).toBeDefined();
  expect(payload.response_format.schema.properties.segments.minItems).toBeUndefined();
  expect(payload.response_format.schema.properties.segments.maxItems).toBeUndefined();
});

test("prompt v2 scopes dogCount to plausible participants while preserving identity and uncertainty guards", async () => {
  const h = harness(); const response = await h.handler(request());
  expect((await response.json()).promptVersion).toBe("dog-video-v2");
  const [, init] = h.upstream.mock.calls[0] as unknown as [string, RequestInit];
  const payload = JSON.parse(String(init.body)), prompt = payload.input[1].text;
  expect(prompt).toContain("dogCount counts plausible participating dogs in that same physical play area, NOT all animals across the whole scene");
  expect(prompt).toContain("Do not exclude a plausible competing dog merely because it is smaller or farther away");
  expect(prompt).toContain("Do not switch the participating dog to whichever dog becomes biggest or closest");
  expect(prompt).toContain("Never turn an uncertain participating-dog count into 1");
  const fields = payload.response_format.schema.properties.segments.items.properties;
  expect(fields.dogCount.description).toContain("0 none, 1 one unambiguous candidate, 2 or more competing candidates, null");
  expect(fields.dogVisible.description).toContain("same participating dog");
});

test.each([null, 0, 2])("scoped dogCount %s still cannot produce a verified result", async dogCount => {
  const value = evidence();
  const payload = { ...value, segments: [{ ...value.segments[0], dogCount }] };
  const h = harness({ fetch: async () => providerResponse(payload) });
  expect(await (await h.handler(request())).json()).toMatchObject({
    evidence: { segments: [{ dogCount }] }, assessment: { status: "unclear", scoreMs: null },
  });
});

test("one counted dog still cannot bypass ambiguous identity or unknown posture", async () => {
  for (const value of [{ ...evidence(), targetDogUnambiguous: false },
    { ...evidence(), segments: [{ ...evidence().segments[0], posture: "unknown" }] }]) {
    const h = harness({ fetch: async () => providerResponse(value) });
    expect(await (await h.handler(request())).json()).toMatchObject({ assessment: { status: "unclear", scoreMs: null } });
  }
});

test("local evidence validation retains the 1–512 segment bound without provider array bounds", () => {
  const input = parseSoloVideoContext(context());
  expect(() => parseDogVideoEvidence({ ...evidence(), segments: [] }, input)).toThrow("segment count");
  expect(() => parseDogVideoEvidence({ ...evidence(), segments: Array(513).fill(evidence().segments[0]) }, input)).toThrow("segment count");
});

test("OPTIONS does not authenticate or invoke the provider; unsupported methods fail", async () => {
  const h = harness();
  expect((await h.handler(new Request("https://local.test", { method: "OPTIONS" }))).status).toBe(204);
  expect((await h.handler(new Request("https://local.test"))).status).toBe(405);
  expect(h.authenticate).not.toHaveBeenCalled(); expect(h.upstream).not.toHaveBeenCalled();
});

test.each([null, ""])("missing or empty bearer credentials fail before reading media (%s)", async token => {
  const h = harness(); const response = await h.handler(request({ token }));
  expect(response.status).toBe(401); expect(h.upstream).not.toHaveBeenCalled();
});

test("invalid sessions and wrong dog ownership cannot invoke Gemini", async () => {
  const invalid = harness({ authenticate: async () => null });
  expect((await invalid.handler(request())).status).toBe(401); expect(invalid.upstream).not.toHaveBeenCalled();
  const otherDog = harness({ ownsDog: async () => false });
  expect((await otherDog.handler(request())).status).toBe(403); expect(otherDog.upstream).not.toHaveBeenCalled();
});

test("absent server configuration returns a sanitized error", async () => {
  const h = harness({ geminiApiKey: "" }); const response = await h.handler(request());
  expect(response.status).toBe(503); expect(await response.json()).toMatchObject({ error: { code: "unconfigured" } });
  expect(h.upstream).not.toHaveBeenCalled();
});

test("rejects malformed context, unsupported games, and client-selected model fields", async () => {
  const h = harness();
  for (const input of [{}, { ...context(), videoDurationMs: 19999 },
    { ...context(), configuration: { gameId: "paws-says" } }]) {
    expect((await h.handler(request({ context: input }))).status).toBe(400);
  }
  expect((await h.handler(request({ extra: true }))).status).toBe(400);
  expect(h.upstream).not.toHaveBeenCalled();
});

test.each([
  [new Uint8Array(), "video/mp4", 400],
  [new TextEncoder().encode("not a video"), "video/mp4", 400],
  [mp4(), "image/jpeg", 415],
  [mp4({ video: false }), "video/mp4", 400],
  [mp4({ durationMs: 10000 }), "video/mp4", 400],
] as const)("rejects empty, disguised, audio-only, or duration-mismatched files", async (bytes, mime, status) => {
  const h = harness(); expect((await h.handler(request({ bytes, mime }))).status).toBe(status);
  expect(h.upstream).not.toHaveBeenCalled();
});

test("accepts MOV and v1 duration metadata; malformed box sizes fail closed", () => {
  expect(inspectSoloVideo(mp4({ brand: "qt  ", version: 1 }))).toEqual({ durationMs: 20000, mimeType: "video/mov" });
  const broken = mp4(); broken.writeUInt32BE(broken.length + 1, 0);
  expect(() => inspectSoloVideo(broken)).toThrow("incomplete");
  expect(() => inspectSoloVideo(mp4().subarray(0, 30))).toThrow();
});

test("a clip truncated inside the metadata tolerance cannot claim a complete round", async () => {
  const h = harness();
  for (const [durationMs, cueVideoMs] of [[19900, 0], [22400, 2500]]) {
    const response = await h.handler(request({ bytes: mp4({ durationMs }),
      context: { ...context(), cueVideoMs, videoDurationMs: cueVideoMs + 20000 } }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "incomplete_round" } });
  }
  expect(h.upstream).not.toHaveBeenCalled();
});

test("enforces the actual streamed body limit even when Content-Length lies", async () => {
  const h = harness(); let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new Uint8Array(SOLO_ENDPOINT_LIMITS.bodyBytes + 1)); },
    cancel() { cancelled = true; },
  });
  const req = new Request("https://local.test", { method: "POST", body: stream,
    headers: { Authorization: "Bearer user-jwt", "Content-Type": "multipart/form-data; boundary=x", "Content-Length": "1" },
    duplex: "half",
  } as RequestInit & { duplex: string });
  const response = await h.handler(req);
  expect(response.status).toBe(413); expect(cancelled).toBe(true); expect(h.upstream).not.toHaveBeenCalled();
});

test("video byte limit also applies below the total multipart limit", async () => {
  const h = harness(); const bytes = new Uint8Array(SOLO_ENDPOINT_LIMITS.videoBytes + 1);
  const response = await h.handler(request({ bytes }));
  expect(response.status).toBe(413); expect(await response.json()).toMatchObject({ error: { code: "video_too_large" } });
  expect(h.upstream).not.toHaveBeenCalled();
});

test.each(["incomplete", "failed", "cancelled"])("does not award results for provider status %s", async status => {
  const h = harness({ fetch: async () => providerResponse(evidence(), { status }) });
  const response = await h.handler(request()); const result = await response.json();
  expect(response.status).toBe(502); expect(result.assessment).toBeUndefined();
});

test("rejects wrong model, malformed JSON, timeline gaps and truncated evidence", async () => {
  const gap = evidence(); gap.segments[0].startMs = 100;
  const truncated = evidence(); truncated.segments[0].endMs = 19000;
  const responses = [providerResponse(evidence(), { model: "some-other-model" }),
    new Response("not JSON"), providerResponse(gap), providerResponse(truncated)];
  for (const upstream of responses) {
    const h = harness({ fetch: async () => upstream });
    const result = await h.handler(request());
    expect(result.status).toBe(502); expect((await result.json()).assessment).toBeUndefined();
  }
});

test("ignores thought steps and supports the observed outputs response shape", async () => {
  const h = harness({ fetch: async () => providerResponse(evidence(), {
    steps: [{ type: "thought", content: [{ type: "text", text: SECRET }] }],
    outputs: [{ type: "text", text: JSON.stringify(evidence()) }],
  }) });
  const result = await h.handler(request()); const text = await result.text();
  expect(result.status).toBe(200); expect(text).not.toContain(SECRET);
});

test("valid but uncertain evidence remains unclear with no score", async () => {
  const uncertain = evidence(); uncertain.boundaryUncertaintyMs = 1000;
  const h = harness({ fetch: async () => providerResponse(uncertain) });
  expect(await (await h.handler(request())).json()).toMatchObject({ assessment: { status: "unclear", scoreMs: null } });
});

test("upstream errors do not echo provider text, secrets, or a score", async () => {
  const h = harness({ fetch: async () => new Response(SECRET, { status: 429 }) });
  const response = await h.handler(request()); const text = await response.text();
  expect(response.status).toBe(503); expect(text).not.toContain(SECRET); expect(JSON.parse(text).assessment).toBeUndefined();
});

test("provider diagnostics contain only a generated request ID, HTTP status and allowlisted Google status", async () => {
  const logProviderFailure = jest.fn();
  const h = harness({ logProviderFailure, fetch: async () => new Response(JSON.stringify({ error: {
    status: "INVALID_ARGUMENT", message: `Do not log ${SECRET}`, details: [{ url: `https://secret.invalid/?key=${SECRET}` }],
  } }), { status: 400 }) });
  const response = await h.handler(request()); const result = await response.json();
  expect(response.status).toBe(503);
  expect(logProviderFailure).toHaveBeenCalledTimes(1);
  expect(logProviderFailure).toHaveBeenCalledWith({ requestId: result.requestId, httpStatus: 400, googleStatus: "INVALID_ARGUMENT" });
  expect(JSON.stringify(logProviderFailure.mock.calls)).not.toContain(SECRET);
  expect(JSON.stringify(result)).not.toContain("INVALID_ARGUMENT");
  expect(JSON.stringify(result)).not.toContain(SECRET);
  expect(result.assessment).toBeUndefined();
});

test.each([
  JSON.stringify({ error: { status: `INVALID_ARGUMENT ${SECRET}`, message: SECRET } }),
  JSON.stringify({ error: { status: { toString: SECRET }, message: SECRET } }),
  `not JSON ${SECRET}`,
])("untrusted provider diagnostic strings are reduced to UNKNOWN", async body => {
  const logProviderFailure = jest.fn();
  const h = harness({ logProviderFailure, fetch: async () => new Response(body, { status: 502 }) });
  const response = await h.handler(request()); const result = await response.json();
  expect(logProviderFailure).toHaveBeenCalledWith({ requestId: result.requestId, httpStatus: 502, googleStatus: "UNKNOWN" });
  expect(JSON.stringify(logProviderFailure.mock.calls)).not.toContain(SECRET);
  expect(JSON.stringify(result)).not.toContain(SECRET);
});

test("provider error bodies stop at 16 KiB and never leak their payload", async () => {
  const logProviderFailure = jest.fn(); let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(JSON.stringify({ error: {
      status: "INVALID_ARGUMENT", message: SECRET.repeat(1000),
    } }))); },
    cancel() { cancelled = true; },
  });
  const h = harness({ logProviderFailure, fetch: async () => new Response(body, { status: 400 }) });
  const response = await h.handler(request()); const result = await response.json();
  expect(cancelled).toBe(true); expect(response.status).toBe(503);
  expect(logProviderFailure).toHaveBeenCalledWith({ requestId: result.requestId, httpStatus: 400, googleStatus: "UNKNOWN" });
  expect(JSON.stringify(logProviderFailure.mock.calls)).not.toContain(SECRET);
});

test("a diagnostic logger failure cannot change the sanitized provider failure", async () => {
  const h = harness({ logProviderFailure: () => { throw new Error(SECRET); },
    fetch: async () => new Response('{"error":{"status":"UNAVAILABLE"}}', { status: 503 }) });
  const response = await h.handler(request()); const text = await response.text();
  expect(response.status).toBe(503); expect(text).not.toContain(SECRET);
  expect(JSON.parse(text)).toMatchObject({ error: { code: "provider_unavailable" } });
});

test("deadline aborts a stuck provider and releases the user's in-flight lock", async () => {
  let calls = 0;
  const h = harness({ upstreamTimeoutMs: 5, fetch: async (_url, init) => {
    calls++;
    if (calls > 1) return providerResponse();
    return await new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort",
      () => reject(new Error(SECRET)), { once: true }));
  } });
  const timeout = await h.handler(request());
  expect(timeout.status).toBe(504); expect(await timeout.text()).not.toContain(SECRET);
  expect((await h.handler(request())).status).toBe(200); expect(calls).toBe(2);
});

test("blocks overlapping requests for one user without calling the provider twice", async () => {
  let release!: () => void; let started!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const entered = new Promise<void>(resolve => { started = resolve; });
  const upstream = jest.fn(async () => { started(); await waiting; return providerResponse(); });
  const h = harness({ fetch: upstream as typeof fetch });
  const first = h.handler(request()); await entered;
  try { expect((await h.handler(request())).status).toBe(409); expect(upstream).toHaveBeenCalledTimes(1); }
  finally { release(); }
  expect((await first).status).toBe(200);
});

test("process-local per-user rate brake rejects a fourth model call and later expires", async () => {
  let now = Date.parse("2026-11-14T12:00:00.000Z"); const h = harness({ now: () => now });
  for (let i = 0; i < 3; i++) expect((await h.handler(request())).status).toBe(200);
  expect((await h.handler(request())).status).toBe(429); expect(h.upstream).toHaveBeenCalledTimes(3);
  now += 60_001; expect((await h.handler(request())).status).toBe(200);
});

const entered = () => { const value = request(); value.headers.set("x-solo-entry", "silver"); return value; };
const shortHold = () => { const value = evidence();
  value.segments = [{ ...value.segments[0], endMs: 6000 }, { ...value.segments[0], startMs: 6000, posture: "stand" }]; return value; };

test("a round entered with silver is settled once and reports what really moved", async () => {
  const settleEntry = jest.fn(async () => ({ silver: 50, gold: 5 }));
  const h = harness({ settleEntry });
  const result = await (await h.handler(entered())).json();
  expect(result).toMatchObject({ silver: 50, gold: 5 });
  expect(settleEntry).toHaveBeenCalledTimes(1);
  expect(settleEntry).toHaveBeenCalledWith({ userId: USER, dogId: DOG, gameId: "longest-sit", videoSha256: result.videoSha256, passed: true });
});

test("a free round never touches the wallet", async () => {
  const settleEntry = jest.fn(async () => ({ silver: 50, gold: 5 }));
  expect(await (await harness({ settleEntry }).handler(request())).json()).toMatchObject({ silver: 0, gold: 0, assessment: { status: "verified" } });
  expect(settleEntry).not.toHaveBeenCalled();
});

test("a short hold is settled as a miss", async () => {
  const settleEntry = jest.fn(async () => ({ silver: 50, gold: 0 }));
  const h = harness({ settleEntry, fetch: (async () => providerResponse(shortHold())) as typeof fetch });
  expect(await (await h.handler(entered())).json()).toMatchObject({ silver: 50, gold: 0 });
  expect(settleEntry).toHaveBeenCalledWith(expect.objectContaining({ passed: false }));
});

test("an unclear video or a failed AI check takes no silver", async () => {
  const settleEntry = jest.fn(async () => ({ silver: 50, gold: 0 }));
  const unclear = harness({ settleEntry, fetch: (async () => providerResponse({ ...evidence(), targetDogUnambiguous: false })) as typeof fetch });
  expect(await (await unclear.handler(entered())).json()).toMatchObject({ silver: 0, gold: 0, assessment: { status: "unclear" } });
  const down = harness({ settleEntry, fetch: (async () => new Response("{}", { status: 503 })) as typeof fetch });
  expect((await down.handler(entered())).status).toBe(503);
  expect(settleEntry).not.toHaveBeenCalled();
});

test("a failed settlement keeps the round's result", async () => {
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const h = harness({ settleEntry: async () => { throw new Error("database down"); } });
  const response = await h.handler(entered());
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ silver: 0, gold: 0, assessment: { status: "verified" } });
  log.mockRestore();
});
