> RETIRED 2026-11-12: the nine-clip side-view corpus and its runner/job were removed. This document and Swift source are historical diagnostics, not handheld capture validation. Use the active handheld-front protocol and native/run.mjs.

# Animal-count diagnostic probe — historical only

This is a separate diagnostic executable. It is **not a replacement extractor, classifier, score source or model evaluation result**. The frozen `longest-pose-anatomy-v2` policy and production Swift remain unchanged.

The runner accepts only the original nine calibration IDs with their already-authorized video SHA256 hashes, exactly 8 FPS sampling, and the original build 6 extractor SHA256. It rejects any newly sourced evaluation video. Validate inputs without running inference:

```sh
node scripts/hold-validation/native/run-probe.mjs scripts/hold-validation/data/manifest.json artifacts/hold-validation/probe --validate-only
```

On macOS 14+, remove `--validate-only`. The runner compiles `probe/main.swift` together with the unchanged production `HoldPoseExtractor.swift`, then processes each clip in its own process. The EAS custom configuration is `.eas/build/hold-native-probe.yml`; submission and upload staging remain the root agent's responsibility. Include the probe Swift file, runner, configuration, original extractor, manifest and the nine authorized media files in that archive.

The probe follows the production AVAssetReader BGRA path, preferred transform, CI orientation, actual decoded sample PTS, sampling rule, request initialization and joint mapping. It calls production `observation()` on the raw request results to record what the unchanged gate would do. Per-frame output includes:

- Pose request result count and each pose's observation confidence and full joint coordinates/confidences.
- Animal-recognition result count and each object's observation confidence, bounding box, all labels/confidences and whether it meets the existing dog-label threshold.
- The unchanged production gate's state/count.
- Explicit Vision NSError domain/code/description when request execution fails, and image/buffer failure states.

Animal boxes retain Vision's normalized **bottom-left** origin. Joint coordinates and the derived `jointExtentTopLeft` use a **top-left** origin. An animal-pose observation has no detector bounding box here; the joint extent is only the extrema of returned joints with confidence greater than zero. It must not be treated as a detector's animal box. Low-confidence joints may make that extent unreliable.

Outputs end in `.probe.json`, have `kind: animal-detection-probe-envelope-v1`, `diagnosticsOnly: true`, and a `probe` field rather than an `analysis` field. `probe-run.json` records input/source/harness/manifest/output hashes and process failures. Compilation or a failed case still leaves diagnostic artifacts for the EAS `always()` upload step. A frame-level `vision_error` is preserved inside a completed probe, so inspect these counts separately from process exit codes.

Inspect sit-platform-a around 2533.333ms and compare the current pose/animal counts, confidences and boxes before suggesting a cause for its count=2 gate. This is a **new inference execution**: same source/input does not guarantee identical observations across runs or OS implementations. If the anomaly does not reproduce, state that rather than assigning a cause to the old result. The probe does not identify whether an observation is a true extra animal; that still requires visual comparison.

Windows checks cover runner syntax and exact authorized inputs only. Actual Swift compilation and Apple Vision execution require the macOS job. This does not test iPhone camera capture or iOS/macOS parity.
