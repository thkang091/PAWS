#!/usr/bin/env node
/** Offline scoring of the captured real 20-second Sit verification. No API calls. */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

const root = fileURLToPath(new URL("../../", import.meta.url));
const input = resolve(root, "docs/qa/solo-sit-montage-2026-11-14/live-run-1");
const output = resolve(root, "docs/qa/game-score100-2026-11-14");
const paths = ["src/features/dog-perception/videoReceipt.ts", "src/features/dog-perception/video.ts",
  "supabase/functions/_shared/solo-video.ts", "src/features/game/flow/soloScore100.ts"].map(path => resolve(root, path));
const allowed = new Set(paths), modules = new Map();
const sha = data => createHash("sha256").update(data).digest("hex");
function load(path) {
  if (!allowed.has(path)) throw new Error(`Unexpected dependency: ${relative(root, path)}`);
  if (modules.has(path)) return modules.get(path).exports;
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), { fileName: path,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} }; modules.set(path, module);
  const localRequire = name => {
    if (!name.startsWith(".")) throw new Error("External dependencies forbidden in this pure replay.");
    return load(resolve(dirname(path), name.endsWith(".ts") ? name : `${name}.ts`));
  };
  new vm.Script(`(function(require,module,exports) {\n${compiled}\n})`, { filename: path }).runInThisContext()(localRequire, module, module.exports);
  return module.exports;
}
const json = name => JSON.parse(readFileSync(resolve(input, name), "utf8"));
const transport = json("response-transport.json"), account = json("account-audit.json");
const responseHash = sha(readFileSync(resolve(input, "response.raw.json")));
if (transport.httpStatus !== 200 || responseHash !== transport.responseSha256) throw new Error("Captured response integrity check failed.");
const client = load(paths[0]), shared = load(paths[2]), scoring = load(paths[3]);
const context = shared.parseSoloVideoContext(json("context.json"));
const receipt = client.acceptSoloVideoResponse(json("response.raw.json"), { userId: account.userId, context });
const before = client.canonicalVideoValue(receipt);
const score = scoring.scoreSoloVideo(receipt.context, receipt.assessment);
if (score.points !== 100 || before !== client.canonicalVideoValue(receipt)) throw new Error("Score or receipt preservation check failed.");
const report = { replayedAt: new Date().toISOString(), offlineOnly: true, providerCalls: 0,
  source: relative(root, input).replaceAll("\\", "/"), responseSha256: responseHash,
  videoSha256: receipt.videoSha256, receiptAccepted: true, receiptUnchanged: true,
  originalAssessment: receipt.assessment, score, sourceHashes: paths.map(path => ({
    path: relative(root, path).replaceAll("\\", "/"), sha256: sha(readFileSync(path)),
  })) };
mkdirSync(output, { recursive: true });
writeFileSync(resolve(output, "actual-sit-score.json"), `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify({ receiptAccepted: true, scoreMs: receipt.assessment.scoreMs,
  points: score.points, maximum: score.maximum, providerCalls: 0, output: resolve(output, "actual-sit-score.json") }));
