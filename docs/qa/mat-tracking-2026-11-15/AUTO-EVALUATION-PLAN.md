# Planned live Auto evaluation

This plan is written before any new live Auto output is inspected. It does not report an executed Auto test or authorize a cloud job. Manual tracking probe3 remains separate.

Execution status: the initial `auto-probe-v1` iOS build-route attempt was rejected by its monthly build quota. The same audited source/video bytes subsequently completed in manually triggered custom workflow `01a1e0fc-f274-7c96-a8e1-349053bcde13`. Actual macOS compilation, iOS16.4 typecheck, manual regression, and ten Auto queries passed execution. The measured Auto result did not establish improved coverage or accuracy; see `auto-workflow-v1-metrics.json` and the report. This plan remains the original pre-output protocol.

Use the exact video bytes and visible corner references in `scripts/hold-validation/mat-tracking/manifest-expanded-v3.json`. Never substitute retired side-view clips or interpolate unknown corners. The two old platform cases are debugging/regression data; the towel source is only a short additional source, not a population benchmark.

For each eligible visible timestamp:

1. Create a fresh production tracker without a manual seed. Decode actual source frames at 10Hz from at most 700ms before the reference timestamp through the reference frame. Require at least three distinct processed frames. Skip the initial frame rather than invent earlier video.
2. Use the four-corner arithmetic centroid as a reproducible tap inside the visible mat. This is an annotation-assisted tap test, not evidence about users' actual taps or automatic mat semantics.
3. Invoke the pure native `scan(requestId:frameId:tap:hostTimeMs:)` on the exact last processed frame. Record the request frame, native returned frame/time, dimensions, all candidates, selected index, errors, and elapsed processing time.
4. Score geometry only if the returned frame matches a frozen visible reference within the existing 60ms time tolerance. If native returns another frame without an independent reference, record it as unscored rather than attaching invented corners.
5. Report selected-candidate polygon IoU and corner error, candidate counts, no-selection/error counts, and timestamp coverage separately. Null selections do not receive zero geometric error. For Auto corner error, choose the best of the four clockwise cyclic starting-point rotations; never reverse winding or arbitrarily permute points. Polygon IoU is starting-point invariant. Existing manual tracking metrics retain the seed's fixed corner correspondence. Do not collapse this small exploratory sample into a headline accuracy percentage.

The planned pure API reads existing recent copied buffers and does not seed or mutate tracking. It must fail honestly on a missing/stale requested frame and return no selected index for absent or ambiguous candidates. The harness will not bypass those rules or warm the tracker with future frames.

The comparison baseline is a single-frame rectangle heuristic with the exact settings from the previous production `modules/paws-pose/ios/TargetRectangleDetector.swift`: revision1, maximum12 observations, confidence0.55, aspect ratio0.15–1, minimum size0.06, and quadrature tolerance35. Apply its actual finite/in-frame, area0.0025, side-length0.02 filters and select the smallest detected polygon containing the same tap. Use the same decoded reference pixels. This intentionally isolates the old heuristic; it does not replay the former one-second recording UX or claim to measure that flow end to end. Preserve the baseline source/settings hash and label it as a heuristic baseline.

Compile and execute the production core on macOS, retain the iOS16.4 tracker/camera-pair typecheck, and audit every source/input hash. Local synthetic geometry checks only validate metric implementation; they are never counted as real-video evidence. Live iPhone callbacks, tap latency, recording lifecycle, and device performance still require device validation.
