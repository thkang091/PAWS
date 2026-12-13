#!/usr/bin/env node
/* Offline evaluation only: no camera, network, model inference, or app storage writes. */
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const vm = require("node:vm");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const ts = require("typescript");
const { CAPTURE_PROTOCOL, validateCaptureCase, summarizeCaptureCoverage } = require("./capture-contract.cjs");

const ROOT = path.resolve(__dirname, "../..");
const LABELS = ["sit", "down", "stand", "unknown"];
const KNOWN = LABELS.slice(0, 3);
const SOURCE = "apple-vision-animal-pose-v1";
const VERIFIER = "src/features/game/flow/longestHoldVerification.ts";
const RECORDS = "src/features/game/flow/longestHoldRecords.ts";
const CLASSIFIER = "src/features/game/flow/longestPoseClassifier.ts";
const EXTRACTOR = "modules/paws-pose/ios/HoldPoseExtractor.swift";
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const finite = value => typeof value === "number" && Number.isFinite(value);
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const sha = value => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
const matrix = () => Object.fromEntries(LABELS.map(actual => [actual, Object.fromEntries(LABELS.map(predicted => [predicted, 0]))]));

/** Transpile the actual production modules, preserving their shared verifier WeakSet. */
function loadProduction(root = ROOT, options = {}) {
  const cache = new Map();
  const permitted = new Set([VERIFIER, RECORDS, CLASSIFIER].map(file => path.resolve(root, file)));
  // The shared perception core is pure TypeScript. Native extraction and app
  // storage stay outside this replay process; hash every loaded dependency.
  const perceptionFiles = ["types.ts", "provider.ts", "posture.ts", "spatial.ts", "motion.ts", "index.ts"];
  for (const file of perceptionFiles) permitted.add(path.resolve(root, "src/features/dog-perception", file));
  const unavailableStorage = { getItem: async () => { throw new Error("App storage is disabled in evaluation."); },
    setItem: async () => { throw new Error("App storage is disabled in evaluation."); } };
  const load = filename => {
    filename = path.resolve(filename);
    if (!permitted.has(filename)) throw new Error("Unexpected production dependency in evaluator.");
    if (cache.has(filename)) return cache.get(filename).exports;
    const source = fs.readFileSync(filename, "utf8");
    const compiled = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true,
    }, fileName: filename }).outputText;
    const module = { exports: {}, sha256: hash(source) };
    cache.set(filename, module);
    const localRequire = name => {
      if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: unavailableStorage };
      if (name.startsWith(".")) return load(path.resolve(path.dirname(filename), `${name}.ts`));
      throw new Error(`Unsupported production import: ${name}`);
    };
    new vm.Script(`(function(require,module,exports){${compiled}\n})`, { filename })
      .runInThisContext()(localRequire, module, module.exports);
    return module.exports;
  };
  const verifier = load(path.resolve(root, VERIFIER)), records = load(path.resolve(root, RECORDS));
  // Only expose diagnostics from the classifier actually imported by production.
  // A new file sitting beside an older verifier must not diagnose a different algorithm.
  const classifier = cache.get(path.resolve(root, CLASSIFIER))?.exports;
  const posturePath = path.resolve(root, "src/features/dog-perception/posture.ts");
  const sharedPosture = cache.get(posturePath)?.exports;
  const extractorFile = options.extractorFile ?? EXTRACTOR;
  const extractorPath = path.resolve(root, extractorFile);
  const extractorRelative = path.relative(path.resolve(root), extractorPath);
  if (extractorRelative.startsWith(`..${path.sep}`) || path.isAbsolute(extractorRelative) || path.extname(extractorPath) !== ".swift") {
    throw new Error("Evaluation extractor must be a Swift source inside the selected root.");
  }
  const extractor = { file: extractorRelative.split(path.sep).join("/"), sha256: hash(fs.readFileSync(extractorPath)), experimental: extractorFile !== EXTRACTOR };
  return { ...verifier, ...records, extractor,
    classifyEvaluationPose: sharedPosture?.classifyDogPosture ?? verifier.classifyLongestPose,
    getPoseDiagnostics: sharedPosture?.getDogPostureDiagnostics ?? (typeof classifier?.getLongestPoseDiagnostics === "function" ? classifier.getLongestPoseDiagnostics : null),
    diagnosticSource: sharedPosture ? "src/features/dog-perception/posture.ts" : classifier ? CLASSIFIER : null,
    diagnosticPolicy: sharedPosture?.DOG_POSTURE_POLICY ?? classifier?.LONGEST_POSE_POLICY ?? null,
    files: [...cache.keys(), extractorPath].map(filename => ({
      file: path.relative(root, filename).split(path.sep).join("/"), sha256: cache.get(filename)?.sha256 ?? hash(fs.readFileSync(filename)),
    })) };
}

