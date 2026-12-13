# Handheld mat tracking: implementation and native validation

## Current status

- **Manual mat tracking is implemented and exercised with actual Apple Vision.** The four-second frontal/downward handheld towel clip tracked 39/39 post-seed frames, with 1.21 px measured corner error versus 18.53 px for a screen-fixed boundary. Failed occlusion cases remain failures; this is not general 20-second reliability evidence.
- **Live Auto now uses the actual tap frame and validated later-frame transport, with the existing recording-based Auto as fallback.** This final integration and its capability flag are enabled in source, with stale-response checks; see [implementation notes](../../mat-tracking-implementation-2026-11-15.md). Standalone live detection selected 1/10 positive queries versus the old path's 3/10, so no improved mat-recognition claim is made. All eight delayed responses used the actual latest frame. One returned a selected boundary at actual video time 4066.667 ms after a 4000 ms tap; its requested 4100 ms reference was time-mismatched and hand-occluded, so geometry remains unscored. The other seven returned no selection. Offline replay does not prove the app's fallback interaction on an iPhone.
- **Expanded rectangle/contour experiments failed and are excluded from the lean production candidate.** More selections were not treated as better accuracy. Native results and rejection reasons remain in the history below.
- **Physical iPhone capture, a newly built app, and continuous 20-second handheld reliability remain untested.** All native evidence is macOS replay plus iOS 16.4 source typechecking. Live buffers are limited to 640 pixels on the long edge; the legacy recording decoder permits 1920. Even these clips of at most 640 pixels produced different detections on the live-buffer and original decoded-CGImage paths; color interpretation or rounding remains a hypothesis for the cause.

Production Swift source was compiled and executed on macOS in EAS job `78abe11a-e490-4282-b87c-daffe32dc2c3`. This is actual Apple Vision replay, not a simulated detector or iPhone camera test. Core SHA256: `d89b73375053bc15748b671bfdda934ada32049cdb5dfdf32dbcc9fd25851a94`.

The audited bundle contained11files /2,462,392bytes. It used the existing private `paws` Expo project; no app deployment or external AI API was performed. See [bundle audit](manual-probe-v1-stage-audit.json) and [measured results](manual-probe-v1-metrics.json).

