#!/usr/bin/env node
/** Offline replay of an actual saved endpoint response through the production client
 * receipt validator and shared rules. No network, provider calls, or fixture responses.
 * Uses the installed TypeScript compiler; no additional tsx installation is required.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== "--out")) throw new Error("Usage: replay-solo-video.mjs [--out directory]");
const OUT = resolve(ROOT, args[1] ?? "docs/qa/solo-gemini-integration-2026-11-14");
const SOURCE_PATHS = ["src/features/dog-perception/videoReceipt.ts", "src/features/dog-perception/video.ts",
  "supabase/functions/_shared/solo-video.ts"].map(path => resolve(ROOT, path));
const allowed = new Set(SOURCE_PATHS);
const modules = new Map();
const sha = value => createHash("sha256").update(value).digest("hex");
const readJSON = name => JSON.parse(readFileSync(resolve(OUT, name), "utf8"));

// These three production modules are pure and have only relative imports. Restrict
// the loader explicitly rather than loading the React Native transport or mocks.
function loadActualTypeScript(path) {
  if (!allowed.has(path)) throw new Error(`Unexpected dependency: ${relative(ROOT, path)}`);
  if (modules.has(path)) return modules.get(path).exports;
  const source = readFileSync(path, "utf8");
  const compiled = ts.transpileModule(source, { fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  modules.set(path, module);
  const localRequire = name => {
    if (!name.startsWith(".")) throw new Error("External dependencies are forbidden in this pure replay.");
    const dependency = resolve(dirname(path), name.endsWith(".ts") ? name : `${name}.ts`);
    return loadActualTypeScript(dependency);
  };
  const execute = new vm.Script(`(function(require,module,exports) {\n${compiled}\n})`, { filename: path }).runInThisContext();
  execute(localRequire, module, module.exports);
  return module.exports;
}

const inputNames = ["context.json", "response.raw.json", "response-transport.json", "account-audit.json"];
for (const name of inputNames) if (!existsSync(resolve(OUT, name))) throw new Error(`Missing actual input: ${name}`);
const account = readJSON("account-audit.json"), transport = readJSON("response-transport.json");
const raw = readJSON("response.raw.json"), contextInput = readJSON("context.json");
const report = {
  version: 1, replayedAt: new Date().toISOString(), offlineOnly: true, providerCalls: 0,
  source: "Actual saved authenticated verify-solo-video HTTP response; no synthetic replacement",
  httpStatus: transport.httpStatus, receiptAccepted: false, evaluationPerformed: false,
  status: "not_replayed", inputHashes: [...inputNames.map(name => resolve(OUT, name)), ...SOURCE_PATHS].map(path => ({
    path: relative(ROOT, path).replaceAll("\\", "/"), sha256: sha(readFileSync(path)),
  })),
};
try {
  if (sha(readFileSync(resolve(OUT, "response.raw.json"))) !== transport.responseSha256) throw new Error("Actual response hash differs from the captured transport audit.");
  if (typeof account.userId !== "string" || !account.userId) throw new Error("The independently recorded test account ID is missing.");
  const client = loadActualTypeScript(SOURCE_PATHS[0]);
  const shared = loadActualTypeScript(SOURCE_PATHS[2]);
  const context = shared.parseSoloVideoContext(contextInput);
  const receipt = client.acceptSoloVideoResponse(raw, { userId: account.userId, context });
  report.receiptAccepted = true;
  if (transport.httpStatus !== 200) throw new Error("The receipt validator unexpectedly accepted a non-200 response.");
  const assessment = shared.evaluateSoloVideo(context, receipt.evidence);
  report.evaluationPerformed = true;
  report.assessmentMatchesReceived = client.canonicalVideoValue(assessment) === client.canonicalVideoValue(raw.assessment);
  report.registeredAsAuthenticated = client.isAuthenticatedSoloVideoResponse(receipt);
  report.receiptFrozen = Object.isFrozen(receipt) && Object.isFrozen(receipt.evidence) && Object.isFrozen(receipt.assessment);
  if (!report.assessmentMatchesReceived || !report.registeredAsAuthenticated || !report.receiptFrozen) throw new Error("The replayed client evidence/authority checks failed.");
  report.status = "accepted_actual_receipt";
  report.requestId = receipt.requestId;
  report.assessment = assessment;
  report.model = receipt.model;
  report.videoSha256 = receipt.videoSha256;
  report.serverLatencyMs = receipt.latencyMs;
} catch (error) {
  report.status = transport.httpStatus !== 200 && !report.receiptAccepted
    ? "rejected_actual_error_response" : "replay_failed";
  report.error = error instanceof Error ? error.message : String(error);
  if (raw?.error) report.actualServerError = raw.error;
  report.requestId = typeof raw?.requestId === "string" ? raw.requestId : null;
  // This does not turn correct error rejection into a successful integration run.
  process.exitCode = 1;
}
writeFileSync(resolve(OUT, "client-replay.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ status: report.status, httpStatus: report.httpStatus, receiptAccepted: report.receiptAccepted,
  evaluationPerformed: report.evaluationPerformed, assessment: report.assessment ?? null,
  error: report.error ?? null, output: resolve(OUT, "client-replay.json") }));