function statistics(values) {
  if (!values.length) return { count: 0, min: null, median: null, mean: null, max: null };
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return { count: sorted.length, min: sorted[0], median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length, max: sorted[sorted.length - 1] };
}

function postureMetrics(confusion) {
  const knownFrames = KNOWN.reduce((sum, actual) => sum + LABELS.reduce((n, predicted) => n + confusion[actual][predicted], 0), 0);
  const abstentions = KNOWN.reduce((sum, actual) => sum + confusion[actual].unknown, 0);
  const correct = KNOWN.reduce((sum, label) => sum + confusion[label][label], 0);
  return { confusionMatrix: confusion, matrixOrientation: "rows=manual label; columns=production prediction",
    knownGroundTruthFrames: knownFrames, ambiguousGroundTruthFrames: LABELS.reduce((sum, predicted) => sum + confusion.unknown[predicted], 0),
    unknownPredictionsOnKnownFrames: abstentions, coverage: ratio(knownFrames - abstentions, knownFrames),
    accuracyIncludingAbstentions: ratio(correct, knownFrames), accuracyOnClassifiedKnownFrames: ratio(correct, knownFrames - abstentions),
    perClass: Object.fromEntries(KNOWN.map(label => {
      const truePositive = confusion[label][label];
      const predictedPositive = KNOWN.reduce((sum, actual) => sum + confusion[actual][label], 0);
      const actualPositive = LABELS.reduce((sum, predicted) => sum + confusion[label][predicted], 0);
      return [label, { truePositive, predictedPositive, actualPositive,
        precision: ratio(truePositive, predictedPositive), recall: ratio(truePositive, actualPositive) }];
    })) };
}

function validateTruth(truth, real) {
  if (!object(truth) || !Array.isArray(truth.labels) || !truth.labels.length) return "missing_ground_truth";
  if (real && (truth.independentOfModel !== true || !["manual-video-review", "visual-video-review"].includes(truth.method) ||
      typeof truth.reviewer !== "string" || !truth.reviewer.trim())) return "non_independent_ground_truth";
  let previousEnd = -Infinity;
  for (const segment of truth.labels) {
    if (!object(segment) || !finite(segment.startMs) || !finite(segment.endMs) || segment.startMs < 0 ||
        segment.endMs <= segment.startMs || segment.startMs < previousEnd || !LABELS.includes(segment.pose)) return "invalid_ground_truth_intervals";
    previousEnd = segment.endMs;
  }
  const expected = truth.expectedHold;
  if (expected !== undefined && expected !== null) {
    if (!object(expected) || typeof expected.eligible !== "boolean") return "invalid_expected_hold";
    if (expected.eligible && (!finite(expected.startMs) || !finite(expected.endMs) || expected.startMs < 0 || expected.endMs <= expected.startMs)) return "invalid_expected_hold";
    if (expected.censored !== undefined && typeof expected.censored !== "boolean") return "invalid_expected_hold";
  }
  const uncertainty = expected?.boundaryUncertaintyMs ?? truth.boundaryUncertaintyMs ?? 0;
  return finite(uncertainty) && uncertainty >= 0 ? null : "invalid_ground_truth_uncertainty";
}

function truthAt(labels, timestamp) {
  return labels.find((segment, index) => timestamp >= segment.startMs &&
    (timestamp < segment.endMs || index === labels.length - 1 && timestamp === segment.endMs))?.pose ?? null;
}

