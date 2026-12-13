# Active handheld frontal evaluation

Active contract: `handheld-front-0-60-v1`. Follow the [Korean collection and acceptance protocol](../../docs/qa/handheld-front-2026-11-12/PROTOCOL.md). The target is a naturally handheld phone in front of the dog, 0–60° downward from horizontal; yaw ±45° is an operational assumption.

**Current acceptance is not established.** Old side-view corpora/comparison workflows are retired. Changing their metadata does not make them eligible. This tool replays current posture/Hold rules; it does not train a model, run fresh inference or establish complete handheld game acceptance.

## Commands

Run from the repository root. The default manifest is `scripts/hold-validation/data-handheld-front-v1/manifest.json`. An empty eligible set reports zero measured cases and null rates; it is not an accuracy success.

```sh
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-handheld-front-v1/manifest.json --output docs/qa/handheld-front-2026-11-12/hold-replay.json
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-handheld-front-v1/manifest.json --output docs/qa/handheld-front-2026-11-12/hold-storage-replay.json --file-storage
```

Native runner arguments are positional: manifest, then output directory. Validation works on Windows without Apple Vision:

```sh
node scripts/hold-validation/native/run.mjs scripts/hold-validation/data-handheld-front-v1/manifest.json artifacts/handheld-front-v1-validation --validate-only
```

Actual extraction requires macOS and a fresh output directory:

```sh
node scripts/hold-validation/native/run.mjs scripts/hold-validation/data-handheld-front-v1/manifest.json artifacts/handheld-front-v1-native
```

Freeze source before inspecting new outputs. Staging creates a cloud-ready copy and audit; it does not submit or run inference:

```sh
node scripts/hold-validation/freeze-handheld-source.cjs docs/qa/handheld-front-2026-11-12/frozen-production.json
node scripts/hold-validation/stage-handheld-native.cjs handheld-front-v1 scripts/hold-validation/data-handheld-front-v1/manifest.json
```

Stage path: `.expo/hold-validation-handheld-front-v1-cloud`. Audit: `docs/qa/handheld-front-2026-11-12/handheld-front-v1-stage-audit.json`. Use new labels/report paths for subsequent runs. Do not overwrite first-pass evidence. An output manifest's `analysisPath` must point to the actual native files before replay.

## Manifest

Paths resolve relative to the manifest. The native runner requires case-level relative `videoPath`. When both hash forms are supplied, `sha256` and `video.sha256` must describe the same actual file. This is **illustrative metadata, not measured data or a submitted case**; replace every placeholder and measurement with reviewed evidence.

```json
{
  "version": 1,
  "captureProtocol": "handheld-front-0-60-v1",
  "cases": [{
    "id": "phone-dog-a-session-a",
    "dataKind": "real-video",
    "split": "heldout",
    "sourceGroup": "dog-a-household-a",
    "dogId": "dog-a",
    "videoPath": "clips/phone-dog-a-session-a.mp4",
    "sha256": "<actual 64-character SHA256>",
    "video": {
      "path": "clips/phone-dog-a-session-a.mp4",
      "sha256": "<same actual SHA256>",
      "sourceUrl": "<source or collection record>",
      "license": "<documented permission and allowed uses>"
    },
    "analysisPath": "native/phone-dog-a-session-a.analysis.json",
    "targetFps": 8,
    "stance": "sit",
    "cueVideoMs": 3000,
    "endVideoMs": 23000,
    "capped": true,
    "allowTruncatedHold": false,
    "capture": {
      "protocol": "handheld-front-0-60-v1",
      "view": "frontal",
      "pitchDegrees": { "min": 8, "max": 17, "method": "measured" },
      "yawDegrees": { "min": -10, "max": 12, "method": "measured" },
      "cameraHandling": "handheld_confirmed",
      "cameraMotion": "natural_handheld",
      "dogMotion": "stationary",
      "reviewedRangeMs": { "start": 0, "end": 23000 },
      "review": {
        "reviewer": "<independent source-video reviewer>",
        "reviewedAt": "<actual ISO-8601 timestamp>",
        "independentOfModel": true,
        "reviewedBeforeInference": true,
        "evidence": ["<camera measurement record>", "<reviewed source-video record>"]
      }
    },
    "groundTruth": {
      "method": "visual-video-review",
      "reviewer": "<independent annotator>",
      "reviewerKind": "human",
      "independentOfModel": true,
      "boundaryUncertaintyMs": 125,
      "labels": [{ "startMs": 3000, "endMs": 23000, "pose": "sit" }],
      "expectedHold": {
        "eligible": true,
        "startMs": 3000,
        "endMs": 23000,
        "censored": true
      }
    },
    "tags": ["frontal", "handheld", "full-round"]
  }]
}
```

