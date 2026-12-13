# Manual target tracking validation

The active probe uses newly reviewed real frontal/front-oblique handheld video. Retired side-view material is excluded. The original posture corpus has no mat, and its edited Sit montage is not a new independent source.

`manifest.json` is frozen before tracker inference. Both clips come from one public creator video, Sarah Certified's [Teach Your Dog to Station on a Mat](https://www.youtube.com/watch?v=RXq7Mt3pJlM). They show low training platforms, not flat fabric mats. Camera handling and angles are visual estimates; the phone model is unknown. No public redistribution license has been established; media remain private evaluation inputs.

- `front-outdoor-retreat`: two continuous seconds, four manually reviewed corner timestamps. A corner later approaches the left image boundary; whether it has physically exited at the loss timestamp is uncertain.
- `front-indoor-occlusion`: a20-second continuous trim, seeded at4seconds, containing close downward views, hand/dog occlusion and partial target exit. It is a stress case, not0–60degree acceptance evidence.

The annotations are single-agent visual estimates at original360×640 resolution with5px stated uncertainty. They are not human-adjudicated labels. Hidden corners are not extrapolated. A repeated run after outputs are inspected is regression/debugging, not a fresh heldout test.

## Execution

Validate files and hashes on Windows, without invoking Apple Vision:

```sh
node scripts/hold-validation/mat-tracking/run.mjs scripts/hold-validation/mat-tracking/manifest.json artifacts/hold-validation/mat-tracking --validate-only
```

`main.swift` compiles beside an unchanged byte copy of the actual production `PawsTargetTracker.swift`. It decodes upright source frames, processes the actual seed frame before assigning its manual corners, and replays subsequent frames at10Hz using actual decoded timestamps. It records native phase, corners, confidence and processing time. Later diagnostic probes also preserve the engine's loss reason. No absent prediction is replaced with a fabricated box.

`stage.cjs <fresh-label> [manifest-path]` writes an audited minimal EAS project but never uploads/submits it. The optional manifest must live in this validation directory; its bytes are staged at the canonical `manifest.json` path and its original path/hash are audited. The bundle contains only admitted video trims, frozen annotations, source/harness/runner, and minimal public Expo project configuration. No environment files, credentials or user app data are included. Later stages typecheck the production tracker and shared camera output together for arm64 iOS16.4 before macOS replay. Preserve each stage and its audit; never overwrite a completed probe.

`manifest-expanded-v3.json` preserves both existing cases and adds a separately frozen four-second flat-towel clip from [Poppy the Boston Terrier](https://www.youtube.com/watch?v=oiAZx27Tveg), original seconds 3–7. Natural camera motion is small; rounded/folded visible corners have 8px uncertainty. It provides a new-source check, not 20-second acceptance evidence. Its labels were frozen before any tracker output on that source.

## Evaluation and rendering

```sh
python scripts/hold-validation/mat-tracking/evaluate.py <native-artifact-directory> <fresh-metrics.json> --stage-audit <stage-audit.json>
python scripts/hold-validation/mat-tracking/render.py <native-artifact-directory> <fresh-render-directory>
```

The evaluator verifies actual source/manifest/input hashes, excludes the seed, and matches sparse manual references to native frames within60ms. It reports corner error and polygon IoU only where both a visible reference and a native tracking result exist. Lost or missing frames have null error; coverage is separate. The unchanged screen-fixed seed is measured on both all visible references and the same subset where native tracking exists. Partial/unknown reference timestamps never become zero-error successes.

The annotated video shows actual native corners in green, the old screen-fixed seed in red, and manual reference corners in gold only at explicitly annotated timestamps. Source pixels are decoded directly; labels are not interpolated. macOS processing time is not iPhone latency.

## Live Auto comparison

`stage.cjs <fresh-label> scripts/hold-validation/mat-tracking/manifest-expanded-v3.json --auto` adds the production live scan comparison after the unchanged manual replay and iOS16.4 typecheck. `run-auto.mjs` compiles `auto-main.swift` beside the exact production source. Ten frozen visible timestamps have enough preceding real frames; each query gets a fresh unseeded tracker and an annotation-centroid tap. The old single-frame rectangle heuristic runs on the same decoded pixels. `lastScanDiagnostic` is recorded for native decision inspection.

```sh
python scripts/hold-validation/mat-tracking/evaluate-auto.py <native-artifact-directory>/auto <fresh-auto-metrics.json> --stage-audit <stage-audit.json>
python scripts/hold-validation/mat-tracking/render-auto.py <fresh-auto-metrics.json> <fresh-render-directory>
```

Auto corner errors permit only clockwise cyclic starting-corner alignment, because automatic rectangle corner naming may differ from manual nomination. Manual tracking errors continue to use fixed seed correspondence. No selected boundary means null error, with selection coverage counted separately. A high-overlap unselected candidate is diagnostic evidence, not a successful automatic selection. The comparison isolates geometry/ranking on stored frames; it does not measure the former recording flow, actual user taps, or live iPhone behavior.

`--negative-taps scripts/hold-validation/mat-tracking/negative-taps-v1.json` adds four separately frozen non-mat taps when preparing a stage. The custom workflow runs these under `auto-negative`, leaving all positive queries untouched. Each tap was visually checked on the actual source frame before contour Auto output; two sources and three existing timestamps are represented. The runner passes only the tap/frame data to production code. Evaluate with `evaluate-negative.py <native-directory>/auto-negative <fresh-metrics.json> --stage-audit <audit.json>` and visualize with `render-negative.py <metrics.json> <fresh-output-directory>`. Native errors and frame mismatches do not count as correct no-selections.

## Remaining acceptance work

This initial probe does not establish general mat tracking accuracy. Add independently reviewed continuous20-second frontal handheld videos with flat fabric mats, varied texture/contrast, translation/roll/tilt in0–60degrees, partial occlusion and exit/re-entry. Group repeated clips by original source/dog/session. Freeze any quantitative acceptance tolerances before inspecting a new heldout set. Test actual iPhone camera callbacks, seed-frame timing, preview/recording alignment and recording lifecycle separately.