// Read-only input diagnostics. These do not replace or modify production decisions.
function diagnose(frames, production) {
  const names = ["neck", "tailBottom", ...["left", "right"].flatMap(side =>
    ["FrontElbow", "FrontKnee", "FrontPaw", "BackElbow", "BackKnee", "BackPaw"].map(name => side + name))];
  const validObservation = point => object(point) && finite(point.x) && finite(point.y) && finite(point.confidence) &&
    point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1 && point.confidence >= 0 && point.confidence <= 1;
  const counts = { sampledFrames: frames.length, nativePoseFrames: 0, nativeUnknownFrames: 0, nativeZeroAnimalFrames: 0,
    nativeMultipleAnimalFrames: 0, classifierKnownFrames: 0, classifierUnknownFrames: 0,
    unknownNativeState: 0, unknownAnimalCount: 0, unknownInvalidDimensions: 0,
    unknownClassifierRule: 0, unknownUndiagnosed: 0 };
  const reasons = {};
  const joints = Object.fromEntries(names.map(name => [name, { present: 0, validObservation: 0, confidences: [] }]));
  for (const frame of frames) {
    if (frame.state === "pose") counts.nativePoseFrames++; else counts.nativeUnknownFrames++;
    if (frame.animalCount === 0) counts.nativeZeroAnimalFrames++;
    if (frame.animalCount > 1) counts.nativeMultipleAnimalFrames++;
    names.forEach(name => {
      const point = frame.keypoints?.[name], observation = joints[name];
      if (object(point)) observation.present++;
      if (validObservation(point)) observation.validObservation++;
      if (finite(point?.confidence)) observation.confidences.push(point.confidence);
    });
    const predicted = production.classifyEvaluationPose(frame);
    const diagnostic = production.getPoseDiagnostics?.(frame);
    if (diagnostic) {
      if (diagnostic.label !== predicted || typeof diagnostic.reasonCode !== "string" || !diagnostic.reasonCode) {
        throw new Error("Classifier diagnostics disagree with the production prediction.");
      }
      reasons[diagnostic.reasonCode] = (reasons[diagnostic.reasonCode] ?? 0) + 1;
    }
    if (predicted !== "unknown") { counts.classifierKnownFrames++; continue; }
    counts.classifierUnknownFrames++;
    if (frame.state !== "pose") counts.unknownNativeState++;
    else if (frame.animalCount !== 1) counts.unknownAnimalCount++;
    else if (!finite(frame.frameWidth) || !finite(frame.frameHeight) || frame.frameWidth <= 0 || frame.frameHeight <= 0) counts.unknownInvalidDimensions++;
    else if (diagnostic) counts.unknownClassifierRule++;
    else counts.unknownUndiagnosed++;
  }
  return { note: "Raw confidence is not calibrated action accuracy. Rule reasons come only from the loaded production classifier; no thresholds are inferred.",
    source: production.diagnosticSource, policy: production.diagnosticPolicy, reasonCounts: reasons, counts,
    keypoints: Object.fromEntries(names.map(name => [name, { present: joints[name].present, validObservation: joints[name].validObservation,
      confidence: statistics(joints[name].confidences) }])) };
}

async function fileHash(filename) {
  const digest = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(filename)) digest.update(chunk);
  return digest.digest("hex");
}

function memoryAdapter() {
  const values = new Map();
  let writes = 0;
  return { adapter: { getItem: async key => values.get(key) ?? null, setItem: async (key, value) => { writes++; values.set(key, value); } },
    writes: () => writes };
}

/** Exercise production persistence with a disclosed in-memory adapter, never user records. */
async function auditStorage(production, result, id) {
  const memory = memoryAdapter(), store = production.createLongestHoldRecordsStore(memory.adapter);
  const scope = { userId: "evaluation-user", dogId: "evaluation-dog" };
  const input = { recordingId: id, result, recordedAt: "2026-01-01T00:00:00.000Z" };
  if (result.status !== "verified") {
    let rejected = false;
    try { await store.save(scope, input); } catch { rejected = true; }
    return { adapter: "in-memory; not device persistence", applicable: "non-verified rejection",
      nonVerifiedRejected: rejected && memory.writes() === 0 && (await store.load(scope)).records.length === 0 };
  }
  const saved = await Promise.all([store.save(scope, input), store.save(scope, input)]);
  const loaded = await store.load(scope);
  const otherDog = await store.load({ ...scope, dogId: "another-dog" });
  const otherUser = await store.load({ ...scope, userId: "another-user" });
  const failing = production.createLongestHoldRecordsStore({ getItem: async () => null,
    setItem: async () => { throw new Error("Simulated evaluation write failure"); } });
  let failureRejected = false;
  try { await failing.save(scope, input); } catch { failureRejected = true; }
  const afterFailure = await failing.load(scope);
  return { adapter: "in-memory; not device persistence", applicable: "verified save",
    idempotent: saved[0].alreadySaved === false && saved[1].alreadySaved === true && memory.writes() === 1 && loaded.records.length === 1,
    storedScoreMatches: loaded.records[0]?.heldMs === result.heldMs && loaded.personalBests[result.stance]?.heldMs === result.heldMs,
    scopeIsolated: otherDog.records.length === 0 && otherUser.records.length === 0,
    writeFailureDoesNotCreatePB: failureRejected && afterFailure.records.length === 0 && afterFailure.personalBests[result.stance] === null };
}

