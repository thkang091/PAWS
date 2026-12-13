> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# First frozen v2 heldout result — failed

The frozen v2 rules **did not pass** the independent-video check. None of four eligible Sit/Down cases earned a valid record. One of five ineligible cases incorrectly earned a **1866 ms Down record**, and the production persistence logic accepted that mistaken verifier result.

This is the first evaluation of the frozen nine-case corpus. Do not replace this report with a later tuned result. Any subsequent use after inspecting these failures is regression/calibration work, not another untouched heldout evaluation. The three-case reserve remains unopened.

## Reproducibility

```text
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-v2/manifest.json --output docs/qa/hold-calibration-v2-2026-11-11/heldout-first-report.json --file-storage
```

- Manifest SHA256: `8837c20e834bf6c6c942d4f9597cf00a2aa9c41aef3b257ca76cd63eb734425c`.
- First report SHA256: `a66ac95c9d1adb9b319b26daa29cad98a0e5779c23014bfd0d9e3caaf8cf9957`.
- Classifier SHA256: `970cfb2b77e3ce662c60107af9dcd2951c00baccf275a15da400ecc1856bcdec`.
- Verifier SHA256: `9d7d39547f811adf4f42ee0d23c046ca10e9d214fd61676a2c39b949f7129680`.
- Records SHA256: `990add691142c20cf3b243bfbf482c08409adee80da92a98ccd4c33fe12c47cb`.

All three production hashes match `first-freeze.json`. There were 9 evaluated real-video cases, 0 synthetic cases, 0 skips, and 0 errors. Native output provenance and supplied local video hashes passed the evaluator's checks. Original native outputs are preserved under `native-heldout/`.

## First-pass metrics

| Measure | Result |
|---|---:|
| Eligible hold cases verified correctly | 0 / 4 |
| Eligible hold cases missed | 4 / 4 |
| False-positive verified scores on negative cases | 1 / 5 (20%) |
| All verifier outcomes | 1 verified, 8 unclear, 0 not_performed |
| Evaluated frames | 191 |
| Native pose / native unknown | 170 / 21 |
| Classifier known / unknown | 41 / 150 |
| Unambiguous reference frames / ambiguous reference frames | 152 / 39 |
| Coverage on unambiguous reference frames | 41 / 152 (26.97%) |
| Correct labels among classified reference frames | 21 / 41 (51.22%) |
| Correct labels including abstentions in denominator | 21 / 152 (13.82%) |
| Sit precision / recall | 9/9; 9/38 (23.68% recall) |
| Down precision / recall | 0/20; 0/40 |

Confusion matrix (rows are frozen reference labels; columns are production predictions):

| Reference | Sit | Down | Other | Unknown |
|---|---:|---:|---:|---:|
| Sit | 9 | 0 | 0 | 29 |
| Down | 0 | 0 | 0 | 40 |
| Other | 0 | 20 | 12 | 42 |
| Unknown | 0 | 0 | 0 | 39 |

The nine correct Sit predictions came from one clip; the 9/9 precision fraction is not evidence of general accuracy. The two clips of the small long-coated dog share a source and partially overlap, so their 20 false Down frame labels are correlated. The report's nine unique video hashes identify clip files, not nine independent dogs.

There are **no correctly verified positive intervals**, so start/end/duration error is not estimable. The report's zero interval-overreport and censoring-mismatch counters have no eligible verified denominator; they must not be presented as duration accuracy passing.

## Per-clip outcomes

| Clip | Frozen reference | Requested stance | Production result | Saved duration |
|---|---|---|---|---:|
| `v2-sit-handling` | Eligible, 0–3000 ms, censored | Sit | unclear / no_confirmed_pose | None |
| `v2-sit-rise` | Eligible, 0–2000 ms, completed | Sit | unclear / no_confirmed_pose | None |
| `v2-down-shepherd` | Eligible, 0–3000 ms, censored | Down | unclear / no_confirmed_pose | None |
| `v2-cropped-dog` | Ineligible, incomplete view | Down | unclear / no_confirmed_pose | None |
| `v2-walking-small` | Ineligible, walking/sniffing | Down | **verified / recording_ended — wrong award** | **1866 ms** |
| `v2-side-lying` | Ineligible, lateral lying | Down | unclear / no_confirmed_pose | None |
| `v2-multiple-dogs` | Ineligible, multiple dogs | Sit | unclear / no_confirmed_pose | None |
| `v2-walking-lab` | Ineligible, walking | Sit | unclear / no_confirmed_pose | None |
| `v2-down-lab` | Eligible, 0–2250 ms, censored | Down | unclear / no_confirmed_pose | None |

