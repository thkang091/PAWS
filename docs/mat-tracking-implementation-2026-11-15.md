# Handheld mat tracking implementation

The current task changes recognition only. Existing target controls, text, layout, navigation, round timing, scoring and recorded-frame review remain in place.

## Camera and target ownership

- Mat and dog tracking share the existing `AVCaptureVideoDataOutput`; there is no additional camera session. Mat analysis runs before dog-specific early returns and remains enabled during countdown and movie recording.
- The native tracker retains at most eight copied frames for 750 ms, with a longest dimension of 640 pixels. Sampling is capped at 10 Hz; this is not a measured iPhone throughput guarantee.
- Capture PTS is converted from the session synchronization clock to the host clock. Seed age and event delivery use that same clock. Stale samples and retired stream/seed callbacks are rejected.
- A seed includes an immutable ID, exact buffered frame ID and four upright, unmirrored, normalized image corners. Native processing initializes at that frame and replays the bounded recent tail. It never treats old geometry as a later frame's selection.
- Dog reacquisition does not reset the selected mat. A lost mat is not silently replaced with another rectangle.

## Motion estimation and loss

The first estimate uses Apple's rectangle tracker. When its individual-corner check fails, a cropped previous-to-current projective registration can recover the same selected region. Registration confidence alone is not accepted as evidence: the projected polygon must remain plausible and its perimeter must retain at least three supported edges, sixteen eligible anchors and 60% matching samples with spatial spread. Interior pixels are excluded from this validation so a moving dog cannot by itself validate a moving mat. A fixed reference is also checked every 750 ms to limit accumulated drift.

The fallback keeps the selected mat's identity; it is not a new rectangle search. If evidence is insufficient or frames are too old, the existing outline disappears rather than staying attached to screen coordinates. Native analysis is serialized and delivery is checked against the current camera and seed generation.

## Existing manual interaction

The first manual tap nominates its guide against the latest observed frame. While a corner is dragged, the existing native seed continues tracking; a projective transform carries the pending edit through camera motion. Releasing the drag submits one replacement seed, avoiding continuous tracker reinitialization.

The existing **Lock target** action still confirms the four visible corners and snapshots the game configuration once. If a manual draft lost its initial track during adjustment, this explicit confirmation can nominate a fresh frame. Automatic timeouts or individual stale edits cannot silently rebind an old polygon.

The saved target configuration is separate from the moving outline. Live observations cannot award time, fail a round, change a trick or alter a score. The existing recorded-frame confirmation and recorded-video verifier remain authoritative.

## Auto initialization and compatibility

The live scan contract binds the tap to a buffered frame and advances the selected suggestion through the same tracker before returning its actual frame ID. The JavaScript side rejects stale, mismatched or retired-camera replies. Auto initialization cannot overwrite a current manual selection while a request is in flight.

The production path preserves the legacy rectangle detector's settings and selection rule. A valid live selection is used first; if the live path misses or fails, the existing one-second setup-video scan remains available automatically through the same controls. The two image pipelines produced different detections in replay, so the live path does not replace the existing detector. Its benefit is exact-frame initialization and subsequent tracking when it succeeds, not a claimed recall increase. Only the chosen candidate may be transported. A failed transport does not permit selection of another rectangle.

The fallback owns its temporary recording until native reading completes. Cancellation, camera replacement, lost readiness, changed image/viewport dimensions, account/dog changes and leaving setup prevent a late live result from starting a new fallback recording. Cancellation stops the camera instance that owns that job, never a replacement instance. Legacy results remain labelled as recorded-video geometry and can enter live tracking only after the existing explicit corner confirmation.

Three experimental geometric detectors were evaluated first: temporal/boundary ranking, focused crops, and closed outer contours. They either reduced coverage, selected interior patterns, or missed their freshness deadline. They are not enabled in the app. Frozen source bundles, raw results and negative cases remain in the validation record. These trials demonstrate why temporal stability and strong rectangle edges alone do not establish mat identity. A semantic initialization model would need its own independent evaluation.

Native capability constants gate these paths. Older installed builds and web clients retain their existing supported behavior; they cannot acquire the native tracker through a JavaScript reload. The live Auto capability exposes the reviewed live-first path with the existing video fallback, not a replacement detector with demonstrated higher recall. The current recorded-frame confirmation and score verification formats are unchanged.

## Validation records

- TypeScript and relevant target/framing/capture regression tests cover coordinate ownership, delayed or reordered events, lifecycle reset, manual editing, explicit reselection and recording transitions.
- Real Apple Vision replay and native iOS typechecking are recorded in [the evidence report](qa/mat-tracking-2026-11-15/REPORT.md). Each remote run uses an audited minimal bundle with source/input hashes.
- The first rectangle-only replay exposed an internal Apple per-corner tracking failure. It is a diagnostic baseline, not acceptance evidence for general handheld tracking.
- Stored-video macOS replay does not establish physical iPhone preview latency, thermal behavior or live recording performance. Retired side-view clips are excluded.

The four-second flat-towel probe retained tracking for all 39 post-seed samples. At three visible reference frames labelled before inference, mean corner error was approximately 1.2 pixels versus 18.5 pixels for the old fixed-screen region, below the labels' stated 8-pixel uncertainty. This is short-clip regression evidence, not a general accuracy rate. The indoor occlusion stress case still loses tracking; its missing observations are not assigned a zero error.

## Checks and installation status

- TypeScript passes. The five target/framing/capture suites passed 141 tests; the new scan/fallback suite passed another 22, including cancellation during either asynchronous path and late callbacks never starting a replacement recording.
- Production core `ac39182e0c57c96ab552b05fdb7c5cf0425f974447ad4b1665450d9028b34c0a` was compiled and replayed on real source-video frames in custom macOS workflows. The production tracker and camera delegate also passed iOS16.4 typechecking. These are not a full Expo application build.
- Auto replay found fewer targets on the live image path than on the legacy decoded-video path (1/10 versus 3/10), despite identical detector settings. Therefore the legacy path remains the fallback. The difference is observed; color interpretation/rounding is only a hypothesis for its cause. Live buffers are bounded to 640 pixels, whereas the legacy generator permits 1920; no arbitrary-resolution parity is claimed.
- The delayed-frame tests cover safe refusal and one successful advance to an actual later source frame. Source timestamps, occlusion and unscored geometry are retained in the report; requested delays are not substituted for actual video timestamps. These tests do not exercise physical iPhone callback timing.
- No new installable iPhone build was created. The account's monthly free EAS iOS build quota is exhausted. Separate free custom macOS validation jobs ran without app signing, deployment or a paid-plan upgrade. The currently installed development build needs replacement before these native features can run.

The implementation preserves the existing controls, copy, styles, routes, game timing and scoring. Physical iPhone recording/latency/thermal checks and continuous 20-second handheld mat reliability remain outstanding.