/** Real production save/load in separate OS processes with temporary files. */
function auditFileStorage(root, round, result, id, productionFiles, extractorFile) {
  const temporaryRoot = path.resolve(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(temporaryRoot, "paws-hold-file-audit-"));
  const run = phase => {
    const child = spawnSync(process.execPath, [path.join(__dirname, "evaluate-store-worker.cjs"), phase, directory], {
      input: JSON.stringify({ root, round, id, productionFiles, extractorFile }), encoding: "utf8", timeout: 30000, maxBuffer: 4 * 1024 * 1024,
      windowsHide: true,
    });
    if (child.error || child.status !== 0) throw new Error(`File storage audit ${phase} failed: ${child.error?.message ?? child.stderr.trim()}`);
    return JSON.parse(child.stdout);
  };
  const isolated = phase => phase.otherDog.records.length === 0 && phase.otherUser.records.length === 0;
  try {
    const saved = run("save"), reloaded = run("reload");
    const common = { adapter: "Node filesystem in isolated temporary directory; not device AsyncStorage",
      separateProcesses: saved.pid !== reloaded.pid,
      scopeIsolated: isolated(saved) && isolated(reloaded) };
    if (result.status !== "verified") return { ...common, applicable: "non-verified rejection", processCount: 2,
      nonVerifiedRejected: saved.nonVerifiedRejected && reloaded.nonVerifiedRejected && saved.writes === 0 && reloaded.writes === 0 &&
        saved.loaded.records.length === 0 && reloaded.loaded.records.length === 0 };
    const failed = run("failure"), final = run("final");
    const record = reloaded.loaded.records[0];
    return { ...common, applicable: "verified save", processCount: 4,
      clonedResultRejected: saved.clonedResultRejected === true, cancelledSaveRejected: saved.cancelledSaveRejected === true,
      idempotent: saved.idempotent && saved.writes === 1 && reloaded.loaded.records.length === 1 && reloaded.writes === 0 && reloaded.retryAlreadySaved,
      storedScoreMatches: record?.heldMs === result.heldMs && record?.startMs === result.startMs && record?.endMs === result.endMs &&
        record?.capped === result.capped && record?.reasonCode === result.reasonCode && record?.rulesVersion === result.rulesVersion &&
        reloaded.loaded.personalBests[result.stance]?.heldMs === result.heldMs,
      reloadMatchesSaved: JSON.stringify(saved.loaded) === JSON.stringify(reloaded.before),
      writeFailurePreservesRecordsAndPB: failed.writeFailureRejected === true && failed.writes === 0 && failed.writeAttempts === 1 &&
        JSON.stringify(reloaded.loaded) === JSON.stringify(final.loaded) && isolated(final),
    };
  } finally {
    const resolved = path.resolve(directory);
    if (path.dirname(resolved) !== temporaryRoot || !path.basename(resolved).startsWith("paws-hold-file-audit-")) {
      throw new Error("Refusing unexpected file audit cleanup path.");
    }
    fs.rmSync(resolved, { recursive: true, force: true });
  }
}

function group() {
  return { confusion: matrix(), frameKeys: new Map(), videoHashes: new Set(), duplicateFrames: 0, unlabelledFrames: 0,
    splits: new Map(), diagnosticCounts: {}, diagnosticReasons: {},
    cases: [], verifiedDurations: { sit: [], down: [] }, intervalErrors: [], negativeCases: 0, positiveCases: 0,
    falsePositiveVerified: 0, missedPositive: 0, verifiedWithoutExpectedHold: 0, overReported: 0, wrongInterval: 0, censoringMismatch: 0 };
}

