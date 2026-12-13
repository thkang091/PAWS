> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Longest Sit/Down calibration and independent validation — 2026-11-11

**Current result: independent recognition validation failed.** Both uploads were explicitly approved and completed: nine new clips in private EAS job `84eac05f-28c2-48d9-843c-d0c3c475f2c4`, then three independent reserve clips in `e46cc8d3-1fdd-4f8a-954a-82209b77658b`. No approval is pending. No training, app distribution, commit, push, merge, or deployment was performed.

## Final v3 results

The first nine-clip evaluation failed (0/4 positive holds; 1/5 negatives incorrectly scored). That original result is preserved in [heldout-first-report.json](heldout-first-report.json). The nine clips were then used for correction and are no longer heldout data.

- [18-clip development regression](regression-v3-final-findings.md): 2/9 positive holds saved, 0/9 negatives awarded. The Down scores are 2400 ms and 1333 ms, both minimum observed intervals. Seven valid holds still missed.
- [Independent three-clip first evaluation](reserve-v3-first-findings.md): 0/2 positive holds saved, 0/1 negative awarded. All three results abstained; only 1/45 frames received a known posture. This does **not** establish reliable wrong-pose recognition or hold-duration accuracy.
- [Pre-evaluation freeze](v3-reserve-freeze.json): six source hashes and the reserve manifest matched before and after the first evaluation. No score thresholds were changed after opening the reserve result.
- Production record storage preserved exact verified milliseconds and rejected non-verified results. File adapters and separate Node processes were tested; iPhone AsyncStorage was not.

v3 shares visible-limb anatomy between live guidance and video verification, rejects lowered-head standing mistaken for Down, and adds a fixed-anchor movement guard. Unknown intervals never contribute time. A previously confirmed continuous prefix may be saved as a labelled minimum (`visibility_lost`), not as the full hold duration. Source-model observations and anatomy rules still miss too many valid poses to consider automatic scoring validated. The [Solo implementation report](../solo-games-2026-11-11/QA.md) documents the three remaining games, final checks, changed files, and evidence limits.

The following v2 notes preserve the earlier development history; their calibration numbers are not the final v3 or independent results.

## Changes

- `longestPoseClassifier.ts`: joint-specific confidence checks and near-side limb chains replace the uniform 0.65 gate. Anatomical directions, folded rear legs and forelimb support distinguish Sit, Down and standing; contradictory/insufficient evidence remains unknown. Feet do not have to be far apart to confirm a Sit.
- `longestHoldVerification.ts`: imports the shared v2 classifier, used by both live guidance and recorded-video verification. A brief ambiguous transition may precede a confirmed posture break, with no ambiguous time added: the record ends at the last clear target frame. Unknown evidence inside a resumed hold, unresolved/long transitions and multiple-animal evidence still prevent saving.
- `longestHoldRecords.ts`: preserves readable v1 records while keeping best-record comparisons within current rules. A new rules version cannot silently overwrite a previously checked recording.
- The score remains verified milliseconds. Countdown, Stop recording, camera selection, Ready layout and Game main were preserved.

## Checks completed

- Verifier + record store + live guidance: 68 tests passed.
- Classifier geometry/input validation: 22 tests passed.
- Evaluation/storage harness: 18 tests passed.
- Preserved real native-input regression cases: 6 tests passed.
- TypeScript check and iOS JavaScript export passed. No new native app build is needed for the current JavaScript-only changes.
- Game main baseline comparison: six files unchanged. Git HEAD remains `5b30fb0935da1e6d42305493122c6903e3058c7f`, with no staged changes.

## Actual calibration results — not heldout accuracy

See [calibration and durable file persistence](calibration-storage-findings.md) and [full results](calibration-storage-report.json).

| Check | Result |
| --- | --- |
| Known-label posture coverage | 97/132 (73.48%), up from 0/132 |
| Correct labels among these classified known frames | 97/97 on calibration data; not general accuracy |
| Verified hold cases | 1/5; four valid cases still missed |
| False records on ineligible controls | 0/4; not a broad false-acceptance guarantee |
| Verified Down duration | 2400 ms vs annotated 2500 ms, −100 ms within the annotation's ±125 ms |
| Real native-output record storage | Passed file write, fresh-process reload, duplicate retry, scope isolation, cancelled/cloned-result rejection and failure recovery |

There is still no verified Sit record in this calibration set. Single-frame detector failures and unclear limbs can reject an otherwise valid hold. Storage checks use production logic with an isolated file adapter, not iPhone AsyncStorage.

## Detector diagnosis

[Original-clip diagnostic run](https://expo.dev/accounts/tminjae1124/projects/paws/builds/d6c9fbb9-f180-442b-918b-21934b96a0ae) finished using only the nine previously authorized files. [Probe findings](native-probe-findings.md) show that one false multiple-animal frame consists of almost identical Cat and Dog boxes on the same animal (IoU 0.962). The Dog confidence is also below the current dog gate, so removing duplicate boxes alone cannot restore it. All 199 timestamps/states/counts match the original extraction, and no frame-level Vision error occurred. The production native extractor was preserved; uncertain species observations were not relabelled as dogs to force success.

## Historical v2 validation preparation (completed and superseded above)

[Frozen new corpus](../../../scripts/hold-validation/data-v2/README.md): nine videos, 24.95 seconds, 6,027,579 bytes. Four positive Sit/Down dogs differ from the calibration set; negative controls and posture transitions are included. A separate three-source reserve is not included in this upload. [First implementation freeze](first-freeze.json) records classifier/verifier/store hashes before any new model output is read.

The inspected upload archive contains 18 files / 6,075,103 bytes, no environment files, logs, certificates or unrelated assets. Frozen manifest SHA256: `8837c20e834bf6c6c942d4f9597cf00a2aa9c41aef3b257ca76cd63eb734425c`.

The earlier planned submission command was:

```powershell
node .expo/hold-validation-eas.cjs submit v2 .expo/hold-validation-v2-cloud
node .expo/hold-validation-eas.cjs status v2 .expo/hold-validation-v2-cloud
```

The first independent evaluation was subsequently run against the archived raw envelopes without changing the frozen v2 rules:

```powershell
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-v2/manifest.json --output docs/qa/hold-calibration-v2-2026-11-11/heldout-first-report.json --file-storage
```

If the heldout result drives another correction, retain that result and treat the consumed set as regression data; use an independently frozen reserve for the next heldout measurement. macOS stored-video results do not establish live iPhone capture, mobile performance or real-device storage behavior.

No commit, push, merge, app submission or deployment was performed.
