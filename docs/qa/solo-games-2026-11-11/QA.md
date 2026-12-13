> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Solo games implementation and validation — 2026-11-11

The three remaining Solo screens now use real recording, on-device frame extraction, production verification, and per-account/per-dog local records. The prior delayed sample-result review is no longer used by these games. **Implementation and contract checks are complete, but real-dog recognition has not passed independent validation.** No commit, push, merge, app distribution, or deployment was performed.

## Implemented behavior

| Game | Setup and play | Saved metric |
| --- | --- | --- |
| Random Trick Combo | Choose exactly three ordered Sit, Down, or Stand actions in camera setup. Adjacent duplicates are disallowed. Ready → Go → selected sequence. Live progress is advisory; recorded evidence decides the result. 30-second countdown. | Completion time after all three actions are confirmed in order. |
| Spot Sprint | Tap a target, review/adjust its four corners, then lock. A native short-video scan suggests detected rectangle edges; manual adjustment is available. Requires the fixed-preview-orientation native capability. 20-second countdown. | Longest continuously observed interval with all four paws inside the target. Unknown intervals break the interval and are never added. |
| Red Light, Green Light | Lock the finish region, start outside it, prop up the camera. Three seconds green/two seconds red, reaction grace, at least one completed red stop, then a confirmed green finish. 15-second countdown. | Clean finish time. Definite movement on red rejects the round; uncertain boundary timing produces no score. |

All three start actual native recording before Ready, use the native movie clock for the Go cue, stop with **Stop recording**, discard interrupted recordings, and verify only after video review. Speed scores retain the earlier cue boundary rather than subtracting cue uncertainty to make scores faster. Target coordinates use the recorded image space with aspect-fill conversion; target games disable recording stabilization crop. App backgrounding, camera restart, viewport changes, and observed frame-dimension changes invalidate the selected target. Arbitrary physical camera movement is not fully detected.

Final integration review fixed a live Combo defect: an old frame gap no longer permanently resets the screen to the first trick. The advisory tracker preserves cues already shown, clears the current dwell on unknown/gaps, and requires a fresh 400 ms observation before advancing. It reports wrong-order/unclear guidance; it cannot grant a score. Final recorded-video rules are unchanged.

Review also found a preview/movie orientation mismatch when the portrait-locked app's device is physically rotated. The scoped Expo camera patch now takes the actual preview orientation on the main actor for PAWS pose recording. Target games and setup scanning require `pawsFixedPreviewOrientationVersion: 1`, with another guard in `record()`. The existing build 6 lacks this capability and cannot start these two target games. This prevents using its incompatible coordinate path. Other camera consumers keep their prior orientation behavior.

Camera/header/button styling and the existing ready/details structure are reused. Personal best UI was not added. Six Game main/layout/design-token hashes remain unchanged; see `game-main-hashes.json`.

## Completed checks

- TypeScript typecheck passed.
- Eleven targeted Jest suites: **230/230 tests passed**, including capture timing/cancellation, posture/game rules, advisory recovery, target geometry, records, and evaluation harness. See `jest-final.json` and `final-checks.json`.
- Final iOS JS bundle export passed after integration fixes (5972 modules, entry-055deca06ca25282fb7f21b41524ec6f.hbc). This is not an installed native iOS build.
- `ui-observations.json`: **15 real app web rendering/interaction checks**, including 390×844 and 320×700 layouts, ordered trick selection/removal, manual target lock, countdown/Stop recording visibility, unchanged details composition, and safe unsupported-web behavior. Camera/live states use explicitly labelled development fixtures; no test fixture can record or save a result.
- `synthetic-storage-v3-report.json`: final frozen production verifier/store tested with synthetic native-shaped observations across **12 separate Node processes / 45 checks**. Save, fresh-process reload, idempotency, rejected clones/unclear results, scope separation, cancellation, and real filesystem-write failure preservation passed for all three games.
- `native-target-scan/native-target-scan.json`: the exact production Swift detector compiled and ran successfully on macOS for all nine authorized clips. This is execution/schema validation with arbitrary center taps, **not target-boundary accuracy**.

## Real-video posture validation

Authorized EAS private job: `84eac05f-28c2-48d9-843c-d0c3c475f2c4`, finished 2026-11-11. Exactly nine newly approved videos were uploaded; no reserve videos, environment files, signing material, or application distribution were included.