Exact checks live in [capture-contract.cjs](capture-contract.cjs):

- view: `frontal/front_oblique`; pitch 0–60 and yaw −45–45, each with `measured/visual_estimate`.
- handling: `handheld_confirmed/handheld_observed`.
- camera motion: `natural_handheld/deliberate_camera_motion/none_visible/mixed`.
- dog motion: `stationary/moving/transitioning/mixed`.
- review: named reviewer, valid timestamp, nonempty evidence, independent of the model, before inference, covering cue through round end.

Only confirmed handling plus measured pitch **and** yaw produce capture tier `acceptance`; it means an acceptance **candidate**, not a passed game. Other allowed combinations are `exploratory`. Short exploratory clips may have 2–6-second windows, with the full-game coverage gap disclosed. A still image or unmeasured source cannot establish a measured pitch interval.

The validator cannot prove measurement truth, two-reviewer adjudication, 20-second capture or dog-ID isolation. `dogId` is collection metadata, not an enforced split gate. `sourceGroup` is enforced across splits; construct groups so the same dog/source/session cannot cross splits.

Ground truth comes from source-video review, never model predictions. An agent reviewer uses `reviewerKind: "agent"`. Frame posture labels are **`sit/down/stand/unknown`**. Walking may contain Stand posture while dog motion is moving; annotate those independently. The capture motion label is a coarse interval summary, not a detailed per-frame motion annotation. Do not map an old `other` label into Stand.

Intervals cannot overlap; start is inclusive and end exclusive except the final endpoint. Gaps are unlabelled and reported separately. Boundary uncertainty must reflect review resolution. `expectedHold` is the first independently annotated eligible interval; use `eligible:false` for a known negative and omit it when the outcome cannot be established. A requested Sit/Down hold can use Stand ground truth as a negative; this does not test a complete Combo Stand round.

## Native provenance

Real-video output must be a native envelope:

```json
{
  "analysis": {
    "version": 1,
    "source": "apple-vision-animal-pose-v1",
    "durationMs": 23000,
    "sampleIntervalMs": 125,
    "frames": []
  },
  "inputVideoSha256": "<actual source-video hash>",
  "extractorSha256": "<actual current Swift source hash>",
  "platform": "macOS",
  "osVersion": "<actual runtime>",
  "poseRequestRevision": 1,
  "animalRequestRevision": 1
}
```

The runner populates original PTS, dimensions, animal count, unknown states and keypoints. Never manufacture real-video observations. Missing output/labels or mismatched hashes is an exclusion, not zero error. Synthetic bare analysis objects remain synthetic.

`--extractor relative-source.swift` selects and hashes an alternative source for native extraction/replay; it does not deploy it or authorize experimental evidence. Production and default replay reject experimental markers. The dog-crop experiment is not installed in the app. Old comparison scripts are not a new-contract acceptance path.

## Report meaning

- Actual shared `classifyDogPosture`/diagnostics, production Hold verification and records code are loaded and hashed. No service calls or app-record access occur.
- Unknown predictions remain in recall/coverage denominators for known reference frames. Report confusion, abstentions, false awards, missed positive rounds and timing errors together.
- `captureCoverage` inventories tiers/bins and exclusions. Its `acceptanceEstablished` stays false. Do not pool exploratory and measured evidence into a calibrated-angle claim.
- Duplicate video-hash/PTS observations are counted once. Adjacent frames and repeated dog/session clips are correlated; frame counts do not imply independent confidence intervals.
- The frozen first heldout run remains the first result. Once it informs changes, the corpus becomes consumed development/regression evidence. The CLI cannot enforce reviewer blindness.
- A verified score on an independently ineligible case is a false positive. A positive case without a score is a miss. Timing metrics cover start/end/duration, censoring and over-report tolerance from boundary uncertainty.
- `--file-storage` uses isolated Node processes/files for duplicate, scope, score and failed-write checks; it does not validate iPhone AsyncStorage or power-loss durability.
- Posture/Hold replay is one layer. Combo, Spot/RGL floor tracking, camera-only movement, full-round phone capture, cue synchronization and saved-record E2E still require the protocol's separate tests.

