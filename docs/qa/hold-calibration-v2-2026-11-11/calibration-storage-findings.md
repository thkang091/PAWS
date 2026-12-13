> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# v2 calibration and file persistence check

This is a **calibration/regression result on the original nine videos**, not a new heldout result. The v2 classifier was developed using these sources. The new nine-case corpus and three-case reserve were not opened for this check.

Run:

```text
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data/regression-v2-manifest.json --output docs/qa/hold-calibration-v2-2026-11-11/calibration-storage-report.json --file-storage
```

The report contains 9 real-video cases, 0 synthetic cases, 0 skipped cases, and 0 evaluation errors. All three production hashes match `first-freeze.json`. Manifest SHA256: `9a6e3e5af3a5b7c8a78688fdd201ae9e49204400d7dc15584708ac083ebc0fd7`.

## Posture and duration

- 198 evaluated frames: 136 native pose frames, 62 native unknown. The classifier produced 99 known labels and 99 unknown labels.
- On the 132 frames with an unambiguous reference label, coverage was 97/132 (73.48%). All 97 classified labels matched the reference on this calibration set. This is not independent accuracy evidence; 35 known-reference frames remained unclassified, and 66 ambiguous-reference frames were excluded from that denominator.
- Of five manually eligible hold cases, one was verified and four were missed. None of the four manually ineligible cases received a score.
- The verified `down-sofa-b` result was **2400 ms**, from 0 to 2400 ms, with `capped=true` and `reasonCode=recording_ended`. The independently annotated interval was 0–2500 ms, with 125 ms boundary uncertainty. Start error was 0 ms; end and duration errors were −100 ms. Censoring agreed with the reference.
- No Sit round was verified. Duration error is available for only one Down case; these data do not establish reliable Sit/Down hold detection.

## Production persistence with a file adapter

The evaluator ran the actual production verifier and `createLongestHoldRecordsStore` in isolated Node processes. Its injected storage adapter used temporary filesystem files; no app/user records were accessed.

For the real native-output `down-sofa-b` result, all checks passed:

- The original verified result saved exactly the 2400 ms interval, reason, rules version, and Down PB.
- Concurrent duplicate submission wrote one record. A new process reloaded the file and retried the same recording without another write.
- A cloned verification result and a cancelled save were rejected.
- Other account/dog scopes remained empty.
- A real call to the adapter's write operation was forced to fail. A later process reloaded the original records and PB unchanged.

Each of the eight non-verified results was rejected without writes in both the initial and reloading processes. All nine cases passed the memory and file adapter contracts. The file checks used 20 separate process launches in total and required production source hashes to remain identical across processes. Temporary data were removed after each case.

This verifies production persistence logic with actual Node filesystem writes and process restarts. It does **not** verify React Native AsyncStorage on an iPhone, mobile camera timing, power-loss durability, or independent multi-process concurrency.

## Harness validation and limits

`holdValidationEvaluator.test.ts`: **18/18 synthetic tests passed** after v2 classifier integration. These cover metric denominators, independent-reference disagreement, provenance rejection, exact classifier module loading, diagnostics without inferred confidence gates, opposite stance, censoring mismatches, scope/idempotency, and file persistence failures. They are harness and contract tests, not additional real-video accuracy cases.

No scoring formula or production threshold was changed during this evaluation. Score remains verified hold duration in milliseconds. Ground truth was preserved; source videos had single-agent visual review rather than human adjudication. macOS Vision output is not an iPhone runtime test. The first frozen v2 independent evaluation remains pending its native outputs.