### Wrong award

`v2-walking-small` was independently labelled `other` throughout 0–2450 ms before model output. Its frozen note describes a dog walking/sniffing with hips above the paws and sternum off the floor. Post-result inspection of the existing 8 fps contact sheet also shows the dog on its feet with its head lowered; reference labels were not changed.

The native extractor emitted 18 pose frames out of 19. The classifier labelled 15 frames Down. The temporal verifier accepted the continuous interval **533–2399.6667 ms**, floored its duration to **1866 ms**, and marked it `capped=true`, `reasonCode=recording_ended`. This is a genuine semantic false positive, not merely a boundary error. Five additional false Down frame predictions occurred in the walking portion of `v2-sit-rise`, although that case requested Sit and did not earn a score.

Post-result read-only trajectory diagnostic for those 15 awarded frames (1280×720, coordinates corrected for aspect and divided by the image's longer side):

| Anchor | Maximum displacement from its first sample | Confidence range |
|---|---:|---|
| Neck/tail-root midpoint | 0.02234 | Both anchors used |
| Right front paw | 0.02427 | 0.794–0.855 |
| Right back paw | 0.04022 | 0.672–0.833 |

Mean neck–tail-root length was 0.13837, making those displacements approximately 16.1%, 17.5%, and 29.1% of torso length. The midpoint's endpoint-only displacement was only 0.01227, so endpoint or adjacent-frame comparisons can miss the accumulated movement. The left front paw had confidence 0–0.530 and large unstable jumps; those jumps are not trustworthy motion evidence.

A candidate temporal guard should compare the same adequately observed anatomical anchors against a fixed start anchor, treat missing/unreliable anchors as unknown, and avoid certifying moving intervals. These numbers are diagnostic observations, **not a calibrated threshold proposal**. A motion guard does not replace fixing the posture misclassification and must be checked against genuine stationary/fidgeting positives before a new untouched evaluation.

### Abstention diagnostics

Across all 191 frames, production diagnostics reported 85 `unreliable_torso`, 43 `no_reliable_side`, 1 `torso_too_small_or_foreshortened`, and 21 `native_unknown` outcomes. Three of the four positive clips produced no known classifier labels at all. These reasons explain where the pipeline abstained; joint confidence is not calibrated action accuracy, and a uniformly lower threshold would not resolve the walking false positive.

## Persistence result and its meaning

All nine memory and file adapter contracts passed. The eight unclear results were rejected without writes. The falsely verified walking result was saved exactly as the production verifier supplied it, survived a fresh Node process reload, and remained idempotent on retry. Clone/cancel rejection, account/dog isolation, and injected write-failure preservation also passed. Its erroneous Down record/PB persisted in the isolated test store.

This demonstrates that persistence faithfully stores the verifier's decisions. **It does not validate those decisions.** The false positive is not blocked by the store because it is an original, genuinely issued `verified` result. No actual user records were touched. File checks use an isolated Node filesystem adapter, not native iPhone AsyncStorage, mobile runtime, or power-loss durability.

## Scope and next evaluation boundary

Ground truth is single-agent visual review, not human/expert adjudication. These are short prerecorded clips; clip zero is an evaluation gate rather than an observed PAWS cue. No iPhone capture/cue accuracy or breed-wide performance has been established. Combo reuses the same posture classifier, so this false Down behavior also matters to its action recognition; this corpus did not evaluate full Combo, Spot, or RGL rounds.

No ground truth, production threshold, classifier, or verification rule was changed for this first pass. A subsequent classifier or temporal-motion fix must retain this failed first report, treat these exposed clips as regression data, rerun affected contracts, and use an untouched independently frozen corpus for any new heldout claim.
