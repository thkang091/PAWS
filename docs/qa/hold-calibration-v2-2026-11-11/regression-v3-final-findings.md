> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# V3 development regression: 18 consumed videos

The stable v3 run evaluated all 18 videos without harness errors. It awarded two Down records, missed seven of nine eligible holds, and awarded none of nine ineligible cases. This is development regression evidence, not independent model accuracy: the original nine clips and the failed v2 heldout nine were both used during development. The original ground-truth labels, times, video hashes and native outputs were preserved.

Authoritative result: [regression-v3-final-report.json](regression-v3-final-report.json). The earlier `regression-v3-first-report.json` is retained as an interrupted run: source changes during its separate-process storage checks produced seven errors. Do not use its partial metrics as the final v3 result. The immutable v2 first heldout report remains separate.

## Scores and observed durations

| Clip | Independent reference hold | V3 result | Duration difference |
| --- | --- | --- | --- |
| down-sofa-b | Down, 0–2500 ms, censored | 2400 ms, 0–2400, `recording_ended`, capped | −100 ms |
| v2-down-shepherd | Down, 0–3000 ms, censored | 1333 ms, 1066.667–2400, `visibility_lost`, capped | −1667 ms |

Both scores are minimum observed intervals. The second is substantially shorter than the annotated hold and outside the 125 ms boundary tolerance. It does not show that the full 3000 ms hold was accurately timed. The mean absolute duration difference across these two awarded cases is 883.5 ms; this selective two-case statistic excludes seven missed positives and must not be presented as overall timing accuracy. There are no awarded Sit cases. Neither awarded duration exceeds the reference duration.

`visibility_lost` preserves only the first confirmed continuous prefix of at least 600 ms. It stops at the last accepted target frame and never bridges an unknown interval or combines later holds. A later absence or sample gap after that already-ended prefix cannot add time and may not be evaluated after an early return; the score is not a certification of the entire recording. Whole-window invalid or multiple animal counts reject the round. Missing-dog evidence encountered during the active hold, gaps within evaluated evidence, and ambiguous movement reject rather than fabricate time. Capped means a lower bound, not a confirmed posture break.

All other cases returned `unclear` with no record:

| Clip | Reference eligible | Reason |
| --- | --- | --- |
| sit-platform-a | Yes | unclear_pose |
| down-rug-a | Yes | movement_observed |
| negative-multiple | No | unclear_pose |
| sit-platform-b | Yes | no_confirmed_pose |
| negative-stand | No | unclear_pose |
| negative-no-dog | No | no_confirmed_pose |
| negative-occluded | No | unclear_pose |
| sit-transition | Yes | no_confirmed_pose |
| v2-sit-handling | Yes | unclear_pose |
| v2-sit-rise | Yes | unclear_pose |
| v2-cropped-dog | No | no_confirmed_pose |
| v2-walking-small | No | no_confirmed_pose |
| v2-side-lying | No | no_confirmed_pose |
| v2-multiple-dogs | No | no_confirmed_pose |
| v2-walking-lab | No | no_confirmed_pose |
| v2-down-lab | Yes | no_confirmed_pose |

The prior false Down award on `v2-walking-small` is absent under this version. This is a regression fix on consumed data, not proof of a low false-positive rate on new dogs.

## Frame classification and storage

There are 389 evaluated frames: 306 native pose frames and 83 native unknown frames. The classifier returns 171 known labels and 218 unknowns. Of 284 frames with a known visual reference, 169 are classified and agree with the reference; 115 abstain. Coverage is 59.51%. Two additional Sit labels lie in ambiguous reference intervals and are excluded from the known-reference accuracy denominator. Sit recall is 75/99 (75.76%), Down recall 67/85 (78.82%), and other recall 27/100 (27%). These are correlated frame observations from development clips; the conditional 169/169 agreement is not a general accuracy claim. Main unknown reasons are 83 native unknown, 80 unreliable torso and 55 no reliable side.

All 18 production storage audits passed using an injected Node filesystem adapter in 40 separate child processes. The two genuine verifier results survived save, fresh-process reload and idempotent retry; simulated write failure preserved records and PB. The 16 non-verified results were rejected with no persisted score. This checks actual production store logic with a file adapter. It does not test React Native AsyncStorage, iPhone storage, power-loss durability, server persistence or model accuracy. No actual user records were touched.

The score remains verified duration in milliseconds. Model joint confidence is not a calibrated action-accuracy score, and no confidence weighting or 100-point formula was added.

## Provenance and limits

The evaluated production sources match `v3-reserve-freeze.json`:

- Verifier: `a3bac4ea4741e749e0043d06638b678da67ea3db94c6ee0044864982e0be0751`
- Classifier: `6fcd5578b66321c7a1106b2082df29512c105430a6bcdd0bd0c836e889562832`
- Records: `aa75cb92af6f9c52b273c3d8ea6de642921394b1b1ec79ad2e7c914497069a72`
- Swift extractor: `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`
- Combined manifest: `d0a35435649ef816a68010934ddae4ebb19dc03459d65c4d91026fc528796f7a`

Ground truth is a single-agent visual review, not human/expert adjudication. The raw joints came from the production Swift extractor running on macOS, not an iPhone capture session. Cue timing is the fixed annotation window, not a measured PAWS recording cue. The small, correlated, consumed corpus does not establish behavior across breeds, views, lighting, occlusion or camera motion. No ground truth or production thresholds were changed during this evaluation.
