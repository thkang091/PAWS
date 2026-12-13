> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# First fresh dog-perception comparison corpus

Seven short clips (18.4 seconds) were selected from existing local YouTube reference footage. Their seven original-source IDs do not overlap any of the 21 previously exposed development/former-reserve clips. Visual dog identities are not registered, so source separation is not proof of independent animals.

All selected intervals were reviewed visually at 8 fps and frozen before opening native observations. Labels are one agent's visual review, not expert/human adjudication. The set contains two Sit positives, one Down positive, and four negatives covering movement/standing, multiple dogs and an original edit/no-dog opening. Uncertain labels are preserved. No input was spatially cropped to hide a second dog or improve performance.

`FROZEN.sha256` binds the unchanged reference manifest. The classifier/developer saw only development data before the frozen first comparison. The corpus was then used to reject the experimental crop extractor. It is **now consumed for model selection**; any later tuning must treat it as regression and obtain another untouched source set for an independent claim.

The private media remain in `.hold-validation-media/` and are not public application fixtures. Source attribution and original/local time intervals are in the manifest. Public redistribution permission is not established; this task authorized private EAS validation, not model training or media publication. New crops were not used as training examples.

Actual extraction: Expo EAS custom macOS job `96b5e49a-0ca5-4414-9d7c-e0542e60e15a`, both full-frame and experimental crop variants. The immutable outputs are under `docs/qa/dog-perception-2026-11-11/native/`. `compare-dog-perception.cjs` remaps the frozen manifest's analysis paths to the requested native artifact variant without changing reference labels or original hashes. See the evaluation README for reproduction commands and the QA report for results and limitations.
