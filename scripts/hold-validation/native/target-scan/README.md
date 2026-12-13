> RETIRED 2026-11-12: the nine-clip side-view corpus and its runner were removed. The preserved smoke output does not validate handheld floor tracking or target accuracy. New target evaluation needs actual handheld video with independently labelled moving-camera floor geometry.

# Target rectangle smoke test — historical only

This job compiles an unchanged byte copy of `modules/paws-pose/ios/TargetRectangleDetector.swift`, then runs the scanner on exactly the nine approved v2 input files. It checks execution and the output schema. These videos have no labelled target boundaries: **this does not measure target detection accuracy**. The tap is always the arbitrary preview center, with a 390 × 844 viewport. Zero candidates or a null selection is a valid result.

Validate the local paths and SHA256 values without native execution:

```sh
node scripts/hold-validation/native/run-target-scan.mjs --validate-only
```

On a macOS host with Xcode command-line tools, use a fresh output directory:

```sh
node scripts/hold-validation/native/run-target-scan.mjs scripts/hold-validation/data-v2/manifest.json artifacts/hold-validation/target-scan
```

The runner does not submit a remote job or upload anything. It uses only the manifest's video paths, IDs and hashes; it ignores pose labels and prior analysis. It refuses new/replaced media. Every approved clip is under five seconds; production also checks duration before decoding.

Artifacts include `native-target-scan.json`, the exact compiled source and harness bytes, compiler diagnostics, and one `*.target-scan.json` envelope per successful case. Metadata records the source, harness, manifest and video hashes. Compile and per-case failures are recorded; each native process has a 20-second outer timeout. Successful execution does not verify iPhone camera capture, preview alignment, or model equivalence between macOS and iOS.

Native execution is now recorded in [the preserved smoke report](../../../../docs/qa/solo-games-2026-11-11/native-target-scan/native-target-scan.json): production detector SHA256 `8986c443bfd5fa42730ab4a9a5055084b444ce9e7fc58097759e7bb577d7bb92` compiled successfully and all nine approved inputs returned schema-valid output on macOS 26.4.1. EAS validation job `84eac05f-28c2-48d9-843c-d0c3c475f2c4` finished. `accuracyMeasured` remains `false`; this evidence does not establish target accuracy or actual iPhone camera alignment.
