> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Countdown and real-video validation — 2026-11-11

## Requested behavior

- Actual Solo capture screens use **Stop recording**, including the accessible name, and still call the existing finish/save-video action.
- Longest Sit/Down displays remaining seconds from 20 to 0; the original elapsed/movie timing remains the input to verification. Other Solo capture timers already count down. The separate non-recording preview timer now counts down during play as well.
- The user confirmed that the score remains **verified continuous hold duration**. Model confidence is an evidence gate, not a score multiplier or an accuracy percentage.
- Existing camera pose selection, Ready overlay, design and removal of Personal best UI are preserved.

## Completed checks

- [Actual current-app web rendering](UI-QA.md): 390×844 and 320×700, initial 00:20, 8.4-second fixture displays 00:12, Stop recording fully visible. These labelled fixtures do not run a camera or AI.
- Game main baseline SHA256 comparison: all six files unchanged (Game tab, tabs layout, mode illustration, mode paths, tab bar, design tokens).
- New evaluator tests: 14 passed. They exercise production classification/verification/storage with synthetic observations and in-memory storage, not real model accuracy.
- Final TypeScript typecheck passed, including the new evaluator tests.
- iPhone Metro restarted with the latest JavaScript. HTTPS endpoint returned 200/running; iOS bundle returned 200 and contains the updated label/countdown description, with the old stopwatch label absent.

## Real-model validation: executed; posture check failed this corpus

**The inference pipeline ran, but the current app's posture classifier did not pass real-video validation.** All nine video extractions completed (199 raw frames, 137 native pose observations). Within the annotated evaluation windows, 198 frames remained, including 136 accepted single-dog pose observations; the production TypeScript classifier returned `unknown` for all 198 evaluated frames. Known-label coverage was 0% (0/132), and accuracy conditional on a classified result is undefined because it classified no frames.

| Outcome | Observed result |
| --- | --- |
| Visually eligible hold cases (including a transition) | 0 verified / 5; all five missed |
| Ineligible controls | 0 false awarded records / 4 |
| Final round results | 9 unclear, 0 verified |
| Non-verified storage rejection | Passed for all nine actual results, using production store logic with an in-memory adapter |
| Hold-duration error | Not measurable: no matched verified hold |

Zero false awards is not evidence of a good classifier here: it refused everything. The score formula remains verified milliseconds, not confidence-weighted points. The synthetic/evaluator tests establish rule/storage behavior only; successful real-video scoring has **not** been demonstrated.

The main bottleneck is the common 0.65 keypoint-confidence gate: 134 of 136 native pose frames fail at neck or tail-root anchors. The remaining two fail side-joint availability or geometry. Production thresholds were not altered to fit these samples. Required next work is joint-specific confidence and geometry calibration on realistic views, occlusion/multiple-dog handling, and separate heldout dogs, followed by the same baseline evaluation and physical-iPhone checks.

See [findings and corrective direction](real-video-findings.md), [native execution audit and timing limits](native-audit.md), [machine-readable evaluation](real-video-report.json), [preserved raw observations](native-output/native-run.json), and [artifact hashes](native-artifact-audit.json).

The Windows host cannot execute Apple's Vision framework. A custom EAS Mac job compiles the unmodified production `HoldPoseExtractor.swift`, processes stored videos, and returns raw observations with video/source hashes. Local evaluation then calls the actual TypeScript classifier, verifier and record-store logic. It does not substitute a different model.

- [Corpus and rights](../../../scripts/hold-validation/data/README.md): nine real clips, 25.70 seconds of evaluation windows, 17,162,217 bytes. Includes Sit, Down, posture transitions, standing, no dog, multiple dogs and occlusion.
- Ground truth was labelled by an agent from video frames **before model output**. It is not human-adjudicated ground truth or a general accuracy benchmark. Sit positives share one dog/source; no independent heldout Sit dog is available.
- Frozen manifest SHA256: `775e156198b422e58c58176271121399efeaaeab191ddeac627da28d777556e2`.
- Native extractor SHA256: `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`, matching the build 6 source.
- Minimal EAS archive: 18 files / 17,210,121 bytes, all matching staged inputs; excludes environment files, logs, certificates and unrelated app assets.
- After automatic review requested explicit media-upload authorization, the user approved uploading all nine clips to the existing PAWS EAS project for private verification. [EAS run 8e4059cb-a852-458e-b230-f8d6b4b111cf](https://expo.dev/accounts/tminjae1124/projects/paws/builds/8e4059cb-a852-458e-b230-f8d6b4b111cf) **FINISHED** on November 11, 2026. It was a custom Mac test job, not an app distribution or App Store submission. Runtime: macOS 26.4.1 arm64, Swift 6.3.1, Vision animal-pose revision 1 / animal-recognition revision 2. All nine input and native-output hashes matched.

The private helper used to submit and monitor the inspected project is:

```powershell
node .expo/hold-validation-eas.cjs submit final
node .expo/hold-validation-eas.cjs status final
```

The downloaded raw JSON envelopes are in `.expo/hold-validation-results/` and preserved under this report's `native-output/` directory. Re-evaluate them without any cloud calls:

```powershell
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data/manifest.json --output docs/qa/hold-validation-2026-11-11/real-video-report.json
```

The report separates unknown/abstention coverage, false accepted scores, missed valid holds, timing error, and calibration/heldout. macOS stored-video evidence does not validate iPhone capture, native cue timing, live callbacks, performance, or macOS/iOS model equivalence.

No commit, push, merge, App Store submission or deployment was performed.
