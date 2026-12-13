> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Private native validation upload prepared locally

This document preserves the payload presented for approval. At preparation time, no upload or cloud job had occurred. Automatic approval review initially rejected the EAS archive action because the specific external destination and private video/code payload had not been explicitly approved. Work immediately after that rejection was local file preparation and read-only inspection only.

**Completed after explicit approval:** the user subsequently approved “업로드하고 실영상 검증 실행” for this exact payload and destination. [The private validation job](https://expo.dev/accounts/tminjae1124/projects/paws/builds/96b5e49a-0ca5-4414-9d7c-e0542e60e15a) finished on 2026-11-12. The 50 native outputs and final decision are recorded in `REPORT.md`; no application was deployed.

## Exact destination and purpose

- Service: Expo EAS Build, existing account `tminjae1124`, project `paws` (`71704dda-8d80-402f-abef-e24f4d961f41`).
- Destination project: https://expo.dev/accounts/tminjae1124/projects/paws
- Operation: one custom macOS validation job comparing the unchanged full-frame Apple Vision extractor and a frozen experimental dog-detector crop extractor on the same 25 short clips.
- Runtime: `macos-tahoe-26.4-xcode-26.4`; `withoutCredentials: true`. No iOS application signing, installation, app-store submission, or deployment is part of the job. Existing EAS build usage charges/limits may apply.
- The stage is `.expo/hold-validation-dog-perception-dual-cloud`; it uses the project's development EAS environment. Local `.env`, credentials, certificates, unrelated source/assets and private labels are excluded from the upload payload.

## Exact payload

36 files, **29,008,772 bytes (29.0 MB / 27.7 MiB)** total. Selected videos account for **28,964,769 bytes**.

- 25 selected video snippets: 18 already exposed development clips and 7 new source-heldout clips. These were previously acquired public-source YouTube/Wikimedia training/reference videos present locally, not new user camera recordings. Only time trimming and audio removal were performed for the new clips; no dog/body parts were spatially cropped out.
- Baseline `modules/paws-pose/ios/HoldPoseExtractor.swift` (hash `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`).
- Experimental `scripts/hold-validation/native/HoldPoseExtractorDogCrop.swift` (hash `f84926f8bff4608113c78e473e8704782cb7770db311a9a8c640e31b4f45e3a3`).
- `scripts/hold-validation/native/DogCropGeometryChecks.swift`, `main.swift`, and `run.mjs`.
- A native-only manifest containing video IDs, relative paths, SHA256 values and 8 fps extraction requests. It contains no reference posture labels.
- Minimal `app.json`, `package.json`, `eas.json`, `.easignore`, and custom-workflow YAML.

The local file audit found no unexpected files, content-hash mismatches, credential filenames or ground-truth labels. Full per-file hashes and byte counts are in `dog-perception-dual-stage-audit.json`.

This authorizes neither training on the clips nor public redistribution. Source titles, original URLs, local hashes and original/trim time ranges remain in the local corpus manifests. Some sources have no established public redistribution license. Result artifacts are retained in the existing third-party EAS project's build artifacts and copied locally for private validation; no automatic third-party deletion policy has been asserted.

## Expected evidence and limits

The job first runs 12 geometry assertions, including a real bitmap coordinate test. It then extracts both variants from identical video files and preserves per-frame unknowns and animal counts. The before/after evaluation will keep extraction and classifier effects separate and report false accepted scores, missed valid holds, abstentions and timing error.

This does not test an actual iPhone camera, native AsyncStorage, gameplay cue delay, thermal performance or broad breed/viewpoint generalization. The seven new clips are a small source-heldout smoke set with single-agent visual labels, not an expert-adjudicated benchmark. They are sealed from the classifier developer until the source freeze.
