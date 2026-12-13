> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# First frozen v3 reserve evaluation: failed positive detection

The first independent reserve run evaluated three videos without harness errors. It awarded no scores: both eligible Sit/Down holds were missed, and the one walking negative received no false award because all three cases abstained. This does not meet the requirement to recognize and time normal Sit/Down holds on new videos.

The immutable result is [reserve-v3-first-report.json](reserve-v3-first-report.json), SHA256 `4b45b26983ce24a5ef229ffa45c0cabc7033da6844b880e8f9af246454943260`. It must remain the first-pass result. No tuning or ground-truth changes followed this evaluation.

| Clip | Independent visual reference | Native frames | V3 result | Saved score |
| --- | --- | --- | --- | --- |
| reserve-down-brown | Down, 0–3000 ms, censored | 23 | unclear / no_confirmed_pose | None |
| reserve-walking-white | Walking, ineligible | 12 | unclear / no_confirmed_pose | None |
| reserve-sit-platform | Sit, 0–1250 ms, censored | 10 | unclear / unclear_pose | None |

Across 45 known-reference frames, only one Sit frame was classified; the other 44 were unknown. Coverage is 1/45 (2.22%). Sit recall is 1/10, Down recall 0/23, and other recall 0/12. The single classified frame agreeing with its reference must not be described as 100% model accuracy. There are no verified intervals, so duration error, timing accuracy and correctness of capped scores cannot be estimated. Zero reported duration overages is an empty denominator, not evidence of timing accuracy.

Raw Apple Vision output contains 35 pose frames and 10 native unknown frames. Final unknown reasons are 25 no reliable side, nine unreliable torso and ten native unknown. One frame carries a native multiple-animal count; the verifier conservatively rejects that round. These are native estimates, not a claim that a second dog actually appears in the reference video. The production classifier and temporal guard were not adjusted to make these clips pass.

All three production non-verified results were rejected by storage in both the in-memory audit and six separate processes using an isolated Node filesystem adapter. No score was persisted. These reserve cases exercise refusal to save; they cannot demonstrate a successful real-positive save/reload. Positive save, idempotency and failure recovery are separately covered by the two actual development-video awards and synthetic contract tests. This is not a device AsyncStorage or server-storage test.

Before and after execution, all six source hashes in `v3-reserve-freeze.json` and the frozen reserve manifest hash matched. The report uses `longest-hold-side-view-v3`, verifier `a3bac4ea4741e749e0043d06638b678da67ea3db94c6ee0044864982e0be0751`, classifier `6fcd5578b66321c7a1106b2082df29512c105430a6bcdd0bd0c836e889562832`, records `aa75cb92af6f9c52b273c3d8ea6de642921394b1b1ec79ad2e7c914497069a72`, and unchanged Swift extractor `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`. Reserve manifest SHA256 is `06281add3ad130c4e88c4d2d012d50af246f229eda1f1034aab3eff6b24152f6`.

The three reserve source videos and visual labels were withheld from threshold development until this frozen evaluation. The reference is single-agent visual review with 125 ms boundary uncertainty, not human/expert adjudication. Native extraction ran on macOS using the production Swift source; it is not an iPhone end-to-end performance or accuracy test. The corpus is too small for a reliable population estimate. Any later development using these results consumes this reserve set; subsequent independent validation requires new unseen sources and another prior freeze.