The newly acquired [source video](https://www.youtube.com/watch?v=RXq7Mt3pJlM), by Sarah Certified, shows natural camera retreat, approach and roll around a dog on low training platforms. Both trims share this one source and visually apparent dog. Device model and exact angles are unconfirmed. The targets are platforms/mesh mats rather than flat fabric blankets. Source footage is retained privately; no redistribution license was established.

| Probe | Visible references after seed | Native coverage at references | Native mean corner error | Old static baseline error | Other observations |
|---|---:|---:|---:|---:|---|
| Outdoor retreat,2s |3 |3/3 |5.05px |38.72px |Mean polygon IoU0.894;16/19native frames tracked. Lost at1.7s. |
| Indoor occlusion, seed at4s |3 |0/3 |Not measurable |56.18px |All159post-seed frames lost; first loss4.067s. |

The manual reference uncertainty is5pixels at360×640. These sparse single-agent labels do not support a population accuracy percentage. Seed frames are excluded. Lost frames are not assigned zero error.

At outdoor1.5s, the real overlay visibly follows the target while the static red polygon drifts. At1.7s, the front-left physical corner is at the extreme left boundary, roughly0–5pixels from the edge. Partial visibility is uncertain; this does not prove that tracking loss was legitimate. Indoor immediate loss remains unsuccessful.

The diagnostics-only second probe ran in EAS job `7002dca3-598e-412b-950a-6dd7499c6ed9`, with unchanged video, seeds, references, and tracking thresholds. Both macOS compilation/replay and the production tracker + camera bridge's iOS16.4 typecheck passed. Actual geometry and coverage were unchanged; see [second measurements](manual-probe-v2-metrics.json). Core SHA256: `51061d302ae6df8a0304422907b4f6c5e2a1e87000f7d08f852773544f077525`.

The second probe identifies both losses as errors thrown inside Vision's rectangle tracker, not our polygon geometry guard. Outdoor1.7s failed the bottom-left subtracker's internal confidence check (`0.601855 < 0.650000`). Indoor4.067s failed the bottom-right subtracker's internal confidence check (`0.347686 < 0.650000`). This explains the immediate interruption, but does not establish that the physical mat left the frame. Native diagnostic evidence is retained in [probe2 diagnostics](manual-probe-v2-diagnostics.json).

- [Outdoor annotated video](manual-probe-v1/front-outdoor-retreat-annotated.mp4)
- [Indoor annotated video](manual-probe-v1/front-indoor-occlusion-annotated.mp4)
- [Actual tracked frame at1.5s](manual-probe-v1/outdoor-tracking-1.5.png)
- [Original loss frame at1.7s](manual-probe-v1/outdoor-loss-1.7.png)

Green is actual native output, red is the unchanged screen-fixed seed, and gold is the sparse manual reference. Missing/lost predictions are not drawn as tracked targets.

The previous approved frontal posture corpus contains no mat. The repeated20-second Sit montage adds no independent tracking evidence. New candidate `And5uwo16ZA` was rejected as a third-person/two-dog setup; its downloaded video was removed after screening. Candidate `PwmmtwJopeE` could not be downloaded due to HTTP403 and is not counted as visually reviewed evidence.

General20-second handheld mat tracking and actual iPhone behavior remain unproven. The indoor stress clip includes possible beyond60degree views and partly hidden corners; it is explicitly separate from frontal0–60degree acceptance evidence. Retired side-view clips were not reused.

## Probe3: new flat-towel source and guarded fallback

EAS job `40728728-eea5-4bce-8f76-c00bd5741a7a` compiled and replayed production core SHA256 `372ddb7145491739fe0b06a7409ebf49a019aa89966612fe1fa31b75fbb71a28`; the iOS16.4 production tracker/camera-pair typecheck also passed. This version adds guarded plane registration when Vision's rectangle tracker fails. No app deployment was performed.

A second source, [Poppy the Boston Terrier – On Your Mat](https://www.youtube.com/watch?v=oiAZx27Tveg), contributes an uninterrupted four-second frontal/downward handheld view of a dog on a flat towel, original seconds 3–7. All four sampled cloth-corner labels were frozen before any tracker output on this source. Rounded/folded cloth boundaries have 8px stated uncertainty at 640×360. Natural camera movement is small, not added digitally. See [source screening](SOURCE-SCREENING.md), [expanded frozen manifest](../../../scripts/hold-validation/mat-tracking/manifest-expanded-v3.json), [stage audit](manual-probe-v3-stage-audit.json), and [native measurements](manual-probe-v3-metrics.json).

| Probe3 case | Post-seed tracked frames | Visible references tracked | Mean corner error | Static baseline | Mean polygon IoU |
|---|---:|---:|---:|---:|---:|
| New flat towel, 4s | 39/39 | 3/3 | 1.21px | 18.53px | 0.980 |
| Outdoor platform regression | 16/19 | 3/3 | 5.05px | 38.72px | 0.894 |
| Indoor occlusion stress | 2/159 | 0/3 | Unmeasurable | 56.18px | Unmeasurable |

The flat-towel error falls within the approximate annotation uncertainty and should not be read as pixel-level ground-truth precision. This is a first new-source check on one short patterned towel clip, not evidence of continuous 20-second reliability, uniform texture robustness, or iPhone runtime performance. Existing platform clips are now debugging/regression cases.

The outdoor fallback was withheld at 1.7s because only two perimeter edges were supported; the indoor fallback tracked two initial frames and stopped at 4.3s with only one supported edge. The failed cases remain failed in coverage; no rectangle is fabricated after loss. These are conservative evidence checks, not proof that each physical target had left the image. [Actual diagnostics](manual-probe-v3-diagnostics.json) preserve those reasons.

- [Flat-towel annotated replay](manual-probe-v3/front-flat-towel-annotated.mp4)
- [Flat-towel reference frame at 1.0s](manual-probe-v3/flat-towel-reference-1.0.png)
- [Outdoor regression replay](manual-probe-v3/front-outdoor-retreat-annotated.mp4)
- [Indoor unsuccessful stress replay](manual-probe-v3/front-indoor-occlusion-annotated.mp4)

## Auto comparison executed as a custom macOS workflow

The Auto comparison bundle was prepared and audited: 16 files / 2,980,264 bytes, three unchanged real-video trims, ten annotation-centroid queries, production core SHA256 `7859f9fc1d835052ef0229266481be78e6f95bae26f508b230d5b85b529f6594`, and camera bridge SHA256 `5d1a7dc7e8ed022cc9f6b1182bb1d4925dadb925199ffa34141db9db47ca2059`. See [Auto bundle audit](auto-probe-v1-stage-audit.json) and [evaluation plan](AUTO-EVALUATION-PLAN.md).

The initial iOS build-route upload did not create a job because the account's monthly free iOS build quota was exhausted. That attempt did not execute native code; its separate historical [rejection record](auto-probe-v1-execution-status.json) remains preserved.

A separate manually invoked custom macOS workflow then completed successfully: workflow `01a1e0fc-f274-7c96-a8e1-349053bcde13`, CUSTOM job `01a1e0fc-f36c-7b5f-9fe2-26f2a18c3bdb`. It reused the exact 16 audited files and added only the workflow definition. This uses Expo's documented [custom macOS job and generic artifact support](https://docs.expo.dev/eas/workflows/syntax/), without app build, signing, deployment, or automatic triggers. See [workflow bundle audit](auto-workflow-v1-stage-audit.json) and [completed execution status](auto-workflow-v1-execution-status.json).

Actual macOS compilation, the iOS16.4 production tracker/camera-pair typecheck, manual replay, and all ten Auto queries completed. The Auto source received its own compile check. Manual phases, corner coordinates, confidence values, frame IDs, and actual video timestamps are exactly equal to probe3 on every frame of all three cases; [regression comparison](auto-workflow-v1-manual-regression-comparison.json) records this.

| Auto case | New live selection | Old heuristic selection | Observed selected-boundary overlap |
|---|---:|---:|---|
| Outdoor platform | 0/3 | 0/3 | No selected boundary |
| Indoor platform | 1/4 | 3/4 | At the same 4s frame, new IoU 0.892 versus old 0.850. New method made no selection at 12s and 19s, where the old method selected overlapping boundaries. |
| Flat towel | 0/3 | 0/3 | No selected boundary |

This first live Auto candidate does **not** establish an accuracy or detection-coverage improvement. Its principal failure is absence of a tap-containing rectangle candidate, before ranking thresholds are applied. Selection coverage fell from three to one of ten queries; one better overlapping selected boundary cannot justify a general improvement claim. The trial uses annotation-centroid taps, not actual user taps, and sparse references from two source videos. [Measured Auto results](auto-workflow-v1-metrics.json) retain null errors for missed selections and separate coverage from geometry.

- [Actual 4s Auto comparison](auto-workflow-v1/front-indoor-occlusion-4000.png)
- [Actual 12s missed-selection comparison](auto-workflow-v1/front-indoor-occlusion-12000.png)
- [Flat-towel Auto miss](auto-workflow-v1/front-flat-towel-1000.png)

The first three manual jobs remain valid for their frozen source hashes. The custom workflow adds actual evidence for its own newer source; it does not provide an app build or live iPhone validation.

## Auto2: more proposals produced false small boundaries

Custom workflow `01a1e107-dba7-7659-9218-9d0c7ed621a2` compiled and executed core SHA256 `bbeb180623897ff6bc742691843228e11fed9664728c6e00e549254effd5c154`. This added two tap-centered crop proposal passes while retaining the acceptance gates. The uploaded source, inputs, harness and workflow differed from Auto1 only in `native/PawsTargetTracker.swift`; all ten query timestamps and reference labels were unchanged. macOS compilation and the iOS16.4 pair typecheck passed.

| Auto2 case | Selections | Mean selected IoU | Mean corner error | Actual interpretation |
|---|---:|---:|---:|---|
| Outdoor platform | 2/3 | 0.165 | 71.05px | Small internal boundaries, not the complete mat |
| Indoor platform | 3/4 | 0.669 | 25.19px | Worse average geometry than old heuristic at the same selected timestamps (IoU 0.737, 19.23px) |
| Flat towel | 1/3 | 0.118 | 77.41px | Selected a small patterned/occluded interior patch rather than the towel outline |

Higher selection count is not successful mat detection. The towel false selection still had heuristic score0.926, four supported edges and temporal support from both earlier frames. This demonstrates that stable contrast/rectangular texture is insufficient to identify a mat boundary. Auto2 therefore failed the exploratory quality check and must not be presented as a validated improvement.

Unselected cases were retained: outdoor1.5s had ambiguous low-scoring candidates; indoor18s had two similarly scored boundaries; towel2s had no tap-containing candidate; towel3s had no temporal support and score0.559. [Measured results](auto-workflow-v2-metrics.json), [false towel selection](auto-workflow-v2/front-flat-towel-1000.png), and [full execution status](auto-workflow-v2-execution-status.json) preserve the evidence. Manual geometry remained exactly equal to probe3, and the old baseline's outputs remained exactly equal to Auto1; see [regression comparison](auto-workflow-v2-regression-comparison.json).

These reused cases are now algorithm-development/debugging data. Any later proposed improvement still needs a new source with labels frozen before its outputs are inspected. No retired side-view clip or fabricated camera motion has been introduced.

## Auto3: contour confirmation failed to find usable mat boundaries

Custom workflow `01a1e112-e994-7c7c-92c4-ec8ae929918e` compiled and executed production core SHA256 `1661febc0cd11b4dd141c4ec3b24db8cd9762a3eacebcad4f5cd88135dad491b`, including the iOS16.4 pair typecheck. It retained the same ten positive queries and added four separately frozen non-mat taps. The new contour confirmation returned no selected mat on any positive query.

| Auto3 case | Selected positive boundaries | Native errors | Median macOS processing |
|---|---:|---:|---:|
| Outdoor platform | 0/3 | 3 processing-deadline errors | 1518ms |
| Indoor platform | 0/4 | 0 | 185ms |
| Flat towel | 0/3 | 0 | 167ms |

For completed scans, native diagnostics reported zero usable outer quadrilaterals throughout the recent frame histories. Tap-containing contours were mostly frame-border contours that were rejected; rectangle proposals consequently lacked outer-boundary confirmation and temporal support. Selected-boundary errors are null because there were no selected boundaries. This is not a successful conservative detector: it also missed every positive case. Processing times are measured on the macOS worker, not an iPhone.

The four new non-mat taps produced zero false selections, **three valid no-selections and one native deadline error**. The error is not counted as a correct rejection. The old heuristic returned valid no-selection on all four. These few taps do not establish general false-positive performance. One frozen descriptive reason incorrectly calls the fourth tap bare floor; the actual point is wall/baseboard beside the radiator and is still clearly non-mat. The [description erratum](negative-tap-description-erratum.json) preserves this correction without changing frozen coordinates, expected labels, or query hashes.

See [positive metrics](auto-workflow-v3-metrics.json), [negative metrics](auto-workflow-v3-negative-metrics.json), [execution status](auto-workflow-v3-execution-status.json), and [representative negative frame](auto-workflow-v3/negative/front-flat-towel-negative-2.png). Manual tracking and the old positive baseline remained exactly unchanged in [regression comparison](auto-workflow-v3-regression-comparison.json). Raw native output is retained under `auto-workflow-v3/native`.

Auto3 did not demonstrate an improvement and does not justify enabling the experimental Auto path. Additional source screening found no new qualifying frontal handheld clip; this remains development-set evidence with no post-tuning independent-source acceptance result.

## Lean Auto4: frame correctness without exact detection parity

Workflow `01a1e11b-d818-7147-9af4-6b47e87a503d` executed core SHA256 `ac39182e0c57c96ab552b05fdb7c5cf0425f974447ad4b1665450d9028b34c0a`. Failed focused/contour proposal paths were removed. Detection reused the legacy Revision1 settings, filtering, ascending-area ordering and smallest-tap-containing selection, applied to the requested buffered live frame. A selected identity was then advanced through the shared manual tracker before later-frame output.

Execution and iOS16.4 typechecking passed. Manual phases/corners/confidence/timestamps and the preserved original baseline were exactly unchanged in [regression comparison](auto-workflow-v4-regression-comparison.json). Actual zero-lag comparison nevertheless found selection presence agreement on12/14positive+negative queries, exact selected-object agreement including both-empty cases on11/14, and exact full candidate-list agreement on0/14. The live path selected1/10positive frames versus the old baseline's3/10; indoor12s and19s were missed. Both methods correctly made no selection on all four non-mat taps. See [parity measurement](auto-workflow-v4-parity.json), [positive metrics](auto-workflow-v4-metrics.json), and [negative metrics](auto-workflow-v4-negative-metrics.json).

The live pipeline copies and normalizes buffers at max640, then creates a CGImage. The old path decodes an original video CGImage at up to1920. Identical heuristic settings therefore do not establish pixel or result parity. These source clips are already≤640, so their observed differences cannot be explained solely by spatial downscaling. No detection-recall improvement is claimed.

Four separate200ms delayed queries retained the original tap/frame, buffered two actual subsequent frames, and called the scanner afterward. All responses used the actual latest frame ID and returned no stale selected geometry. None returned a selected boundary: indoor4s found a tap-frame target but rejected transport at4.2s because perimeter agreement0.59615 fell below0.60; the other delayed queries had no tap-frame selection. Thus this demonstrates safe refusal, not successful transport geometry. The hand-hidden4.2s reference was withheld from geometric scoring. [Delayed metrics](auto-workflow-v4-delayed-metrics.json) and [tap-versus-later-frame visualization](auto-workflow-v4/delayed-reviewed/front-indoor-occlusion-delayed-4000.png) retain the result.

The original200ms cases and labels remain frozen. Four additional100ms output frames were separately inspected before any next-run output, appended in `delayed-taps-v2.json`, and locally validated only. Hidden indoor4.1s remains unscored; no interpolated corners were introduced.

## Final Auto5: one actual later-frame transport and preserved failures

Custom workflow `01a1e124-8f1c-76e8-bc83-549b9bdaf5af` completed actual macOS compilation, the production tracker/camera-pair iOS 16.4 typecheck, manual replay, ten positive queries, four non-mat queries, and eight delayed queries. The core remained exactly `ac39182e0c57c96ab552b05fdb7c5cf0425f974447ad4b1665450d9028b34c0a`; the camera bridge remained `5d1a7dc7e8ed022cc9f6b1182bb1d4925dadb925199ffa34141db9db47ca2059`. The only uploaded input change from Auto4 was the frozen delayed-query file: its original four requested 200 ms cases were retained unchanged and four requested 100 ms cases were appended. No threshold was changed. See [bundle audit](auto-workflow-v5-stage-audit.json) and [execution record](auto-workflow-v5-execution-status.json).

The positive and negative outcomes remained unchanged: live selection on 1/10 positives versus 3/10 for the old heuristic, and valid no-selection on all four non-mat taps for both. Zero-lag selection-presence agreement was 12/14; exact selected-object agreement, including both-empty cases, was 11/14. Exact full candidate-list agreement remained 0/14. These results do not establish improved recall or detector parity. [Positive metrics](auto-workflow-v5-metrics.json), [negative metrics](auto-workflow-v5-negative-metrics.json), and [parity comparison](auto-workflow-v5-parity.json) preserve each query.

| Requested delay | Queries | Selected boundary on actual latest frame | Native errors | Stale selected boundaries | Geometrically scored selections |
|---|---:|---:|---:|---:|---:|
| 100 ms | 4 | 1 | 0 | 0 | 0 |
| 200 ms | 4 | 0 | 0 | 0 | 0 |

The successful selected transport was the indoor 4000 ms tap. Although the query requested a later frame at 4100 ms, the video decoder supplied actual timestamp **4066.6667 ms**. Native output correctly used that actual latest frame, frame 8. This is an approximately 66.667 ms source-video advance, not proof of 100 ms physical-camera processing. The independently frozen reference was for 4100 ms and had an obscured corner; it cannot score a 4066.6667 ms prediction. No corner error or IoU was invented, and no reference polygon was drawn on that mismatched frame. The original 200 ms transport failure and all other no-selections remain failures in coverage. See [delayed metrics](auto-workflow-v5-delayed-metrics.json) and [actual tap/later-frame visualization](auto-workflow-v5/delayed/front-indoor-occlusion-delayed100-4000.png).

Manual frame IDs, actual timestamps, phases, corner coordinates and confidence remained exactly equal to manual probe3 across all 220 sampled frames. The old baseline's positive-query outputs remained exactly equal to Auto1. Processing durations are excluded from equality because execution timing varies; [regression comparison](auto-workflow-v5-regression-comparison.json) records the fields checked. Raw native JSON/text is retained under `auto-workflow-v5/native`.

The final source enables live-first initialization with the original recording-based fallback, rather than replacing the existing detector. Failed focused-crop and contour experiments are excluded. This integration is documented in [implementation notes](../../mat-tracking-implementation-2026-11-15.md); offline native replay did not run its complete fallback interaction on a physical iPhone. No new installable app was built, no deployment occurred, and continuous 20-second handheld reliability remains unproven.