function summarize(value, includeSplits = true) {
  const eligible = value.cases.length;
  const signed = name => value.intervalErrors.map(item => item[name]);
  const absolute = name => signed(name).map(Math.abs);
  return { evaluatedCases: eligible, uniqueVideos: value.videoHashes.size, ...postureMetrics(value.confusion), diagnosticCounts: value.diagnosticCounts,
    classifierDiagnosticReasons: value.diagnosticReasons,
    ...(includeSplits ? { bySplit: Object.fromEntries([...value.splits].map(([split, summary]) => [split, summarize(summary, false)])) } : {}),
    duplicateFrameObservationsExcluded: value.duplicateFrames, unlabelledFrameObservations: value.unlabelledFrames,
    scoreStatusCounts: Object.fromEntries(["verified", "unclear", "not_performed"].map(status => [status, value.cases.filter(item => item.verification.status === status).length])),
    manuallyEligibleCases: value.positiveCases, manuallyIneligibleCases: value.negativeCases,
    falsePositiveVerifiedScores: value.falsePositiveVerified, falsePositiveVerifiedScoreRate: ratio(value.falsePositiveVerified, value.negativeCases),
    eligibleCasesWithoutVerifiedScore: value.missedPositive, verifiedScoresWithoutExpectedHoldAnnotation: value.verifiedWithoutExpectedHold,
    durationOverReportsBeyondAnnotationTolerance: value.overReported, intervalsOutsideAnnotationTolerance: value.wrongInterval,
    censoringMismatchesOnVerifiedScores: value.censoringMismatch,
    holdIntervalErrorsMs: { matchedVerifiedCases: value.intervalErrors.length, startSigned: statistics(signed("startMs")),
      endSigned: statistics(signed("endMs")), durationSigned: statistics(signed("durationMs")),
      startAbsolute: statistics(absolute("startMs")), endAbsolute: statistics(absolute("endMs")), durationAbsolute: statistics(absolute("durationMs")) },
    verifiedDurationDistributionMs: { sit: statistics(value.verifiedDurations.sit), down: statistics(value.verifiedDurations.down) },
    storageContractFailures: value.cases.filter(item => Object.values(item.storageAudit).some(entry => entry === false)).map(item => item.id),
    fileStorageAuditCases: value.cases.filter(item => item.fileStorageAudit).length,
    fileStorageContractFailures: value.cases.filter(item => item.fileStorageAudit && Object.values(item.fileStorageAudit).some(entry => entry === false)).map(item => item.id),
    groundTruthReviewers: [...new Set(value.cases.map(item => `${item.groundTruth.reviewerKind ?? "unspecified"}: ${item.groundTruth.reviewer ?? "synthetic fixture"}`))] };
}

