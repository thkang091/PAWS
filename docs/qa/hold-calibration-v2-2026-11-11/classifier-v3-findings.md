> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Classifier v3 development regression

This is a correction using 18 **already exposed** videos, not a new independent accuracy result. The first frozen v2 heldout report remains unchanged. No reserve video, label, or native result was read for this change. Native Vision extraction and its raw output are unchanged; only the JavaScript interpretation of actual landmarks changes.

Classifier source: `src/features/game/flow/longestPoseClassifier.ts`.
SHA256: `6fcd5578b66321c7a1106b2082df29512c105430a6bcdd0bd0c836e889562832`.
Reproducible per-frame diagnostics: `classifier-v3-regression.json`, generated with `node scripts/hold-validation/classifier-v3-regression.cjs <output>` against the explicitly limited 18-case regression manifest.

## Observed causes and changes

- A seated dog had a strong left forelimb and strong right hindlimb while the other limbs were hidden or weak. Requiring six reliable joints on the *same* side discarded otherwise useful evidence. Sit and Down may now use independently visible forelimb/hindlimb chains belonging to the same native animal observation. Stand still requires a complete same-side supporting chain; opposite-side projection must not supply the Solo Stand label.
- In seated and lying dogs, the tail root sometimes had low confidence while an actual rear hip remained visible. The classifier may use a rear hip with confidence at least 0.50 as the explicit alternative torso landmark. `getLongestTorsoAnchor` returns its normalized coordinates and native joint name, shared with the temporal motion guard. No tail-root coordinate is fabricated, and the tail tip remains irrelevant.
- A tucked hind paw may have weaker confidence than the hip and knee. Rear-paw confidence 0.40 is accepted with the existing chain-mean and geometric checks. Confidence 0.30–0.40 additionally requires hip at least 0.60, knee at least 0.70, and an observed compact, folded chain. This is a local anatomical evidence rule, not a reduction of all confidence thresholds.
- The head-down walking dog satisfied v2's outward-forelimb and shoulder-angle conditions. Down now also checks the neck/root relationship against the projected line between observed front and rear paws. A neck substantially below the rump over supporting legs is rejected. Using this projected support line retains oblique lying views that a global vertical-height rule would reject.
- Rear paws can be self-occluded beneath a lying body. A separate Down-only path uses a strongly observed, near-horizontal forelimb and a strong or independently corroborated rear torso landmark. It excludes a clearly raised rump and cannot yield Sit or Stand. Its diagnostics explicitly report `forelimb_and_torso`; no hidden rear-paw angle is reported as measured.

Native unknown frames, non-single-animal counts, invalid dimensions/coordinates/confidences, disconnected chains, and unresolved geometry remain unknown. Native under-detection of a second animal remains a limitation: JavaScript cannot recover an animal the native detector did not report.

## Frame-level regression

All counts are within each manifest evaluation window. These are posture decisions, **not saved-record or duration accuracy**. The temporal verifier independently checks continuous evidence and motion.

| Exposed second-set case | v2 target frames | v3 target frames | Remaining observation |
| --- | ---: | ---: | --- |
| Sit handling | 0 / 23 | 22 / 23 Sit | One low-quality rear-paw frame remains unknown. |
| Sit rise | 9 correct Sit / 29 | 13 correct Sit / 29 | Five later false Down frames removed; native missing frames remain. |
| Down shepherd | 0 / 23 | 18 / 23 Down | Self-occluded rear joints still cause five unknown frames. |
| Down lab | 0 / 17 | 7 / 17 Down | Longest uninterrupted classified interval is only about 533 ms; this does not meet the 600 ms confirmation requirement. |
| Walking small | 15 incorrect Down / 19 | 0 / 19 | All 19 are unknown; no claim of a reliable walking/Stand label. |
| Walking lab | 0 incorrect target / 19 | 0 / 19 | Twelve explicit Stand frames remain. |
| Cropped / side-lying / multiple | 0 incorrect target / 61 | 0 / 61 | Remain unknown. |

The original nine cases retain their v2 frame-label counts. Across all 18 exposed cases (389 evaluated frames):

| Reference label | Correct target / explicit Other | Unknown | Wrong Sit/Down |
| --- | ---: | ---: | ---: |
| Sit, 99 frames | 75 Sit | 24 | 0 |
| Down, 85 frames | 67 Down | 18 | 0 |
| Other, 100 frames | 27 Other | 73 | 0 |
| Uncertain reference, 105 frames | 2 Sit at pre-existing transition boundaries | 103 | Not adjudicated |

The two uncertain-reference Sit frames must not be described as confirmed correct. The earlier failed frozen heldout result remains the evidence about v2 generalization; these development improvements cannot replace it. Remaining false negatives include the Down lab, and normal dog recognition is not established across breeds, views, sizes, occlusions, or camera movement.

## Local checks

- 30 synthetic classifier tests and 41 Solo domain tests passed (71 total). These exercise code, not AI/model accuracy.
- Added checks for cross-side visibility, actual-hip provenance, conditional folded-paw evidence, head-down supporting legs (including reflection), strict self-occlusion evidence, raised-rump ambiguity, and the explicit Stand contract.
- `npx tsc --noEmit --pretty false` passed.
- No native model, source video, ground-truth label, or frozen first report was modified. No remote run, commit, push, merge, or deployment was performed by this classifier task.
