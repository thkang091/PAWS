# Native extraction for the active handheld protocol

Active capture contract: `handheld-front-0-60-v1`. Read the [collection/acceptance protocol](../../../docs/qa/handheld-front-2026-11-12/PROTOCOL.md) and [manifest/evaluation guide](../evaluate.README.md) first.

The runner compiles the current `modules/paws-pose/ios/HoldPoseExtractor.swift` with `main.swift` and invokes real Apple Vision on stored videos. It is a macOS evaluation path, not a deployed iPhone app or complete game test. Old side-view examples and historical comparison stages are retired from active use.

## Eligible inputs

The active manifest is `scripts/hold-validation/data-handheld-front-v1/manifest.json`. Use version 1 with `captureProtocol`, cases containing relative `videoPath`, SHA256, cue/end timing, and the reviewed `capture` object documented in [capture-contract.cjs](../capture-contract.cjs). All input videos must stay inside the project being staged.

Cases require a reviewed frontal/front-oblique handheld view, pitch 0–60°, yaw −45–45°, separate camera/dog motion labels, and model-independent review before inference covering the entire requested interval. Measured pitch/yaw plus confirmed handheld handling produce an acceptance **candidate** tier. Visually estimated angles or observed-only handling remain exploratory.

Short exploratory clips do not establish full 20-second game behavior. Capture metadata alone never sets `acceptanceEstablished` to true. The runner accepts 1–100 cases per invocation and a target FPS of 2–15 (default 8). Plan grouped manifests without splitting dogs/sources/sessions across development and heldout.

## Validate, freeze and stage

Arguments to `run.mjs` are positional: manifest, then output directory. Windows may validate source files/metadata without running inference:

```sh
node scripts/hold-validation/native/run.mjs scripts/hold-validation/data-handheld-front-v1/manifest.json artifacts/handheld-front-v1-validation --validate-only
```

Freeze the current source before new outputs are inspected:

```sh
node scripts/hold-validation/freeze-handheld-source.cjs docs/qa/handheld-front-2026-11-12/frozen-production.json
```

Create a cloud-ready stage and audit without submitting a build:

```sh
node scripts/hold-validation/stage-handheld-native.cjs handheld-front-v1 scripts/hold-validation/data-handheld-front-v1/manifest.json
```

This creates `.expo/hold-validation-handheld-front-v1-cloud` and `docs/qa/handheld-front-2026-11-12/handheld-front-v1-stage-audit.json`. Use a new label for later runs. The stage audit is not proof of compilation, inference or game success.

## Run on macOS

Use macOS 14 or later with Xcode command-line tools and a fresh output directory. The runner supports arm64 and x86_64; Windows cannot execute Apple Vision.

```sh
node scripts/hold-validation/native/run.mjs scripts/hold-validation/data-handheld-front-v1/manifest.json artifacts/handheld-front-v1-native
```

Artifacts:

- `compiler.txt`: compiler output.
- `native-run.json`: manifest/source/harness hashes, runtime/toolchain and per-case execution outcomes.
- `<case-id>.analysis.json`: native observations wrapped with the actual source-video and extractor hashes, platform/OS and Vision request revisions.
- Optional `<case-id>.native-stderr.txt`: native diagnostics.

Do not replace unknown frames, modify confidences or manufacture keypoints. Retain actual PTS and image orientation/dimensions. A native error or missing envelope is an error/exclusion, not successful zero-error footage.

Point the evaluation manifest's `analysisPath` entries to the actual files before replay. Then use the commands in [evaluate.README.md](../evaluate.README.md). Preserve the first run and its frozen hashes; do not overwrite it.

## Alternative extractors

`--extractor relative-source.swift` explicitly selects another project-local Swift source. It must expose the same `HoldPoseExtractor` contract for the harness. Its source and hash are recorded. Selecting a source does not deploy it or authorize experimental payloads in production/replay.

`HoldPoseExtractorDogCrop.swift` and `DogCropGeometryChecks.swift` remain isolated experimental sources. They are not the active app implementation and do not establish the new filming contract. Production adapters reject experimental markers.

## What this does not establish

Stored-video inference does not test iPhone live capture/callbacks, cue/movie clock alignment, normal handheld camera movement, phone thermal performance, cross-platform numerical equivalence, complete 20-second games or saved-record durability.

Current image-anchor motion and fixed image polygons cannot separate camera movement from dog/world movement. The active protocol explicitly treats these as unresolved acceptance blockers. Frame counts and pose detections alone are neither posture accuracy nor a verified game score.