async function evaluateManifest(manifest, options = {}) {
  if (!object(manifest) || manifest.version !== 1 || !Array.isArray(manifest.cases)) throw new Error("A version 1 manifest with cases[] is required.");
  const root = options.root ?? ROOT, baseDir = options.baseDir ?? process.cwd();
  const production = loadProduction(root, { extractorFile: options.extractorFile }), extractorHash = production.extractor.sha256;
  const groups = { "real-video": group(), "exploratory-real-video": group(), synthetic: group() }, cases = [], ids = new Set(), hashes = new Map();
  const captureStrata = new Map();
  const sourceSplits = new Map(), leakedSources = new Set();
  for (const entry of manifest.cases) {
    if (entry?.dataKind !== "real-video") continue;
    const source = entry.sourceGroup ?? entry.video?.sha256 ?? entry.sha256;
    const split = entry.split ?? "unspecified";
    if (!source) continue;
    if (sourceSplits.has(source) && sourceSplits.get(source) !== split) leakedSources.add(source);
    sourceSplits.set(source, split);
  }
  for (const entry of manifest.cases) {
    if (!object(entry) || typeof entry.id !== "string" || !entry.id.trim() || ids.has(entry.id)) throw new Error("Every case needs a unique, nonempty id.");
    ids.add(entry.id);
    const result = { id: entry.id, dataKind: entry.dataKind, status: "skipped", reason: null };
    cases.push(result);
    if (!["real-video", "synthetic"].includes(entry.dataKind)) { result.reason = "invalid_data_kind"; continue; }
    const real = entry.dataKind === "real-video";
    const capture = real ? validateCaptureCase(entry, manifest) : null;
    if (real && !capture.ok) { result.reason = capture.reason; continue; }
    if (real) result.capture = { ...capture, metadata: entry.capture };
    const split = entry.split ?? "unspecified", sourceGroup = entry.sourceGroup ?? entry.video?.sha256 ?? entry.sha256;
    if (!["calibration", "heldout", "regression", "unspecified"].includes(split)) { result.reason = "invalid_split"; continue; }
    if (real && leakedSources.has(sourceGroup)) { result.reason = "source_group_split_leakage"; continue; }
    const truthError = validateTruth(entry.groundTruth, real);
    if (truthError) { result.reason = truthError; continue; }
    if (!["sit", "down"].includes(entry.stance) || !finite(entry.cueVideoMs) || entry.cueVideoMs < 0 ||
        !finite(entry.endVideoMs) || entry.endVideoMs <= entry.cueVideoMs || typeof entry.capped !== "boolean" ||
        entry.allowTruncatedHold !== undefined && typeof entry.allowTruncatedHold !== "boolean") { result.reason = "invalid_round_parameters"; continue; }
    if (typeof entry.analysisPath !== "string" || path.extname(entry.analysisPath).toLowerCase() !== ".json") { result.reason = "missing_native_output"; continue; }
    const analysisFile = path.resolve(baseDir, entry.analysisPath);
    if (!fs.existsSync(analysisFile)) { result.reason = "missing_native_output"; continue; }
    try {
      const rawBytes = fs.readFileSync(analysisFile), raw = JSON.parse(rawBytes.toString("utf8"));
      let analysis = object(raw) && object(raw.analysis) ? raw.analysis : raw;
      if (!object(analysis) || analysis.version !== 1 || analysis.source !== SOURCE || !Array.isArray(analysis.frames)) { result.reason = "invalid_native_output"; continue; }
      const expectedHash = entry.video?.sha256 ?? entry.sha256;
      const videoPath = entry.video?.path ?? entry.videoPath;
      if (real) {
        if (!sha(expectedHash) || !sha(raw.inputVideoSha256) || raw.inputVideoSha256.toLowerCase() !== expectedHash.toLowerCase()) { result.reason = "unbound_video_provenance"; continue; }
        if (raw.extractorSha256 !== extractorHash) { result.reason = "native_extractor_source_mismatch"; continue; }
        if (typeof raw.platform !== "string" || !raw.platform.trim()) { result.reason = "missing_native_platform"; continue; }
        if (videoPath !== undefined) {
          if (typeof videoPath !== "string" || !/\.(mp4|mov|m4v|avi|mkv|webm)$/i.test(videoPath)) { result.reason = "invalid_video_path"; continue; }
          const videoFile = path.resolve(baseDir, videoPath);
          if (!fs.existsSync(videoFile)) { result.reason = "missing_source_video"; continue; }
          if (!hashes.has(videoFile)) hashes.set(videoFile, await fileHash(videoFile));
          if (hashes.get(videoFile) !== expectedHash.toLowerCase()) { result.reason = "source_video_hash_mismatch"; continue; }
        }
      }
      if (Object.hasOwn(analysis, "experimental") || Object.hasOwn(analysis, "preprocessingVersion")) {
        if (options.allowExperimentalEvidence !== true) { result.reason = "experimental_native_output_not_allowed"; continue; }
        if (!real || !options.extractorFile || production.extractor.experimental !== true || raw.extractor !== production.extractor.file ||
            raw.extractorSha256 !== extractorHash || analysis.experimental !== true || analysis.preprocessingVersion !== "dog-detector-crop-v1") {
          result.reason = "unsupported_experimental_evidence"; continue;
        }
        // Counterfactual evaluation only: production rejects these envelopes.
        // Exact source/video hashes were checked above. Preserve raw evidence
        // and remove only the two top-level transport markers before the rules.
        result.experimentalEvidence = { evaluationOnly: true, experimental: analysis.experimental,
          preprocessingVersion: analysis.preprocessingVersion, extractor: raw.extractor,
          extractorSha256: raw.extractorSha256, rawAnalysisSha256: hash(rawBytes),
          removedTopLevelFields: ["experimental", "preprocessingVersion"], numericObservationsChanged: false };
        const { experimental, preprocessingVersion, ...unmarked } = analysis;
        analysis = unmarked;
      }
      const round = { stance: entry.stance, cueVideoMs: entry.cueVideoMs, endVideoMs: entry.endVideoMs,
        capped: entry.capped, allowTruncatedHold: entry.allowTruncatedHold, analysis };
      const outcome = production.verifyLongestHold(round);
      const target = groups[real && capture.tier === "exploratory" ? "exploratory-real-video" : entry.dataKind], confusion = matrix(), observations = [];
      const roundFrames = analysis.frames.filter(frame => finite(frame?.timestampMs) && frame.timestampMs >= entry.cueVideoMs && frame.timestampMs <= entry.endVideoMs);
      const diagnostics = diagnose(roundFrames, production);
      let unlabelled = 0;
      for (const frame of roundFrames) {
        const actual = truthAt(entry.groundTruth.labels, frame.timestampMs);
        if (actual === null) { unlabelled++; continue; }
        const predicted = production.classifyEvaluationPose(frame);
        confusion[actual][predicted]++;
        observations.push({ key: `${real ? expectedHash.toLowerCase() : entry.id}:${frame.timestampMs}`, actual, predicted });
      }
      if (observations.some(item => target.frameKeys.has(item.key) && target.frameKeys.get(item.key) !== `${item.actual}:${item.predicted}`)) {
        result.reason = "conflicting_annotations_or_native_predictions"; continue;
      }
      const storageAudit = await auditStorage(production, outcome, entry.id);
      const fileStorageAudit = options.fileStorageAudit ? auditFileStorage(root, round, outcome, entry.id, production.files, options.extractorFile) : null;
      Object.assign(result, { status: "evaluated", reason: null, stance: entry.stance, split, sourceGroup: sourceGroup ?? null, diagnostics,
        verification: { status: outcome.status, heldMs: outcome.heldMs, startMs: outcome.startMs, endMs: outcome.endMs,
          capped: outcome.capped, reasonCode: outcome.reasonCode, method: outcome.method, rulesVersion: outcome.rulesVersion },
        posture: postureMetrics(confusion), storageAudit, ...(fileStorageAudit ? { fileStorageAudit } : {}),
        groundTruth: { method: entry.groundTruth.method, reviewer: entry.groundTruth.reviewer, reviewerKind: entry.groundTruth.reviewerKind,
          independentOfModel: entry.groundTruth.independentOfModel, expectedHold: entry.groundTruth.expectedHold ?? null },
        provenance: { nativeOutputSha256: hash(rawBytes), inputVideoSha256: expectedHash ?? null, extractorSha256: raw.extractorSha256 ?? null,
          platform: raw.platform ?? "synthetic", osVersion: raw.osVersion ?? null, poseRequestRevision: raw.poseRequestRevision ?? null,
          animalRequestRevision: raw.animalRequestRevision ?? null, video: entry.video ?? { path: videoPath ?? null } }, tags: entry.tags ?? null });
      if (!target.splits.has(split)) target.splits.set(split, group());
      const aggregates = [target, target.splits.get(split)];
      if (real) {
        const key = `${capture.tier}:${capture.pitchBand}`;
        if (!captureStrata.has(key)) captureStrata.set(key, group());
        aggregates.push(captureStrata.get(key));
      }
      for (const aggregate of aggregates) {
        aggregate.cases.push(result); aggregate.unlabelledFrames += unlabelled;
        Object.entries(diagnostics.counts).forEach(([key, count]) => { aggregate.diagnosticCounts[key] = (aggregate.diagnosticCounts[key] ?? 0) + count; });
        Object.entries(diagnostics.reasonCounts).forEach(([key, count]) => { aggregate.diagnosticReasons[key] = (aggregate.diagnosticReasons[key] ?? 0) + count; });
        if (sha(expectedHash)) aggregate.videoHashes.add(expectedHash.toLowerCase());
        observations.forEach(item => {
          if (aggregate.frameKeys.has(item.key)) { aggregate.duplicateFrames++; return; }
          aggregate.frameKeys.set(item.key, `${item.actual}:${item.predicted}`);
          aggregate.confusion[item.actual][item.predicted]++;
        });
        const expected = entry.groundTruth.expectedHold;
        if (expected?.eligible) aggregate.positiveCases++;
        else if (expected?.eligible === false) aggregate.negativeCases++;
        if (outcome.status === "verified") {
          aggregate.verifiedDurations[entry.stance].push(outcome.heldMs);
          if (expected?.eligible === false) aggregate.falsePositiveVerified++;
          else if (!expected) aggregate.verifiedWithoutExpectedHold++;
          else if (expected.eligible) {
            if (typeof expected.censored === "boolean") {
              result.censoringMatchesReference = outcome.capped === expected.censored;
              if (!result.censoringMatchesReference) aggregate.censoringMismatch++;
            }
            const tolerance = expected.boundaryUncertaintyMs ?? entry.groundTruth.boundaryUncertaintyMs ?? 0;
            const errors = { startMs: outcome.startMs - expected.startMs, endMs: outcome.endMs - expected.endMs,
              durationMs: outcome.heldMs - (expected.endMs - expected.startMs), boundaryUncertaintyMs: tolerance };
            result.holdIntervalErrorMs = errors; aggregate.intervalErrors.push(errors);
            // Both annotated endpoints may be uncertain, so duration tolerance is twice the boundary tolerance.
            if (errors.durationMs > 2 * tolerance) aggregate.overReported++;
            if (Math.abs(errors.startMs) > tolerance || Math.abs(errors.endMs) > tolerance) aggregate.wrongInterval++;
          }
        } else if (expected?.eligible) aggregate.missedPositive++;
      }
    } catch (error) {
      result.status = "error";
      result.reason = error instanceof SyntaxError ? "invalid_native_json" : "evaluation_failed";
      result.message = error instanceof Error ? error.message : "Unknown evaluation error";
    }
  }
  return { version: 1, production: { rulesVersion: production.LONGEST_HOLD_RULES_VERSION, method: production.LONGEST_HOLD_METHOD, extractor: production.extractor, files: production.files },
    evaluationTools: ["evaluate.cjs", "capture-contract.cjs", ...(options.fileStorageAudit ? ["evaluate-store-worker.cjs"] : [])].map(file => ({
      file: `scripts/hold-validation/${file}`, sha256: hash(fs.readFileSync(path.join(__dirname, file))),
    })),
    scoreContract: { unit: "milliseconds", formula: "floor(endMs - startMs)", accuracyWeightedFormula: false,
      confidenceMeaning: "Keypoint observation confidence gates evidence; it is not action accuracy or a score weight.",
      rightCensoredMeaning: "capped=true reports a minimum observed duration, not a completed maximum hold." },
    captureProtocol: CAPTURE_PROTOCOL,
    captureCoverage: summarizeCaptureCoverage(manifest.cases.filter(entry => entry?.dataKind === "real-video"), manifest),
    realVideoScope: "Confirmed handheld capture with measured pitch/yaw only. This is not an automatic acceptance verdict.",
    interpretation: ["Retired side-view footage is excluded by the mandatory capture contract.",
      "Estimated angles or visually inferred handheld capture appear only in exploratoryRealVideo; never pooled into realVideo acceptance evidence.",
      "Real-video and synthetic cases are never pooled.", "Zero-denominator rates are null, never 100%.",
      "Unknown predictions are abstentions; ambiguous manual labels are excluded from accuracy denominators.",
      "Frame metrics do not establish device, breed, or independent-dog generalization.",
      "Stand is a posture label, not a motion label. Movement/transition must be annotated separately; never relabel walking as a posture class named other.",
      "Agent visual review is not human adjudication. Native macOS results are not an iPhone runtime test.",
      "Storage checks use production logic with an in-memory adapter, not AsyncStorage on a device.",
      ...(options.fileStorageAudit ? ["Additional storage checks write isolated temporary files and reload in a different Node process; this is not native AsyncStorage durability."] : [])],
    totals: { declaredCases: manifest.cases.length, realVideoEvaluated: groups["real-video"].cases.length + groups["exploratory-real-video"].cases.length,
      syntheticEvaluated: groups.synthetic.cases.length, skippedCases: cases.filter(item => item.status === "skipped").length,
      errorCases: cases.filter(item => item.status === "error").length },
    realVideo: summarize(groups["real-video"]), exploratoryRealVideo: summarize(groups["exploratory-real-video"]),
    byCapturePitch: Object.fromEntries([...captureStrata].map(([key, value]) => [key, summarize(value, false)])),
    synthetic: summarize(groups.synthetic), cases };
}

