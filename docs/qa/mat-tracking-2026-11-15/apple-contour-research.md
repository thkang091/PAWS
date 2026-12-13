# Apple contour proposal notes — 2026-11-15

These notes preserve a failed experimental native Auto candidate generator, frozen as core `1661febc0cd11b4dd141c4ec3b24db8cd9762a3eacebcad4f5cd88135dad491b`. Actual Auto 3 replay selected 0/10 positive cases; all three outdoor positives exceeded the processing budget. Of four separately frozen negative taps, three returned no selection and one timed out. This is not a successful negative-suite pass or a mat recognition improvement.

The contour/focused/ranking experiment has been removed from the production candidate. Its exact source remains in `.expo/mat-validation-auto-workflow-v3-cloud` and replay artifacts. The lean replacement preserves the legacy single-frame rectangle heuristic while binding it to the exact live tap frame and transporting only the chosen identity through the separately validated manual tracker. It still requires actual parity/transport validation and must not claim improved semantic detection.

## Primary references

- [VNDetectContoursRequest](https://developer.apple.com/documentation/vision/vndetectcontoursrequest): contour detection, dark/light polarity, maximum image dimension, and the exact `VNDetectContourRequestRevision1` constant. Available from iOS 14/macOS 11.
- [VNContour](https://developer.apple.com/documentation/vision/vncontour): normalized points, contour hierarchy and polygon approximation.
- [normalizedPoints](https://developer.apple.com/documentation/vision/vncontour/normalizedpoints-8n2s5): array of normalized contour coordinates.
- [polygonApproximation(epsilon:)](https://developer.apple.com/documentation/vision/vncontour/polygonapproximation(epsilon:)): Ramer–Douglas–Peucker approximation. Apple defines epsilon as the perpendicular-distance threshold for preserving/removing contour points. The method throws; it does not promise a rectangle or four corners.
- [regionOfInterest](https://developer.apple.com/documentation/vision/vnimagebasedrequest/regionofinterest): Vision's normalized image coordinates use a lower-left origin.

## Implementation decisions and limits

The experimental core feeds upright, unmirrored copied buffers, then converts Vision coordinates to top-left coordinates. Contours are evaluated at both polarities with a maximum dimension of 512. Work is bounded by visited contour count, retained enclosing outlines and an elapsed deadline calculated from the requested frame's remaining 750 ms freshness window. Offline replay uses the same elapsed budget without confusing simulated capture times with system uptime.

Only an approximation that naturally has four points can propose a quadrilateral. Epsilon values are 0.005, 0.01 and 0.02 in the contour representation. Independent pixel-space residual and raw-outline/quad area checks guard against relying on epsilon alone. A contour approximation error discards that approximation; no minimum bounding rectangle is substituted.

Image-edge contours are excluded. Enclosing parent relationships are retained; an internal child is refused when a substantially larger, non-frame-border parent encloses it. This can conservatively refuse a real mat if its border merges with the dog or room. Choosing the largest contour alone is insufficient: selectable candidates must also pass measured material-transition bands, temporal support and ambiguity gates. Printed quadrilaterals can remain difficult; these geometric checks are not a semantic mat model.

Boundary bands are scaled by the local normal-ray clearance. Every nominal inside sample must actually lie in the candidate polygon, and every outside sample must lie outside it. This fixes narrow candidate bands sampling across the opposite side. Ambiguity is measured before candidate transport and preserved if a competing candidate fails transport; failure to advance the best original candidate cannot promote a weaker one to selected.

The exact old baseline remains unchanged in the independent runner. Prior failed iterations and frozen positive references remain evidence; separate fixed negative floor/ground taps are evaluated as well. No claim of improvement is justified until native outputs are measured.

## Lean live scan candidate

Core `ac39182e0c57c96ab552b05fdb7c5cf0425f974447ad4b1665450d9028b34c0a` removes the experimental proposals, contour ranking and extra detector passes. It preserves the old Revision 1 rectangle settings, post-filters, ascending-area order and smallest tap-containing choice. A zero-lag query returns those candidates on that exact frame. A delayed query returns only the originally selected candidate after successful shared-tracker transport; tracking loss returns no selection and cannot promote another rectangle.

This is logical heuristic parity, not an assertion that every camera image produces identical observations. Live buffers are bounded to a 640-pixel maximum dimension; the legacy video extractor allowed 1920. Live pixels also travel through an owned BGRA buffer before an immutable CGImage. The unchanged original CGImage baseline on the <=640-pixel replay corpus measures actual differences. General high-resolution equivalence and iPhone end-to-end latency require separate testing.

The live API remains version 2 with explicit request/frame/capture identity; its capability marker remains disabled until replay review. Improved semantic identification of a mat requires an independently evaluated segmentation or vision-model initializer. A stable rectangle detector alone cannot establish that a selected rectangle is the mat rather than a printed patch or tile.

## Input-path finding after Auto 4

Actual zero-lag replay selected 1/10 positives versus the unchanged original-image baseline's 3/10; all four negative taps returned no selection. The small replay sources are already <=640 pixels, so downscaling does not explain this corpus's observation difference. The production filters/settings are the same, but inputs are not bit-identical by construction: original CGImage -> replay CI render to BGRA -> core CI render to DeviceRGB BGRA -> immutable CGImage. The allocated buffers do not explicitly carry a CGColorSpace attachment.

Apple's [CIImageOption.colorSpace documentation](https://developer.apple.com/documentation/coreimage/ciimageoption/colorspace) describes the default GenericRGB assumption and explicit color-space override. The [CIContext outputColorSpace documentation](https://developer.apple.com/documentation/coreimage/cicontextoption/outputcolorspace) distinguishes default CGImage rendering from render methods whose destination determines the color space. This makes color interpretation/rounding a plausible input-path explanation, not a proven diagnosis. A targeted pixel audit is required before changing the separately validated manual processing path.

All tested 200 ms delayed scans safely returned no selection; the formerly selected indoor candidate failed perimeter agreement at 0.596 against the unchanged 0.60 threshold. No substitute rectangle was promoted. Successful transport is not established by a correct returned frame ID or the diagnostic `transported` flag: that flag indicates the delayed branch was entered, even when no selected identity survives. The failure evidence must remain visible in the report.

## Final capability disposition

After the unchanged lean core's Auto 5 replay, `pawsTargetScanVersion` is enabled for the application's live-first path with the existing setup-video fallback. One requested-100-ms delayed indoor query successfully advanced the originally selected identity from 4000 ms to the actually decoded 4066.6667 ms frame; other delayed cases safely refused. This establishes a successful stored-video transport case, not guaranteed 100 ms retention, iPhone latency or independently scored geometry at the returned timestamp. The unsuccessful 200 ms case and zero-lag coverage difference remain applicable.

The production core stays `ac39182e0c57c96ab552b05fdb7c5cf0425f974447ad4b1665450d9028b34c0a`; the tracking perimeter threshold remains 0.60. The final expo-camera patch is `03aba9106939ae87c71606969d488ddacb34bacb533951c3d2c39c24a48edd24` (91,138 bytes). Clean `git apply --check` and patch-package 8.0.1 application both succeeded, with all 12 patched files matching working sources. A new installable iPhone build and device verification are separate remaining release steps.
