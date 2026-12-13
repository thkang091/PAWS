> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Anatomy v2 classifier calibration

Frozen on 2026-11-11 before viewing the new independent-dog corpus or its native output.

- Production file: `src/features/game/flow/longestPoseClassifier.ts`
- Frozen SHA256: `970cfb2b77e3ce662c60107af9dcd2951c00baccf275a15da400ecc1856bcdec`
- Policy: `longest-pose-anatomy-v2`
- The original nine videos are **all calibration data**, including those previously called heldout in the v1 manifest. Their results cannot demonstrate generalization.
- Native extractor and build 6 remain unchanged. No video IDs, labels, absolute screen coordinates, or target stance are inputs to the classifier.

Run `node scripts/hold-validation/classifier-calibration.cjs .expo/longest-pose-calibration-v2.json` to reproduce per-frame diagnostics and consecutive label runs. The script intentionally restricts itself to the original nine IDs so it cannot accidentally expose a newly added evaluation case during calibration. Production does not contain these IDs.

## What changed

The old rule required every torso and same-side limb point to have confidence at least 0.65, and relied on a long, shallow line between the front and rear feet. Actual observations had usable visible paw chains but weaker torso/hip confidence, occluded far-side legs, close feet in a sit, and depth perspective in a down.

Observed median confidence on the original data:

| Case | neck | tail root | left front elbow/knee/paw | left rear hip/knee/paw |
|---|---:|---:|---|---|
| sit-platform-a | 0.600 | 0.644 | 0.654 / 0.771 / 0.835 | 0.684 / 0.701 / 0.847 |
| down-rug-a | 0.456 | 0.439 | 0.742 / 0.775 / 0.834 | 0.374 / 0.783 / 0.826 |
| down-sofa-b | 0.366 | 0.641 | 0.608 / 0.714 / 0.799 | 0.441 / 0.792 / 0.751 |

The v2 policy uses torso confidence floors of 0.30, front chain floors of 0.45/0.50/0.60 plus mean 0.62, and rear chain floors of 0.30/0.45/0.55 plus mean 0.55. These are empirical screening thresholds, **not calibrated probabilities of correctness**. A low torso floor alone never awards a posture: one complete same-side front and rear chain must pass confidence and geometry checks.

Sit requires a lowered rump, downward supporting forelimb, and compact folded hindlimb. Down requires the forelimb to extend away from the rump and bend away from the neck-to-shoulder direction, with bounded rear reach. Standing requires extended rear support and a forelimb aligned with the supporting shoulder. Ambiguity or contradictory visible sides returns unknown. This removes a compulsory ground line between paws and admits some oblique views; it does not promise fully frontal or strongly foreshortened recognition.

Coordinates are converted to equal pixel scale before measuring lengths, angles and ratios. The code retains native unknown/multiple-animal gates, finite/bounds checks, minimum torso span and nondegenerate connected limbs. Tail-tip movement is ignored. Live guidance and the video verifier call the same function; `getLongestPoseDiagnostics` exposes the exact applied conditions instead of duplicating them in the evaluator.

## Calibration observations

Counts below use the manifest's evaluation windows: 198 frames. The raw native batch contains 199; `down-rug-a` has one frame after its 3450ms evaluation end.

| Case | sit | down | other | unknown | Consecutive target observations |
|---|---:|---:|---:|---:|---|
| sit-platform-a | 25 | 0 | 0 | 2 | 133–2400ms; 2667–3467ms |
| down-rug-a | 0 | 23 | 0 | 3 | 133–1600ms; 1866–2666ms; 2933–3333ms |
| negative-multiple | 0 | 0 | 0 | 27 | none |
| sit-platform-b | 6 | 0 | 0 | 8 | 0–267ms; 667–933ms |
| down-sofa-b | 0 | 19 | 0 | 0 | 0–2400ms |
| negative-stand | 0 | 0 | 3 | 5 | none |
| negative-no-dog | 0 | 0 | 0 | 8 | none |
| negative-occluded | 0 | 0 | 0 | 27 | none |
| sit-transition | 11 | 0 | 12 | 19 | 1600–2400ms; 2667–2933ms; isolated 4400ms |
| **Total** | **42** | **42** | **15** | **99** | — |

The 11 sit-transition target frames contain 9 visually labeled sit frames and 2 uncertain transition-boundary frames (1600 and 4400ms). No confidently labeled standing frame becomes sit/down in this calibration set. All four negative cases have zero target frames. This is a calibration observation, not an accuracy estimate. Native false single-animal detections still exist in the multiple-dog clip; the new rule rejects those frames for insufficient anatomical evidence, which does not prove that the animal-count detector was corrected.

The runs above are observed label intervals, not automatically saved scores. Any unobserved interval remains unobserved; the separate temporal verifier controls timing and whether a record may be saved. Sit-platform-b has no 600ms uninterrupted target sequence. The native unknown gap in sit-transition remains about 1.2s and must not be silently filled.

## Verification and remaining limits

`npx jest src/__tests__/longestPoseClassifier.test.ts --runInBand`: 22 tests passed. These cover clear synthetic anatomy, translation/scale/reflection/aspect invariance, one-sided occlusion, moderate torso confidence with strong limbs, close paws, oblique down geometry, invalid observations, tail-tip independence and upright standing. They are implementation tests, not model evaluation.

All sitting calibration clips show the same dog/source; the down examples cover only two additional dogs and a small range of views. No independent accuracy, breed coverage, precise onset/offset timing, side-lying rejection, or iPhone runtime parity is established here. The frozen rule must be evaluated on newly sourced dogs without adjusting it after looking at their labels or results. A later revision would require another untouched evaluation set.