async function evaluateFile(filename, options = {}) {
  const bytes = fs.readFileSync(filename);
  const report = await evaluateManifest(JSON.parse(bytes.toString("utf8")), { ...options, baseDir: path.dirname(path.resolve(filename)) });
  return { ...report, manifestSha256: hash(bytes) };
}

async function main(args) {
  if (args.includes("--help")) { console.log("node scripts/hold-validation/evaluate.cjs [--manifest manifest.json] [--output report.json] [--file-storage] [--extractor relative-source.swift]"); return; }
  let manifest = path.join(__dirname, "data-handheld-front-v1/manifest.json"), output = null, fileStorageAudit = false, extractorFile;
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--file-storage") { fileStorageAudit = true; continue; }
    if (!["--manifest", "--output", "--extractor"].includes(args[index]) || !args[index + 1]) throw new Error("Use --manifest PATH, --output PATH, --extractor PATH, and/or --file-storage.");
    if (args[index] === "--manifest") manifest = args[++index];
    else if (args[index] === "--extractor") extractorFile = args[++index];
    else output = args[++index];
  }
  const report = await evaluateFile(manifest, { fileStorageAudit, extractorFile }), text = `${JSON.stringify(report, null, 2)}\n`;
  if (output) { fs.mkdirSync(path.dirname(path.resolve(output)), { recursive: true }); fs.writeFileSync(output, text); }
  else process.stdout.write(text);
}

module.exports = { evaluateManifest, evaluateFile, loadProduction };
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
