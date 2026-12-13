import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const { validateCaptureCase, CAPTURE_PROTOCOL } = createRequire(import.meta.url)('../capture-contract.cjs');

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const argv = process.argv.slice(2);
const manifestPath = resolve(root, argv[0] ?? 'scripts/hold-validation/data-handheld-front-v1/manifest.json');
const output = resolve(root, argv[1] ?? 'artifacts/hold-validation/native');
const validateOnly = argv.includes('--validate-only');
const extractorOption = argv.indexOf('--extractor');
if (extractorOption >= 0 && !argv[extractorOption + 1]) throw new Error('--extractor requires a project-relative Swift source path.');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const extractorFile = extractorOption >= 0 ? argv[extractorOption + 1] : 'modules/paws-pose/ios/HoldPoseExtractor.swift';
const sourcePath = resolve(root, extractorFile);
const harnessPath = join(root, 'scripts/hold-validation/native/main.swift');
const within = (base, candidate) => {
  const path = relative(base, candidate);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
};

function validateManifest() {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if ((manifest.version !== undefined && manifest.version !== 1) || !Array.isArray(manifest.cases) || !manifest.cases.length || manifest.cases.length > 100) {
    throw new Error('Expected a version 1 manifest with 1–100 video cases.');
  }
  const ids = new Set();
  const cases = manifest.cases.map(entry => {
    if (!entry || typeof entry.id !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,79}$/.test(entry.id) || ids.has(entry.id)) {
      throw new Error('Video case IDs must be unique lowercase identifiers.');
    }
    ids.add(entry.id);
    const capture = validateCaptureCase(entry, manifest);
    if (!capture.ok) throw new Error(`Capture contract rejected ${entry.id}: ${capture.reason}`);
    if (typeof entry.videoPath !== 'string' || isAbsolute(entry.videoPath)) throw new Error(`Use a relative videoPath for ${entry.id}.`);
    const video = realpathSync(resolve(dirname(manifestPath), entry.videoPath));
    if (!within(root, video)) throw new Error(`Video for ${entry.id} must stay inside the uploaded project.`);
    const videoSha256 = digest(readFileSync(video));
    if (entry.sha256 !== undefined && (!/^[a-f0-9]{64}$/.test(entry.sha256) || videoSha256 !== entry.sha256)) {
      throw new Error(`Video SHA256 mismatch for ${entry.id}.`);
    }
    const targetFps = entry.targetFps ?? 8;
    if (!Number.isFinite(targetFps) || targetFps < 2 || targetFps > 15) throw new Error(`Invalid sample rate for ${entry.id}.`);
    return { id: entry.id, video, videoSha256, targetFps, capture };
  });
  return { manifest, cases };
}