The first frozen posture evaluation is preserved separately in `../hold-calibration-v2-2026-11-11/heldout-first-report.json`. It **failed**: all four expected positive holds were missed and one of five negatives received an incorrect Down record. No reliable hold-duration accuracy could be measured on true positives. The stored false positive demonstrates that persistence correctness does not establish pose correctness. Follow-up correction and regression results must be reported separately; the nine clips cease to be unseen validation once used to adjust rules.

The v3 correction uses visible front/rear limb evidence, validates a visible hip when the tail root is occluded, distinguishes lowered-head standing from Down, and checks stationary paw/body anchors. Unknown intervals are never added to a score. A confirmed, uninterrupted prefix may be saved as a **minimum observed hold** with `visibility_lost`, explicitly labelled in the result screen. This is not the full maximum hold duration.

| Final v3 evidence | Positive holds saved | False records on negative clips | Interpretation |
| --- | --- | --- | --- |
| 18 consumed development clips | 2/9 | 0/9 | Regression only. Saved Down intervals: 2400 ms and 1333 ms. Seven valid holds still missed. |
| 3 independent reserve clips | 0/2 | 0/1 | Failed independent recognition. All three results abstained; no hold-duration accuracy can be estimated. |

The additional three clips were explicitly authorized and processed in private EAS job `e46cc8d3-1fdd-4f8a-954a-82209b77658b`, completed 2026-11-11 23:30:24 UTC. `v3-reserve-freeze.json` was saved before submission; all six source hashes and the reserve manifest matched before and after the first evaluation. Only **1/45** reserve frames received a known posture label, while 44 were unknown. The absence of a false score here is abstention, not proof that wrong postures are recognized reliably. See [independent first report](../hold-calibration-v2-2026-11-11/reserve-v3-first-report.json) and [18-clip regression](../hold-calibration-v2-2026-11-11/regression-v3-final-report.json).

Real native-output storage checks passed across all 21 evaluated clips: the two genuine verified originals round-tripped with their exact millisecond values, and non-verified results were rejected. The independent reserve has **no positive save case**, so it cannot establish hold timing or positive-save accuracy on unseen dogs. Existing v1/v2 records remain readable; new scores use versioned rules. Score remains verified time, without confidence-weighted points.

## Remaining evidence limits

- There is no physical iPhone camera/preview/AsyncStorage test in this session.
- Spot Sprint and Red Light, Green Light require a new native iOS development build for fixed preview/movie orientation, as does automatic target scanning. The already installed build 6 is blocked for target games. No new app build was submitted in this session.
- The final orientation patch passed clean-baseline replay for all 11 patched files and TypeScript checks. It has not been compiled in an iOS app or tested with physical device rotation.
- Synthetic Combo/Spot/RGL traces validate rule and persistence behavior, not real-dog action accuracy. These nine short posture clips are not complete play-throughs of those three games.
- Current pose-only observations cannot reliably separate a slow camera pan from dog movement. Fixed-camera setup is required; jump checks are not complete camera-motion detection.
- Rectangle detection is not semantic mat recognition. Every proposed boundary must be reviewed and locked by the user.
- The current anatomy heuristics and available Apple Vision keypoints do not generalize adequately in this sample. Additional labelled, diverse real-game recordings and model/observation improvements are needed before treating any of these games as validated automatic scoring. No training was performed on the authorized validation videos.

## Main changed files

- `src/features/game/flow/SoloVerifiedCameraScreen.tsx`, `SoloTargetSelector.tsx`, `soloTargetGeometry.ts`
- `src/features/game/flow/soloGameVerification.ts`, `soloGameRecords.ts`, `SoloVerifiedReviewScreen.tsx`, `soloComboLive.ts`
- `src/features/game/flow/SoloCameraScreen.tsx`, `SoloCameraSurface.tsx`, `SoloCameraSurface.web.tsx`, `SoloReviewScreen.tsx`, `soloRecording.ts`
- `src/features/game/flow/gameFlow.ts`, `SoloScreens.tsx`, `GameFlowUI.tsx`, `GameReviewScreens.tsx`
- `modules/paws-pose/ios/TargetRectangleDetector.swift`, `PawsPoseModule.swift`, `modules/paws-pose/index.ts`
- `patches/expo-camera+56.0.8.patch` (preview/movie orientation capability, scoped to PAWS pose capture)
- `app/game/solo-dev.tsx`, new game/target/storage tests, `scripts/hold-validation/solo-storage-roundtrip.cjs`, native target-scan smoke harness.
