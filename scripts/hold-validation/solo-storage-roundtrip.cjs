#!/usr/bin/env node
"use strict";
// Synthetic contract audit only. No video corpus, inference, network, or app records.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");
const ts = require("typescript");

const ROOT = path.resolve(__dirname, "../..");
const FLOW = "src/features/game/flow/";
const VERIFIER = `${FLOW}soloGameVerification.ts`;
const RECORDS = `${FLOW}soloGameRecords.ts`;
const MODULES = [VERIFIER, RECORDS, `${FLOW}longestPoseClassifier.ts`, `${FLOW}redGreenLight.ts`,
  ...["types", "provider", "posture", "spatial", "motion", "index"].map(name => `src/features/dog-perception/${name}.ts`)];
const PREFIX = "solo-storage-audit-";
const SCOPE = { userId: "synthetic-audit-user", dogId: "synthetic-audit-dog" };
const RECORDED_AT = "2026-11-11T00:00:00.000Z";
const hash = data => crypto.createHash("sha256").update(data).digest("hex");
const equal = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function loadProduction() {
  const cache = new Map(), allowed = new Set(MODULES.map(file => path.resolve(ROOT, file)));
  const disabledStorage = { getItem: async () => { throw new Error("App storage is disabled."); },
    setItem: async () => { throw new Error("App storage is disabled."); } };
  const load = file => {
    file = path.resolve(file);
    if (!allowed.has(file)) throw new Error("Unexpected production dependency in Solo storage audit.");
    if (cache.has(file)) return cache.get(file).exports;
    const source = fs.readFileSync(file, "utf8");
    const module = { exports: {}, sha256: hash(source) };
    cache.set(file, module);
    const compiled = ts.transpileModule(source, { fileName: file, compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
    } }).outputText;
    const localRequire = name => {
      if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: disabledStorage };
      if (name.startsWith(".")) return load(path.resolve(path.dirname(file), `${name}.ts`));
      throw new Error(`Unsupported production import: ${name}`);
    };
    new vm.Script(`(function(require,module,exports){${compiled}\n})`, { filename: file })
      .runInThisContext()(localRequire, module, module.exports);
    return module.exports;
  };
  const verifier = load(path.resolve(ROOT, VERIFIER)), records = load(path.resolve(ROOT, RECORDS));
  return { ...verifier, ...records, files: [...cache].map(([file, module]) => ({
    file: path.relative(ROOT, file).split(path.sep).join("/"), sha256: module.sha256,
  })) };
}