try {
  if (!within(root, output)) throw new Error('The artifact directory must stay inside the uploaded project.');
  if (!within(root, sourcePath) || !sourcePath.endsWith('.swift')) throw new Error('The extractor must be a Swift source inside the uploaded project.');
  const { cases } = validateManifest();
  const extractorSha256 = digest(readFileSync(sourcePath));
  if (validateOnly) {
    console.log(JSON.stringify({ status: 'inputs_validated', caseCount: cases.length, extractorSha256, inferenceExecuted: false }));
    process.exit(0);
  }
  if (process.platform !== 'darwin') throw new Error('Real Apple Vision execution requires a macOS host. No inference was run.');
  if (existsSync(output) && readdirSync(output).length) throw new Error('Use a fresh artifact directory; old evidence must not be mixed with a new run.');
  mkdirSync(output, { recursive: true });
  const binary = join(output, 'hold-pose-extractor');
  const architecture = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x86_64' : null;
  if (!architecture) throw new Error('Unsupported macOS architecture.');
  const compiler = spawnSync('xcrun', ['--sdk', 'macosx', 'swiftc', '-swift-version', '5', '-O',
    '-target', `${architecture}-apple-macos14.0`, '-framework', 'AVFoundation', '-framework', 'CoreImage', '-framework', 'Vision',
    sourcePath, harnessPath, '-o', binary], { encoding: 'utf8', timeout: 120_000 });
  writeFileSync(join(output, 'compiler.txt'), `${compiler.stdout ?? ''}${compiler.stderr ?? ''}`);
  if (compiler.status !== 0 || compiler.error) throw new Error('The unchanged native extractor could not compile; inspect compiler.txt artifact.');
  const version = spawnSync('xcrun', ['swiftc', '--version'], { encoding: 'utf8', timeout: 10_000 });
  const report = {
    version: 1, captureProtocol: CAPTURE_PROTOCOL, runtimePlatform: 'macOS', inferenceSource: 'apple-vision-animal-pose-v1',
    productionExtractor: relative(root, sourcePath).split(sep).join('/'), extractorSha256,
    experimentalExtractor: extractorOption >= 0,
    harnessSha256: digest(readFileSync(harnessPath)), manifestSha256: digest(readFileSync(manifestPath)),
    architecture, swiftVersion: version.stdout.trim(), startedAt: new Date().toISOString(),
    limitations: ['Stored-video inference on macOS; this does not exercise iPhone capture or live pose callbacks.',
      'Identical source does not establish identical model output or performance across macOS and iOS.',
      'Extracted frames alone are not a passing score or an accuracy measurement.'], cases: [],
  };
  let errors = 0;
  for (const entry of cases) {
    const filename = `${entry.id}.analysis.json`;
    const run = spawnSync(binary, [entry.video, String(entry.targetFps), join(output, filename)], {
      encoding: 'utf8', timeout: 135_000, maxBuffer: 1024 * 1024,
    });
    const diagnosticsFile = run.stderr?.trim() ? `${entry.id}.native-stderr.txt` : null;
    if (diagnosticsFile) writeFileSync(join(output, diagnosticsFile), run.stderr);
    let metadata;
    try { metadata = JSON.parse(run.stdout.trim()); } catch { metadata = { status: 'error', message: 'The native process did not return an evidence summary.' }; }
    let okay = !run.error && run.status === 0 && metadata.status === 'extracted' && existsSync(join(output, filename));
    if (okay) {
      try {
        const analysis = JSON.parse(readFileSync(join(output, filename), 'utf8'));
        if (analysis.version !== 1 || analysis.source !== 'apple-vision-animal-pose-v1' || !Array.isArray(analysis.frames)) {
          throw new Error('Unexpected native evidence contract.');
        }
        writeFileSync(join(output, filename), JSON.stringify({
          analysis, inputVideoSha256: entry.videoSha256,
          extractor: report.productionExtractor, extractorSha256,
          platform: 'macOS', osVersion: metadata.osVersion,
          poseRequestRevision: metadata.poseRequestRevision,
          animalRequestRevision: metadata.animalRequestRevision,
        }));
      } catch { okay = false; }
    }
    if (!okay) errors++;
    const result = { id: entry.id, videoSha256: entry.videoSha256, targetFps: entry.targetFps,
      ...metadata, status: okay ? 'extracted' : 'error',
      analysisFile: okay ? filename : null,
      analysisSha256: okay ? digest(readFileSync(join(output, filename))) : null,
      diagnosticsFile, processExitCode: run.status, processTimedOut: run.error?.code === 'ETIMEDOUT' };
    report.cases.push(result);
    writeFileSync(join(output, 'native-run.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ id: entry.id, status: result.status, frameCount: result.frameCount, poseFrameCount: result.poseFrameCount }));
  }
  report.completedAt = new Date().toISOString();
  report.errorCount = errors;
  writeFileSync(join(output, 'native-run.json'), JSON.stringify(report, null, 2));
  if (errors) process.exitCode = 1;
} catch (error) {
  console.error(JSON.stringify({ status: 'error', message: error.message }));
  process.exitCode = 1;
}
