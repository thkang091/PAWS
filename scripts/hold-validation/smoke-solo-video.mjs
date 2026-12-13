#!/usr/bin/env node
/** Controlled live integration smoke. Never runs without --execute; never retries Gemini.
 * Creates one marked anonymous account and one disposable dog. The caller must delete
 * the marked auth account after reviewing cleanup.json; this script never resets accounts.
 * The source is a public diagnostic clip, not a newly captured iPhone end-to-end test.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const QA_ROOT = resolve(ROOT, "docs/qa");
let OUT = resolve(QA_ROOT, "solo-gemini-integration-2026-11-14");
const VIDEO = resolve(ROOT, ".hold-validation-media/handheld-front-v1/front-iphone-round.mp4");
const VIDEO_SHA = "ca9ebf724c0691e876ea47b30f70cc1311a4f192839680e1b3518b93cf78565a";
const MONTAGE_MANIFEST = resolve(QA_ROOT, "solo-sit-montage-2026-11-14/fixture.json");
const MONTAGE_VIDEO = resolve(ROOT, ".hold-validation-media/sit-montage-v1/sit-loop-20s.mp4");
const PROJECT_HOST = "ytitmpodghiehzlmrhte.supabase.co";
const MARKER = "solo-gemini-2026-11-14";
const now = () => new Date().toISOString();
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const secrets = new Set();
const redact = text => [...secrets].reduce((value, secret) => secret ? value.split(secret).join("[REDACTED]") : value, String(text));
const safeError = error => redact(error?.message ?? error?.error_description ?? String(error));
const save = (name, value, exclusive = false) => writeFileSync(resolve(OUT, name), `${JSON.stringify(value, null, 2)}\n`,
  { encoding: "utf8", flag: exclusive ? "wx" : "w" });
const requireData = ({ data, error }) => { if (error) throw new Error(safeError(error)); return data; };

function selectedFixture(argument) {
  if (!argument) return { id: "front-iphone-round", path: VIDEO, sha256: VIDEO_SHA, bytes: 1543134, durationMs: 20000,
    clipProvenance: "Existing public exploratory frontal handheld clip; not app-captured or iPhone E2E validation." };
  assert(!isAbsolute(argument) && resolve(ROOT, argument) === MONTAGE_MANIFEST,
    "The only custom fixture accepted is docs/qa/solo-sit-montage-2026-11-14/fixture.json.");
  assert(existsSync(MONTAGE_MANIFEST), "The explicitly selected montage manifest is missing; no account or request was created.");
  assert(realpathSync(MONTAGE_MANIFEST) === MONTAGE_MANIFEST, "The fixture manifest must not redirect through a symlink.");
  const bytes = readFileSync(MONTAGE_MANIFEST);
  const manifest = JSON.parse(bytes.toString("utf8"));
  assert(manifest.version === 1 && manifest.id === "sit-loop-20s" && typeof manifest.videoPath === "string" &&
    !isAbsolute(manifest.videoPath) && resolve(ROOT, manifest.videoPath) === MONTAGE_VIDEO &&
    typeof manifest.sha256 === "string" && /^[a-f0-9]{64}$/.test(manifest.sha256) &&
    Number.isSafeInteger(manifest.bytes) && manifest.bytes > 0 && manifest.bytes <= 12 * 1024 * 1024 && manifest.durationMs === 20000,
  "The montage manifest identity, hash, byte size or 20-second duration is invalid.");
  const provenance = manifest.provenance;
  assert(provenance?.kind === "edited-real-video-montage" && provenance.sourceVideoSha256 === VIDEO_SHA &&
    provenance.sourceRangeMs?.start === 2000 && provenance.sourceRangeMs?.end === 4500 && provenance.repeatCount === 8 &&
    Array.isArray(provenance.transforms) && provenance.transforms.length > 0 &&
    provenance.transforms.every(value => typeof value === "string" && value.length > 0 && value.length <= 1000) &&
    typeof provenance.note === "string" && provenance.note.length > 0 && provenance.note.length <= 2000,
  "The montage must disclose the original 2.0–4.5 second clip repeated eight times and all edits.");
  assert(existsSync(MONTAGE_VIDEO) && realpathSync(MONTAGE_VIDEO) === MONTAGE_VIDEO, "The declared montage video is missing or redirected.");
  const video = readFileSync(MONTAGE_VIDEO);
  assert(video.length === manifest.bytes && sha(video) === manifest.sha256, "The montage bytes do not match the explicit manifest.");
  return { id: manifest.id, path: MONTAGE_VIDEO, sha256: manifest.sha256, bytes: manifest.bytes, durationMs: manifest.durationMs,
    clipProvenance: "User-requested edited real-video montage: the same 2.5-second sitting interval repeats eight times. This is a score-path test, not evidence of a genuine continuous 20-second hold or iPhone E2E accuracy.",
    manifestPath: relative(ROOT, MONTAGE_MANIFEST).replaceAll("\\", "/"), manifestSha256: sha(bytes), provenance, manifest };
}

function loadPublicEnv() {
  const allowed = new Set(["EXPO_PUBLIC_SUPABASE_URL", "EXPO_PUBLIC_SUPABASE_ANON_KEY"]);
  const path = resolve(ROOT, ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=(.*)$/.exec(line);
    if (match && allowed.has(match[1]) && !process.env[match[1]]) {
      process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
    }
  }
}

function multipart(context, bytes, filename = "front-iphone-round.mp4") {
  const form = new FormData();
  form.append("context", JSON.stringify(context));
  form.append("video", new Blob([bytes], { type: "video/mp4" }), filename);
  return form;
}

async function main() {
  const args = process.argv.slice(2);
  let execute = false, outSelected = false, fixtureArgument = null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--execute" && !execute) execute = true;
    else if (args[i] === "--out" && !outSelected) {
      const value = args[++i];
      assert(typeof value === "string" && value.length > 0 && !value.startsWith("--") && !isAbsolute(value),
        "--out requires a relative path inside docs/qa.");
      OUT = resolve(ROOT, value); outSelected = true;
    } else if (args[i] === "--fixture" && fixtureArgument === null) {
      const value = args[++i];
      assert(typeof value === "string" && value.length > 0 && !value.startsWith("--"), "--fixture requires the explicit montage manifest path.");
      fixtureArgument = value;
    } else throw new Error("Usage: smoke-solo-video.mjs [--execute] [--out docs/qa/<new-attempt>] [--fixture docs/qa/solo-sit-montage-2026-11-14/fixture.json]");
  }
  const child = relative(QA_ROOT, OUT);
  assert(child && !child.startsWith("..") && !isAbsolute(child), "Output must be a child directory inside docs/qa.");
  // Check an existing ancestor too, so a symlink cannot redirect writes outside QA.
  let ancestor = OUT;
  while (!existsSync(ancestor)) ancestor = dirname(ancestor);
  const actualChild = relative(realpathSync(QA_ROOT), realpathSync(ancestor));
  assert(!actualChild.startsWith("..") && !isAbsolute(actualChild), "Output resolves outside docs/qa.");
  const fixture = selectedFixture(fixtureArgument);
  if (!execute) {
    console.log(JSON.stringify({ state: "not_executed", command: "node scripts/hold-validation/smoke-solo-video.mjs --execute",
      out: OUT, plannedProviderCalls: 1, automaticRetries: false, projectHost: PROJECT_HOST,
      fixtureId: fixture.id, fixtureManifestSha256: fixture.manifestSha256 ?? null,
      videoSha256: fixture.sha256, videoBytes: fixture.bytes, clipProvenance: fixture.clipProvenance }));
    return;
  }
  loadPublicEnv();
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  assert(url && anonKey, "Missing public Supabase configuration.");
  secrets.add(anonKey);
  const parsedUrl = new URL(url);
  assert(parsedUrl.protocol === "https:" && parsedUrl.hostname === PROJECT_HOST && !parsedUrl.username && !parsedUrl.password,
    "Refusing to run against an unexpected project.");
  const video = readFileSync(fixture.path);
  assert(video.length === fixture.bytes && sha(video) === fixture.sha256, "The frozen diagnostic clip changed.");
  const contractSource = readFileSync(resolve(ROOT, "supabase/functions/_shared/solo-video.ts"), "utf8");
  const expectedPromptVersion = /export const SOLO_VIDEO_PROMPT_VERSION = "([^"]+)";/.exec(contractSource)?.[1];
  assert(expectedPromptVersion && /^dog-video-v[1-9]\d*$/.test(expectedPromptVersion), "The current prompt version could not be read from the shared contract.");
  mkdirSync(OUT, { recursive: true });
  const runId = randomUUID();
  const endpoint = new URL("/functions/v1/verify-solo-video", parsedUrl).href;
  const report = { version: 1, runId, startedAt: now(), endpoint, marker: MARKER,
    videoPath: relative(ROOT, fixture.path).replaceAll("\\", "/"), videoSha256: fixture.sha256, videoBytes: video.length,
    fixtureId: fixture.id, clipProvenance: fixture.clipProvenance,
    ...(fixture.manifestPath ? { fixtureManifestPath: fixture.manifestPath, fixtureManifestSha256: fixture.manifestSha256,
      editingProvenance: fixture.provenance } : {}),
    plannedProviderCalls: 1, providerAttempts: 0, automaticRetries: false,
    expectedPromptVersion, sharedContractSha256: sha(contractSource), checks: [] };
  // Existing audit prevents accidentally creating a second account or repeating a billed attempt.
  save("attempt-started.json", report, true);
  if (fixture.manifest) save("fixture-input.json", fixture.manifest, true);
  const check = (name, ok, details = {}) => { report.checks.push({ name, ok, ...details }); save("report.json", report); };
  const client = createClient(parsedUrl.origin, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: init?.signal
      ? AbortSignal.any([init.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) }) },
  });
  let userId = null, dogId = null, token = null;
  const dogName = `PAWS validation ${runId.slice(0, 8)}`;
  const cleanup = { runId, marker: MARKER, userId: null, dogId: null, dogDeleted: null, globalSignOut: null,
    authAccountDeletionRequired: false, authAccountDeletedByHarness: false, errors: [] };
  let failed = false;
  try {
    const invalid = await fetch(endpoint, { method: "POST", headers: { Authorization: "Bearer invalid.jwt.token", apikey: anonKey },
      body: "not-a-video", signal: AbortSignal.timeout(30000) });
    const invalidBody = redact(await invalid.text());
    save("invalid-jwt.json", { status: invalid.status, body: invalidBody }, true);
    check("invalid JWT rejected before provider", invalid.status === 401, { httpStatus: invalid.status });
    assert(invalid.status === 401, "The endpoint did not reject the invalid JWT with HTTP 401; no test account was created.");

    const auth = requireData(await client.auth.signInAnonymously({ options: { data: { paws_validation: MARKER, paws_validation_run: runId } } }));
    userId = auth.user?.id ?? null;
    token = auth.session?.access_token ?? null;
    if (token) secrets.add(token);
    if (auth.session?.refresh_token) secrets.add(auth.session.refresh_token);
    cleanup.userId = userId; cleanup.authAccountDeletionRequired = Boolean(userId);
    save("account-audit.json", { runId, marker: MARKER, userId, createdAt: now(),
      isAnonymous: auth.user?.is_anonymous === true, metadataMarker: auth.user?.user_metadata?.paws_validation ?? null,
      authAccountDeletionRequired: Boolean(userId) }, true);
    save("cleanup.json", cleanup);
    assert(userId && token && auth.user?.is_anonymous === true && auth.user?.user_metadata?.paws_validation === MARKER,
      "Fresh marked anonymous authentication was not confirmed.");
    check("marked anonymous account created", true, { userId });

    const profile = requireData(await client.from("profiles").select("id").eq("id", userId).maybeSingle());
    if (!profile) requireData(await client.rpc("bootstrap_user_profile"));
    const priorDogs = requireData(await client.from("dogs").select("id").eq("owner_id", userId));
    assert(priorDogs.length === 0, "Fresh validation account unexpectedly has a dog; no existing dog will be changed.");
    const created = requireData(await client.rpc("create_dog_profile", {
      dog_name: dogName, dog_gender_value: "unknown", dog_birthday: null, dog_age_years: 3,
      dog_breed: "Validation fixture", dog_owned_since: null, dog_adoption_date: null,
      dog_obedience_level: "beginner", dog_energy_level: "moderate", goal_keys: [],
      existing_skill_ids: [], target_skill_ids: [], concern_keys: [], concern_other_note: null,
    }));
    const dog = Array.isArray(created) ? created[0] : created;
    assert(dog?.id && dog.owner_id === userId && dog.name === dogName, "The created dog could not be bound to this validation account.");
    dogId = dog.id; cleanup.dogId = dogId;
    save("dog-audit.json", { runId, marker: MARKER, userId, dogId, name: dogName, createdAt: now() }, true);
    save("cleanup.json", cleanup);
    check("isolated test dog created", true, { dogId });

    const context = { version: 1, recordingId: `solo-smoke-${runId}`, dogId, recordedAt: now(),
      configuration: { gameId: "longest-sit", stance: "sit" }, cueVideoMs: 0, cueUncertaintyMs: 0, videoDurationMs: fixture.durationMs };
    save("context.json", context, true);
    const wrongDogId = randomUUID();
    const denied = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
      body: multipart({ ...context, dogId: wrongDogId }, new Uint8Array([0]), "ownership-probe.mp4"), signal: AbortSignal.timeout(30000) });
    const deniedBody = redact(await denied.text());
    save("wrong-dog.json", { status: denied.status, body: deniedBody, wrongDogId, submittedVideoBytes: 1 }, true);
    check("authenticated wrong dog rejected before provider", denied.status === 403, { httpStatus: denied.status });
    assert(denied.status === 403, "Ownership rejection did not return HTTP 403; no Gemini video attempt was sent.");

    report.providerAttempts = 1;
    save("provider-attempt.json", { runId, startedAt: now(), context, videoSha256: fixture.sha256, videoBytes: video.length,
      fixtureId: fixture.id, fixtureManifestSha256: fixture.manifestSha256 ?? null,
      automaticRetries: false, expectedProvider: "gemini", expectedModel: "gemini-4-hydrogen", expectedPromptVersion }, true);
    save("report.json", report);
    console.log("Sending one frozen diagnostic video through the deployed authenticated Solo endpoint.");
    const started = performance.now();
    const response = await fetch(endpoint, { method: "POST", headers: { Authorization: `Bearer ${token}`, apikey: anonKey },
      body: multipart(context, video, basename(fixture.path)), signal: AbortSignal.timeout(140000) });
    const raw = redact(await response.text());
    const roundTripLatencyMs = performance.now() - started;
    writeFileSync(resolve(OUT, "response.raw.json"), raw, { encoding: "utf8", flag: "wx" });
    save("response-transport.json", { httpStatus: response.status, roundTripLatencyMs, responseSha256: sha(raw), endedAt: now() }, true);
    check("actual video request returned HTTP 200", response.status === 200, { httpStatus: response.status, roundTripLatencyMs });
    assert(response.status === 200, `Actual video verification returned HTTP ${response.status}; raw response retained, no retry.`);
    const receipt = JSON.parse(raw);
    const bound = receipt.version === 1 && receipt.provider === "gemini" && receipt.model === "gemini-4-hydrogen" &&
      receipt.promptVersion === expectedPromptVersion && receipt.rulesVersion === "solo-gemini-v1" && receipt.userId === userId &&
      receipt.dogId === dogId && receipt.recordingId === context.recordingId && receipt.videoSha256 === fixture.sha256 &&
      JSON.stringify(receipt.context) === JSON.stringify(context) && typeof receipt.requestId === "string" && receipt.requestId.length > 0 &&
      Number.isFinite(Date.parse(receipt.assessedAt)) && Math.abs(Date.now() - Date.parse(receipt.assessedAt)) < 300000 &&
      Number.isFinite(receipt.latencyMs) && receipt.latencyMs >= 0 && receipt.latencyMs <= roundTripLatencyMs + 1000 &&
      receipt.evidence?.schemaVersion === "paws-solo-video-evidence-v1" && ["verified", "unclear", "not_performed"].includes(receipt.assessment?.status);
    check("receipt bound to the exact account, dog, clip and context", bound, { requestId: receipt.requestId,
      assessment: receipt.assessment, serverLatencyMs: receipt.latencyMs, usage: receipt.usage });
    assert(bound, "The receipt identity, timing or version bindings were invalid.");
    report.outcome = "authenticated_real_provider_response_received";
    report.note = "HTTP 200 can legitimately contain unclear/not_performed; no model result was rerolled to obtain a pass.";
  } catch (error) {
    failed = true;
    report.outcome = "failed"; report.error = safeError(error);
    console.error(safeError(error));
  } finally {
    if (dogId && fixture.manifest) {
      cleanup.dogDeleted = false;
      cleanup.errors.push("Fixture cleanup is deferred to root's explicitly approved, exact-account cleanup. No DELETE was attempted by this montage run.");
    } else if (dogId && userId && token) {
      try {
        const deleted = requireData(await client.from("dogs").delete().eq("id", dogId).eq("owner_id", userId).eq("name", dogName).select("id"));
        const remaining = requireData(await client.from("dogs").select("id").eq("id", dogId).eq("owner_id", userId).maybeSingle());
        cleanup.dogDeleted = !remaining;
        cleanup.deletedRows = deleted.length;
        if (remaining) cleanup.errors.push("Caller-scoped dog deletion did not remove the row; RLS may disallow DELETE. Root must clean this marked fixture by exact IDs.");
      } catch (error) { cleanup.dogDeleted = false; cleanup.errors.push(safeError(error)); }
    }
    if (userId) {
      try { const { error } = await client.auth.signOut({ scope: "global" }); if (error) throw error; cleanup.globalSignOut = true; }
      catch (error) { cleanup.globalSignOut = false; cleanup.errors.push(safeError(error)); }
    }
    cleanup.completedAt = now(); report.endedAt = now();
    save("cleanup.json", cleanup); save("report.json", report);
    console.log(JSON.stringify({ outcome: report.outcome, out: OUT, userId, dogId,
      dogDeleted: cleanup.dogDeleted, globalSignOut: cleanup.globalSignOut,
      authAccountDeletionRequired: cleanup.authAccountDeletionRequired, providerAttempts: report.providerAttempts }));
  }
  if (failed) process.exitCode = 1;
}

main().catch(error => { console.error(safeError(error)); process.exitCode = 1; });
