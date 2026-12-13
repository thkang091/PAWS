/// <reference types="node" />
/** All data in this suite are synthetic harness fixtures, not accuracy measurements. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { handheldCaptureFixture, HANDHELD_CAPTURE_TEST_PROTOCOL } from "./helpers/handheldCaptureFixture";
const { evaluateManifest, loadProduction } = require("../../scripts/hold-validation/evaluate.cjs");

let directory: string;
beforeEach(() => { directory = fs.mkdtempSync(path.join(os.tmpdir(), "paws-hold-eval-")); });
afterEach(() => {
  const resolved = path.resolve(directory);
  if (!resolved.startsWith(path.resolve(os.tmpdir()) + path.sep + "paws-hold-eval-")) throw new Error("Unexpected test cleanup path");
  fs.rmSync(resolved, { recursive: true, force: true });
});

function nativeFixture(pose: "sit" | "stand" = "sit") {
  const coordinates = pose === "sit"
    ? { neck: [0.4, 0.25], tailBottom: [0.65, 0.65], FrontElbow: [0.4, 0.42], FrontKnee: [0.4, 0.62],
      FrontPaw: [0.4, 0.8], BackElbow: [0.61, 0.65], BackKnee: [0.68, 0.7], BackPaw: [0.7, 0.8] }
    : { neck: [0.4, 0.3], tailBottom: [0.7, 0.31], FrontElbow: [0.4, 0.47], FrontKnee: [0.4, 0.64],
      FrontPaw: [0.4, 0.8], BackElbow: [0.7, 0.48], BackKnee: [0.7, 0.64], BackPaw: [0.7, 0.8] };
  const keypoints: Record<string, { x: number; y: number; confidence: number }> = {};
  Object.entries(coordinates).forEach(([name, [x, y]]) => {
    const names = name === "neck" || name === "tailBottom" ? [name] : [`left${name}`, `right${name}`];
    names.forEach(joint => { keypoints[joint] = { x, y, confidence: 0.95 }; });
  });
  return { version: 1, source: "apple-vision-animal-pose-v1", durationMs: 2000, sampleIntervalMs: 125,
    frames: Array.from({ length: 17 }, (_, index) => ({ timestampMs: index * 125, state: "pose", animalCount: 1,
      frameWidth: 1000, frameHeight: 1000, keypoints: structuredClone(keypoints) })) };
}

function fixtureCase(id: string, analysis = nativeFixture(), changes: Record<string, unknown> = {}) {
  fs.writeFileSync(path.join(directory, `${id}.json`), JSON.stringify(analysis));
  return { id, dataKind: "synthetic", stance: "sit", cueVideoMs: 0, endVideoMs: 2000, capped: true,
    analysisPath: `${id}.json`, groundTruth: { method: "synthetic-test-fixture", reviewerKind: "fixture", independentOfModel: false,
      labels: [{ startMs: 0, endMs: 2000, pose: "sit" }], expectedHold: { eligible: true, startMs: 0, endMs: 2000, censored: true } }, ...changes };
}
const manifest = (cases: unknown[]) => ({ version: 1, captureProtocol: HANDHELD_CAPTURE_TEST_PROTOCOL, cases });
const evaluate = (cases: unknown[]) => evaluateManifest(manifest(cases), { baseDir: directory });

test("an empty corpus honestly reports zero measured cases and null rates", async () => {
  const report = await evaluate([]);
  expect(report.totals).toEqual({ declaredCases: 0, realVideoEvaluated: 0, syntheticEvaluated: 0, skippedCases: 0, errorCases: 0 });
  expect(report.realVideo).toMatchObject({ evaluatedCases: 0, coverage: null, accuracyIncludingAbstentions: null,
    falsePositiveVerifiedScoreRate: null, holdIntervalErrorsMs: { matchedVerifiedCases: 0, durationAbsolute: { count: 0, mean: null } } });
  expect(report.scoreContract).toMatchObject({ unit: "milliseconds", accuracyWeightedFormula: false });
});

test("executes production verification and idempotent scoped storage without mixing synthetic metrics into real-video results", async () => {
  const report = await evaluate([fixtureCase("checked")]);
  expect(report.totals).toMatchObject({ syntheticEvaluated: 1, realVideoEvaluated: 0 });
  expect(report.realVideo.coverage).toBeNull();
  expect(report.synthetic).toMatchObject({ knownGroundTruthFrames: 17, coverage: 1,
    scoreStatusCounts: { verified: 1 }, verifiedDurationDistributionMs: { sit: { count: 1, mean: 2000 } }, storageContractFailures: [] });
  expect(report.cases[0].verification).toMatchObject({ status: "verified", heldMs: 2000 });
  expect(report.cases[0].storageAudit).toMatchObject({ idempotent: true, storedScoreMatches: true, scopeIsolated: true, writeFailureDoesNotCreatePB: true });
});

test("unknown predictions reduce recall/coverage while the legacy hold contract saves only the confirmed prefix", async () => {
  const analysis = nativeFixture(); analysis.frames[8].state = "unknown";
  const report = await evaluate([fixtureCase("occlusion", analysis)]);
  expect(report.synthetic.confusionMatrix.sit).toMatchObject({ sit: 16, unknown: 1 });
  expect(report.synthetic.coverage).toBeCloseTo(16 / 17);
  expect(report.synthetic.perClass.sit).toMatchObject({ precision: 1, recall: 16 / 17 });
  expect(report.synthetic.eligibleCasesWithoutVerifiedScore).toBe(0);
  expect(report.cases[0].verification).toMatchObject({ status: "verified", heldMs: 875,
    startMs: 0, endMs: 875, capped: true, reasonCode: "visibility_lost" });
  expect(report.cases[0].holdIntervalErrorMs.durationMs).toBe(-1125);
  expect(report.cases[0].storageAudit).toMatchObject({ storedScoreMatches: true, idempotent: true });
});

test.each(["too-short", "no-dog"])("%s evidence remains unclear and cannot be stored", async failure => {
  const analysis = nativeFixture();
  if (failure === "too-short") analysis.frames.forEach(frame => { if (frame.timestampMs >= 500) frame.state = "unknown"; });
  else { analysis.frames[8].state = "unknown"; analysis.frames[8].animalCount = 0; }
  const report = await evaluate([fixtureCase(failure, analysis)]);
  expect(report.cases[0].verification).toMatchObject({ status: "unclear", heldMs: null });
  expect(report.synthetic.eligibleCasesWithoutVerifiedScore).toBe(1);
  expect(report.cases[0].storageAudit.nonVerifiedRejected).toBe(true);
});

test("independent negative labels expose a false-positive award instead of blessing production output", async () => {
  const negative = fixtureCase("negative", nativeFixture(), { groundTruth: { method: "synthetic-test-fixture",
    labels: [{ startMs: 0, endMs: 2000, pose: "stand" }], expectedHold: { eligible: false } } });
  const report = await evaluate([negative]);
  expect(report.synthetic).toMatchObject({ falsePositiveVerifiedScores: 1, falsePositiveVerifiedScoreRate: 1,
    perClass: { sit: { precision: 0 }, stand: { recall: 0 } } });
  expect(report.synthetic.confusionMatrix.stand.sit).toBe(17);
});

test("shared evaluation preserves Stand as posture when synthetic image coordinates translate", async () => {
  const analysis = nativeFixture("stand");
  // Rigid fixture translation is not evidence of walking or camera motion.
  analysis.frames.forEach((frame, index) => Object.values(frame.keypoints).forEach(point => { point.x += index * 0.005; }));
  const report = await evaluate([fixtureCase("translated-stand", analysis, { groundTruth: {
    method: "synthetic-test-fixture", labels: [{ startMs: 0, endMs: 2000, pose: "stand" }], expectedHold: { eligible: false },
  } })]);
  expect(report.synthetic.confusionMatrix.stand).toEqual({ sit: 0, down: 0, stand: 17, unknown: 0 });
  expect(report.synthetic.perClass.stand).toMatchObject({ precision: 1, recall: 1 });
  expect(report.synthetic.confusionMatrix).not.toHaveProperty("other");
  expect(report.synthetic.confusionMatrix).not.toHaveProperty("walking");
  expect(report.cases[0].verification.status).toBe("not_performed");
  expect(report.cases[0].diagnostics).toMatchObject({ source: "src/features/dog-perception/posture.ts",
    policy: { version: "dog-posture-anatomy-v4" } });
});

test.each(["other", "walking"])("%s cannot substitute for an explicit posture label", async pose => {
  const report = await evaluate([fixtureCase(`invalid-pose-${pose}`, nativeFixture(), { groundTruth: {
    method: "synthetic-test-fixture", labels: [{ startMs: 0, endMs: 2000, pose }],
  } })]);
  expect(report.cases[0].reason).toBe("invalid_ground_truth_intervals");
  expect(report.totals.syntheticEvaluated).toBe(0);
});

test("reports signed interval error and duration over-report beyond annotation tolerance", async () => {
  const entry = fixtureCase("interval", nativeFixture(), { groundTruth: { method: "synthetic-test-fixture", boundaryUncertaintyMs: 100,
    labels: [{ startMs: 0, endMs: 2000, pose: "sit" }], expectedHold: { eligible: true, startMs: 125, endMs: 1875, censored: true } } });
  const report = await evaluate([entry]);
  expect(report.cases[0].holdIntervalErrorMs).toMatchObject({ startMs: -125, endMs: 125, durationMs: 250 });
  expect(report.synthetic).toMatchObject({ durationOverReportsBeyondAnnotationTolerance: 1, intervalsOutsideAnnotationTolerance: 1,
    holdIntervalErrorsMs: { durationSigned: { mean: 250 }, durationAbsolute: { mean: 250 } } });
});

test("ambiguous reference frames are separate from accuracy denominators", async () => {
  const entry = fixtureCase("ambiguous", nativeFixture(), { groundTruth: { method: "synthetic-test-fixture",
    labels: [{ startMs: 0, endMs: 2000, pose: "unknown" }] } });
  const report = await evaluate([entry]);
  expect(report.synthetic).toMatchObject({ ambiguousGroundTruthFrames: 17, knownGroundTruthFrames: 0, coverage: null,
    accuracyIncludingAbstentions: null, verifiedScoresWithoutExpectedHoldAnnotation: 1 });
});

test("a real-video case with missing native output stays unmeasured", async () => {
  const entry = fixtureCase("pending", nativeFixture(), { dataKind: "real-video", analysisPath: "not-created.json",
    capture: handheldCaptureFixture(),
    groundTruth: { method: "visual-video-review", reviewer: "Example agent reviewer", reviewerKind: "agent", independentOfModel: true,
      labels: [{ startMs: 0, endMs: 2000, pose: "sit" }] } });
  const report = await evaluate([entry]);
  expect(report.totals).toMatchObject({ realVideoEvaluated: 0, skippedCases: 1 });
  expect(report.cases[0].reason).toBe("missing_native_output");
});

test("real-video evaluation rejects predictions recycled as labels and unbound native output", async () => {
  const dependent = fixtureCase("dependent", nativeFixture(), { dataKind: "real-video", capture: handheldCaptureFixture() });
  const unbound = fixtureCase("unbound", nativeFixture(), { dataKind: "real-video", capture: handheldCaptureFixture(), groundTruth: {
    method: "visual-video-review", reviewer: "Independent fixture reviewer", independentOfModel: true,
    labels: [{ startMs: 0, endMs: 2000, pose: "sit" }] } });
  const report = await evaluate([dependent, unbound]);
  expect(report.cases.map((entry: { reason: string }) => entry.reason)).toEqual(["non_independent_ground_truth", "unbound_video_provenance"]);
  expect(report.totals.realVideoEvaluated).toBe(0);
});

test("experimental envelopes need explicit evaluation authorization and exact extractor provenance", async () => {
  // Synthetic harness data with provenance fields exercise the boundary only;
  // this test is never an accuracy measurement or a real native extraction.
  const extractorFile = "scripts/hold-validation/native/HoldPoseExtractorDogCrop.swift";
  const production = loadProduction(undefined, { extractorFile });
  const entry = fixtureCase("experimental-guard", nativeFixture(), {
    dataKind: "real-video", sha256: "a".repeat(64), capture: handheldCaptureFixture(), groundTruth: {
      method: "visual-video-review", reviewer: "Synthetic boundary-test fixture", independentOfModel: true,
      labels: [{ startMs: 0, endMs: 2000, pose: "sit" }],
    },
  });
  const raw = { analysis: { ...nativeFixture(), experimental: true, preprocessingVersion: "dog-detector-crop-v1" },
    inputVideoSha256: "a".repeat(64), extractor: extractorFile, extractorSha256: production.extractor.sha256,
    platform: "Synthetic test metadata, not a native run" };
  const file = path.join(directory, "experimental-guard.json");
  fs.writeFileSync(file, JSON.stringify(raw));
  const options = { baseDir: directory, extractorFile };
  const denied = await evaluateManifest(manifest([entry]), options);
  expect(denied.cases[0].reason).toBe("experimental_native_output_not_allowed");
  const allowed = await evaluateManifest(manifest([entry]), { ...options, allowExperimentalEvidence: true });
  expect(allowed.cases[0].verification).toMatchObject({ status: "verified", heldMs: 2000 });
  expect(allowed.cases[0].experimentalEvidence).toMatchObject({ evaluationOnly: true, numericObservationsChanged: false,
    removedTopLevelFields: ["experimental", "preprocessingVersion"] });
  expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual(raw);
  raw.analysis.preprocessingVersion = "unreviewed-preprocessor";
  fs.writeFileSync(file, JSON.stringify(raw));
  const unsupported = await evaluateManifest(manifest([entry]), { ...options, allowExperimentalEvidence: true });
  expect(unsupported.cases[0].reason).toBe("unsupported_experimental_evidence");
  raw.analysis.preprocessingVersion = "dog-detector-crop-v1";
  raw.extractorSha256 = "0".repeat(64);
  fs.writeFileSync(file, JSON.stringify(raw));
  const tampered = await evaluateManifest(manifest([entry]), { ...options, allowExperimentalEvidence: true });
  expect(tampered.cases[0].reason).toBe("native_extractor_source_mismatch");
});

test("overlapping reference intervals are rejected rather than double counted", async () => {
  const entry = fixtureCase("overlap", nativeFixture(), { groundTruth: { labels: [
    { startMs: 0, endMs: 1500, pose: "sit" }, { startMs: 1000, endMs: 2000, pose: "down" }] } });
  const report = await evaluate([entry]);
  expect(report.cases[0].reason).toBe("invalid_ground_truth_intervals");
});

test("duplicate case ids cannot inflate metrics or bypass recording idempotency", async () => {
  const entry = fixtureCase("duplicate");
  await expect(evaluate([entry, entry])).rejects.toThrow("unique");
});

test("diagnostics separate native/structural unknowns without inferring a uniform confidence threshold", async () => {
  const analysis = nativeFixture();
  analysis.frames[4].state = "unknown";
  analysis.frames[4].animalCount = 2;
  analysis.frames[8].keypoints = {};
  analysis.frames[12].frameWidth = 0;
  analysis.frames[16].animalCount = 2;
  const report = await evaluate([fixtureCase("diagnostics", analysis)]);
  const diagnostics = report.cases[0].diagnostics;
  expect(diagnostics.counts).toMatchObject({ nativeUnknownFrames: 1, nativeMultipleAnimalFrames: 2,
    classifierUnknownFrames: 4, unknownNativeState: 1, unknownAnimalCount: 1, unknownInvalidDimensions: 1 });
  expect(diagnostics.counts.unknownClassifierRule + diagnostics.counts.unknownUndiagnosed).toBe(1);
  expect(diagnostics).not.toHaveProperty("confidenceGateReadFromProduction");
  expect(diagnostics.keypoints.neck).toMatchObject({ present: 16, validObservation: 16, confidence: { min: 0.95 } });
  expect(report.cases[0].verification.status).toBe("unclear");
});

test("loader permits the exact split classifier only when production imports it", () => {
  const write = (file: string, contents: string) => {
    const absolute = path.join(directory, file); fs.mkdirSync(path.dirname(absolute), { recursive: true }); fs.writeFileSync(absolute, contents);
  };
  const flow = "src/features/game/flow/";
  write(`${flow}longestHoldVerification.ts`, "export const classifyLongestPose = () => 'unknown';");
  write(`${flow}longestHoldRecords.ts`, "export const createLongestHoldRecordsStore = () => null;");
  write("modules/paws-pose/ios/HoldPoseExtractor.swift", "// Synthetic loader fixture only");
  // No classifier file is required while the verifier still has its inline implementation.
  expect(loadProduction(directory).diagnosticSource).toBeNull();
  write(`${flow}longestPoseClassifier.ts`, "export const LONGEST_POSE_POLICY = { confidence: { neck: 0.12, knee: 0.8 } }; export const classifyLongestPose = () => 'unknown'; export const getLongestPoseDiagnostics = () => ({ label: 'unknown', reasonCode: 'test_policy' });");
  expect(loadProduction(directory).diagnosticSource).toBeNull();
  write(`${flow}longestHoldVerification.ts`, "export { classifyLongestPose } from './longestPoseClassifier';");
  const loaded = loadProduction(directory);
  expect(loaded.diagnosticSource).toBe(`${flow}longestPoseClassifier.ts`);
  expect(loaded.diagnosticPolicy.confidence).toEqual({ neck: 0.12, knee: 0.8 });
  expect(loaded.getPoseDiagnostics({})).toEqual({ label: "unknown", reasonCode: "test_policy" });
  expect(loaded.files.some((file: { file: string }) => file.file === `${flow}longestPoseClassifier.ts`)).toBe(true);
  write(`${flow}unexpected.ts`, "export const accidental = true;");
  write(`${flow}longestHoldVerification.ts`, "import './unexpected';");
  expect(() => loadProduction(directory)).toThrow("Unexpected production dependency");
});

test("wrong stance cannot turn an opposite posture into a stored duration", async () => {
  const entry = fixtureCase("opposite", nativeFixture(), { stance: "down", groundTruth: {
    method: "synthetic-test-fixture", labels: [{ startMs: 0, endMs: 2000, pose: "sit" }], expectedHold: { eligible: false } } });
  const report = await evaluate([entry]);
  expect(report.cases[0].verification.status).toBe("not_performed");
  expect(report.cases[0].storageAudit.nonVerifiedRejected).toBe(true);
  expect(report.synthetic.falsePositiveVerifiedScores).toBe(0);
});

test("a right-censored award mismatching the independently annotated completion is reported", async () => {
  const entry = fixtureCase("censoring", nativeFixture(), { groundTruth: { method: "synthetic-test-fixture",
    labels: [{ startMs: 0, endMs: 2000, pose: "sit" }], expectedHold: { eligible: true, startMs: 0, endMs: 2000, censored: false } } });
  const report = await evaluate([entry]);
  expect(report.cases[0].censoringMatchesReference).toBe(false);
  expect(report.synthetic.censoringMismatchesOnVerifiedScores).toBe(1);
});

test("file adapter reloads full and minimum scores, preserves PB on failure, and rejects insufficient evidence", async () => {
  const interrupted = nativeFixture(); interrupted.frames[8].state = "unknown";
  const unknown = nativeFixture(); unknown.frames.forEach(frame => { if (frame.timestampMs >= 500) frame.state = "unknown"; });
  const report = await evaluateManifest({ version: 1, cases: [fixtureCase("disk-verified"),
    fixtureCase("disk-minimum", interrupted), fixtureCase("disk-unknown", unknown)] },
    { baseDir: directory, fileStorageAudit: true });
  expect(report.totals.errorCases).toBe(0);
  expect(report.synthetic).toMatchObject({ fileStorageAuditCases: 3, fileStorageContractFailures: [] });
  expect(report.cases[0].fileStorageAudit).toMatchObject({ separateProcesses: true, scopeIsolated: true, processCount: 4,
    clonedResultRejected: true, cancelledSaveRejected: true, idempotent: true, storedScoreMatches: true,
    reloadMatchesSaved: true, writeFailurePreservesRecordsAndPB: true });
  expect(report.cases[1].verification).toMatchObject({ status: "verified", heldMs: 875, capped: true, reasonCode: "visibility_lost" });
  expect(report.cases[1].fileStorageAudit).toMatchObject({ separateProcesses: true, processCount: 4,
    idempotent: true, reloadMatchesSaved: true, storedScoreMatches: true, writeFailurePreservesRecordsAndPB: true });
  expect(report.cases[2].fileStorageAudit).toMatchObject({ separateProcesses: true, processCount: 2, nonVerifiedRejected: true });
}, 30000);

test("calibration and heldout metrics stay separate", async () => {
  const uncertain = nativeFixture(); uncertain.frames[8].state = "unknown";
  const report = await evaluate([fixtureCase("calibration", nativeFixture(), { split: "calibration" }),
    fixtureCase("heldout", uncertain, { split: "heldout" })]);
  expect(report.synthetic.bySplit.calibration).toMatchObject({ evaluatedCases: 1, coverage: 1 });
  expect(report.synthetic.bySplit.heldout).toMatchObject({ evaluatedCases: 1, coverage: 16 / 17 });
});

test("a source cannot leak from calibration into heldout", async () => {
  const first = fixtureCase("split-a", nativeFixture(), { dataKind: "real-video", split: "calibration", sourceGroup: "same-source", capture: handheldCaptureFixture() });
  const second = fixtureCase("split-b", nativeFixture(), { dataKind: "real-video", split: "heldout", sourceGroup: "same-source", capture: handheldCaptureFixture() });
  const report = await evaluate([first, second]);
  expect(report.cases.map((entry: { reason: string }) => entry.reason)).toEqual(["source_group_split_leakage", "source_group_split_leakage"]);
  expect(report.totals.realVideoEvaluated).toBe(0);
});

test("native evidence from a different production extractor is not counted as measured", async () => {
  const entry = fixtureCase("extractor", nativeFixture(), { dataKind: "real-video", sha256: "a".repeat(64), capture: handheldCaptureFixture(), groundTruth: {
    method: "visual-video-review", reviewer: "Independent fixture reviewer", independentOfModel: true,
    labels: [{ startMs: 0, endMs: 2000, pose: "sit" }] } });
  fs.writeFileSync(path.join(directory, "extractor.json"), JSON.stringify({ analysis: nativeFixture(),
    inputVideoSha256: "a".repeat(64), extractorSha256: "b".repeat(64), platform: "macOS" }));
  const report = await evaluate([entry]);
  expect(report.cases[0].reason).toBe("native_extractor_source_mismatch");
  expect(report.totals.realVideoEvaluated).toBe(0);
});

test("legacy footage without independently reviewed capture metadata is skipped before reading native evidence", async () => {
  const filename = path.join(directory, "must-not-read.json");
  fs.writeFileSync(filename, "This is deliberately not native JSON.");
  const entry = { id: "legacy-unreviewed", dataKind: "real-video", analysisPath: filename,
    cueVideoMs: 0, endVideoMs: 2000 };
  const reads = jest.spyOn(fs, "readFileSync");
  try {
    const oldManifest = await evaluateManifest({ version: 1, cases: [entry] }, { baseDir: directory });
    const missingMetadata = await evaluate([entry]);
    const retired = await evaluateManifest({ ...manifest([{ ...entry, capture: handheldCaptureFixture() }]), retired: true },
      { baseDir: directory });
    expect([oldManifest, missingMetadata, retired].map(report => report.cases[0].reason)).toEqual([
      "missing_or_unsupported_capture_protocol", "missing_or_unsupported_capture_metadata", "retired_capture_corpus",
    ]);
    for (const report of [oldManifest, missingMetadata, retired]) {
      expect(report.totals).toMatchObject({ realVideoEvaluated: 0, skippedCases: 1, errorCases: 0 });
      expect(report.realVideo.accuracyIncludingAbstentions).toBeNull();
      expect(report.exploratoryRealVideo.accuracyIncludingAbstentions).toBeNull();
    }
    expect(reads.mock.calls.some(([file]) => typeof file === "string" && path.resolve(file) === filename)).toBe(false);
  } finally { reads.mockRestore(); }
});

test("fabricated harness records keep measured, estimated, and synthetic metrics separate without declaring acceptance", async () => {
  // These envelopes intentionally impersonate the transport shape to test
  // aggregation. No video, calibrated angle, or native inference is involved.
  const production = loadProduction();
  const makeTransportCase = (id: string, hashDigit: string, exploratory: boolean) => {
    const capture = handheldCaptureFixture();
    if (exploratory) {
      capture.pitchDegrees = { min: 50, max: 60, method: "visual_estimate" };
      capture.cameraHandling = "handheld_observed";
    }
    const sha256 = hashDigit.repeat(64);
    const entry = fixtureCase(id, nativeFixture(), { dataKind: "real-video", sha256, capture, groundTruth: {
      method: "visual-video-review", reviewer: "Fabricated aggregation fixture; no video review", independentOfModel: true,
      labels: [{ startMs: 0, endMs: 2000, pose: exploratory ? "down" : "sit" }],
    } });
    fs.writeFileSync(path.join(directory, `${id}.json`), JSON.stringify({ analysis: nativeFixture(),
      inputVideoSha256: sha256, extractorSha256: production.extractor.sha256,
      platform: "Synthetic aggregation harness; not a native measurement" }));
    return entry;
  };
  const report = await evaluate([makeTransportCase("fabricated-measured", "a", false),
    makeTransportCase("fabricated-estimated", "b", true), fixtureCase("synthetic-only")]);
  expect(report.totals).toMatchObject({ realVideoEvaluated: 2, syntheticEvaluated: 1, skippedCases: 0, errorCases: 0 });
  expect(report.realVideo).toMatchObject({ evaluatedCases: 1, accuracyIncludingAbstentions: 1 });
  expect(report.exploratoryRealVideo).toMatchObject({ evaluatedCases: 1, accuracyIncludingAbstentions: 0 });
  expect(report.synthetic.evaluatedCases).toBe(1);
  expect(report.byCapturePitch["acceptance:20-40"].evaluatedCases).toBe(1);
  expect(report.byCapturePitch["exploratory:40-60"].evaluatedCases).toBe(1);
  expect(report.captureCoverage).toMatchObject({ acceptanceEstablished: false,
    tiers: { acceptance: { cases: 1 }, exploratory: { cases: 1 } } });
});