function frame(timestampMs, coordinates) {
  const keypoints = Object.fromEntries(Object.entries(coordinates).flatMap(([name, [x, y]]) =>
    (name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`])
      .map(joint => [joint, { x, y, confidence: 0.95 }])));
  return { timestampMs, state: "pose", animalCount: 1, frameWidth: 1000, frameHeight: 1000, keypoints };
}

function fixtures() {
  const sit = { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62], FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] };
  const down = { neck: [0.4, 0.67], tailBottom: [0.7, 0.73], FrontElbow: [0.42, 0.76], FrontKnee: [0.39, 0.78], FrontPaw: [0.36, 0.8], BackElbow: [0.68, 0.75], BackKnee: [0.72, 0.78], BackPaw: [0.76, 0.8] };
  const stand = { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64], FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const rectangle = (left, top, right, bottom) => [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }];
  const make = (config, frames) => ({ config, cueVideoMs: 0, cueUncertaintyMs: 0, endVideoMs: frames.at(-1).timestampMs,
    analysis: { version: 1, source: "apple-vision-animal-pose-v1", durationMs: frames.at(-1).timestampMs, sampleIntervalMs: 125, frames } });
  const finishFrames = Array.from({ length: 61 }, (_, index) => {
    // One complete stationary red period, followed by an observed green finish.
    const dx = Math.min(0.6, Math.max(0, index - 40) * 0.05);
    return frame(index * 125, { neck: [0.1 + dx, 0.3], tailBottom: [0.2 + dx, 0.4], FrontPaw: [0.1 + dx, 0.8], BackPaw: [0.2 + dx, 0.8] });
  });
  return [
    make({ gameId: "trick-combo", tricks: ["sit", "down", "stand"] }, Array.from({ length: 25 }, (_, i) => frame(i * 125, i < 8 ? sit : i < 16 ? down : stand))),
    make({ gameId: "spot-sprint", targetPolygon: rectangle(0.1, 0.1, 0.9, 0.9), targetFrameSize: { width: 1000, height: 1000 } }, Array.from({ length: 9 }, (_, i) => frame(i * 125, sit))),
    make({ gameId: "red-light-green-light", targetPolygon: rectangle(0.65, 0.2, 0.95, 0.9), targetFrameSize: { width: 1000, height: 1000 } }, finishFrames),
  ];
}

function assertAuditDirectory(directory) {
  const resolved = fs.realpathSync(directory), temporaryRoot = fs.realpathSync(path.join(ROOT, ".expo"));
  const workspace = fs.realpathSync(ROOT);
  if (!temporaryRoot.startsWith(`${workspace}${path.sep}`) || path.dirname(resolved) !== temporaryRoot || !path.basename(resolved).startsWith(PREFIX)) {
    throw new Error("Refusing a storage audit directory outside the isolated workspace subtree.");
  }
  return resolved;
}

async function worker(phase, directory, input) {
  directory = assertAuditDirectory(directory);
  if (!["save", "reload", "failure", "after-failure"].includes(phase)) throw new Error("Unknown worker phase.");
  const production = loadProduction();
  if (!equal(production.files, input.productionFiles)) throw new Error("Production changed between audit processes.");
  let writes = 0, writeAttempts = 0;
  const location = key => path.join(directory, `${hash(key)}.json`);
  const adapter = {
    async getItem(key) {
      try { return await fs.promises.readFile(location(key), "utf8"); }
      catch (error) { if (error.code === "ENOENT") return null; throw error; }
    },
    async setItem(key, value) {
      writeAttempts++;
      if (phase === "failure") throw new Error("Injected filesystem adapter write failure.");
      const destination = location(key), pending = `${destination}.${process.pid}.tmp`;
      await fs.promises.writeFile(pending, value, { flag: "wx" });
      try { await fs.promises.rename(pending, destination); writes++; }
      finally { await fs.promises.unlink(pending).catch(error => { if (error.code !== "ENOENT") throw error; }); }
    },
  };
  const store = production.createSoloGameRecordsStore(adapter);
  const before = await store.load(SCOPE);
  const output = { phase, pid: process.pid, workerInstance: crypto.randomUUID(), before };
  if (phase !== "after-failure") {
    // An original result is created here, never passed over JSON as a trusted object.
    const verified = production.verifySoloGame(input.round);
    if (verified.status !== "verified") throw new Error(`Synthetic positive was not verified: ${verified.reasonCode}`);
    output.verification = { status: verified.status, gameId: verified.gameId, metric: verified.metric,
      scoreMs: verified.scoreMs, startMs: verified.startMs, endMs: verified.endMs, capped: verified.capped,
      reasonCode: verified.reasonCode, rulesVersion: verified.rulesVersion, evidence: verified.evidence };
    const saveInput = { recordingId: `synthetic-${verified.gameId}`, result: verified, recordedAt: RECORDED_AT };
    if (phase === "save") {
      let cloneRejected = false, unclearRejected = false, cancellationRejected = false;
      try { await store.save(SCOPE, { ...saveInput, result: JSON.parse(JSON.stringify(verified)) }); } catch { cloneRejected = true; }
      const unknown = production.verifySoloGame({ ...input.round, analysis: { ...input.round.analysis,
        frames: input.round.analysis.frames.map(value => ({ ...value, state: "unknown", keypoints: {} })) } });
      if (unknown.status !== "unclear") throw new Error("Synthetic unknown input did not produce an unclear result.");
      try { await store.save(SCOPE, { ...saveInput, recordingId: "synthetic-unclear", result: unknown }); } catch { unclearRejected = true; }
      try { await store.save(SCOPE, saveInput, { shouldSave: () => false }); } catch { cancellationRejected = true; }
      output.rejections = { cloneRejected, unclearRejected, cancellationRejected,
        noWritesFromRejectedResults: writes === 0 && writeAttempts === 0 && (await store.load(SCOPE)).records.length === 0 };
      const saved = await Promise.all([store.save(SCOPE, saveInput), store.save(SCOPE, saveInput)]);
      output.duplicateFlags = saved.map(value => value.alreadySaved);
    } else if (phase === "reload") {
      const retry = await store.save(SCOPE, saveInput);
      output.retryAlreadySaved = retry.alreadySaved;
    } else {
      let rejected = false;
      try { await store.save(SCOPE, { ...saveInput, recordingId: "synthetic-failed-write" }); } catch { rejected = true; }
      output.writeFailureRejected = rejected;
    }
  }
  output.after = await store.load(SCOPE);
  output.scopeIsolated = (await store.load({ ...SCOPE, userId: "different-audit-user" })).records.length === 0 &&
    (await store.load({ ...SCOPE, dogId: "different-audit-dog" })).records.length === 0;
  output.storageFiles = fs.readdirSync(directory).filter(file => file.endsWith(".json")).sort().map(file => ({ file, sha256: hash(fs.readFileSync(path.join(directory, file))) }));
  return { ...output, writes, writeAttempts };
}

function auditRound(round, productionFiles) {
  const temporaryRoot = path.join(ROOT, ".expo");
  fs.mkdirSync(temporaryRoot, { recursive: true });
  const directory = fs.mkdtempSync(path.join(temporaryRoot, PREFIX));
  assertAuditDirectory(directory);
  try {
    const phases = ["save", "reload", "failure", "after-failure"].map(phase => {
      const child = spawnSync(process.execPath, [__filename, "--worker", phase, directory], {
        input: JSON.stringify({ round, productionFiles }), encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
      });
      if (child.error || child.status !== 0) throw new Error(`${round.config.gameId}/${phase}: ${child.error?.message ?? child.stderr.trim()}`);
      return JSON.parse(child.stdout);
    });
    const [saved, reloaded, failed, final] = phases, record = reloaded.before.records[0];
    const verified = saved.verification;
    const checks = {
      verifiedByProduction: verified.status === "verified",
      distinctWorkerProcesses: new Set(phases.map(p => p.pid)).size === phases.length && new Set(phases.map(p => p.workerInstance)).size === phases.length,
      cloneRejected: saved.rejections.cloneRejected,
      unclearRejected: saved.rejections.unclearRejected,
      cancellationRejected: saved.rejections.cancellationRejected,
      noWritesFromRejectedResults: saved.rejections.noWritesFromRejectedResults,
      concurrentDuplicateIdempotent: equal(saved.duplicateFlags, [false, true]) && saved.writes === 1 && saved.after.records.length === 1,
      freshProcessReloadMatches: equal(saved.after, reloaded.before),
      freshProcessSameIdRetryIdempotent: reloaded.retryAlreadySaved === true && reloaded.writes === 0 && equal(reloaded.before, reloaded.after),
      exactIntervalAndConfigStored: record?.gameId === verified.gameId && record?.metric === verified.metric && record?.scoreMs === verified.scoreMs &&
        record?.startMs === verified.startMs && record?.endMs === verified.endMs && record?.capped === verified.capped &&
        record?.reasonCode === verified.reasonCode && record?.rulesVersion === verified.rulesVersion && equal(record?.config, round.config),
      scopeIsolated: phases.every(p => p.scopeIsolated),
      writeFailureReachedAdapterAndRejected: failed.writeFailureRejected === true && failed.writeAttempts === 1 && failed.writes === 0,
      failurePreservesFreshReload: equal(reloaded.after, final.before) && equal(final.before, final.after),
      failurePreservesFileBytes: equal(saved.storageFiles, final.storageFiles) && saved.storageFiles.length === 1,
      noPersonalBestInvented: phases.every(p => !Object.hasOwn(p.after, "personalBests")),
    };
    return { gameId: round.config.gameId, dataKind: "synthetic", fixtureSha256: hash(JSON.stringify(round)),
      verification: verified, checks, passed: Object.values(checks).every(value => value === true),
      processPhases: phases.map(p => ({ phase: p.phase, pid: p.pid, workerInstance: p.workerInstance, writes: p.writes,
        writeAttempts: p.writeAttempts, records: p.after.records.length, storageFiles: p.storageFiles })), storedRecord: record };
  } finally {
    fs.rmSync(assertAuditDirectory(directory), { recursive: true, force: true });
  }
}

function runAudit() {
  const production = loadProduction(), inputs = fixtures();
  const cases = inputs.map(round => auditRound(round, production.files));
  return { version: 1, generatedAt: new Date().toISOString(), dataKind: "synthetic", realVideoCases: 0,
    purpose: "Production Solo verifier/store filesystem round-trip contract audit",
    storageAdapter: "Isolated Node filesystem files under .expo; not React Native AsyncStorage",
    production: { rulesVersion: production.SOLO_GAME_RULES_VERSION, files: production.files },
    harness: { file: "scripts/hold-validation/solo-storage-roundtrip.cjs", sha256: hash(fs.readFileSync(__filename)) },
    limitations: ["Inputs are synthetic geometry and timelines. This is not measured animal-model accuracy.",
      "Production verified originals are generated separately in each process; serialized results never authorize storage.",
      "Actual files survive process exits, but native AsyncStorage, iPhone runtime, and power-loss durability are not tested.",
      "Process phases are sequential; this does not test simultaneous independent processes writing the same record.",
      "No actual user records, frozen heldout annotations, media, or remote services are accessed."],
    totals: { games: cases.length, processes: cases.reduce((sum, value) => sum + value.processPhases.length, 0),
      checks: cases.reduce((sum, value) => sum + Object.keys(value.checks).length, 0),
      passedGames: cases.filter(value => value.passed).length, failedGames: cases.filter(value => !value.passed).map(value => value.gameId) }, cases };
}

async function main(args) {
  if (args[0] === "--worker") {
    process.stdout.write(JSON.stringify(await worker(args[1], args[2], JSON.parse(fs.readFileSync(0, "utf8")))));
    return;
  }
  if (args.includes("--help")) { console.log("node scripts/hold-validation/solo-storage-roundtrip.cjs [--output report.json]"); return; }
  if (args.length && (args.length !== 2 || args[0] !== "--output")) throw new Error("Use --output PATH or no arguments.");
  const report = runAudit(), rendered = `${JSON.stringify(report, null, 2)}\n`;
  if (args[0] === "--output") { fs.mkdirSync(path.dirname(path.resolve(args[1])), { recursive: true }); fs.writeFileSync(args[1], rendered); }
  else process.stdout.write(rendered);
  if (report.totals.failedGames.length) process.exitCode = 1;
}

module.exports = { runAudit };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
