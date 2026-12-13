> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Fresh heldout corpus v2

`manifest.json` contains 9 real-video clips: 6,027,579 bytes, 24.95 seconds of evaluation windows, 7 source videos. It includes two Sit and two Down examples showing four visually distinct subjects, a natural rise boundary, and walking, lateral-lying, multiple-dog and cropped-body negatives. The old six source videos are excluded. Animal identity is inferred from appearance and source; it is not independently registered.

The corpus agent reviewed every selected interval at 8 fps before receiving model outputs. Labels are independent single-agent visual annotations, **not human/expert adjudication**. Stable boundaries use ±125 ms uncertainty; the rise boundary uses ±250 ms. Some subjects have long fur, overlapping far limbs or oblique camera angles. No source footage was spatially cropped to remove dogs or improve performance.

The manifest SHA256 is in `FROZEN.sha256`. The classifier team must freeze its implementation before opening these labels or the new raw results. Once a v2 result influences tuning, all v2 cases become calibration/regression; a fresh source-heldout set is required. Earlier v1 results are already exposed and must not be presented as independent heldout evidence.

Videos are retained in `.expo/hold-validation-v2-media/`; only the nine manifest-selected copies were staged in `.hold-validation-media/`. Staged SHA256 values match the manifest. Inspection sheets and metadata audit are under `.expo/hold-validation-v2-inspect/`. Expected raw output location is `.expo/hold-validation-v2-results/`. These files are private test inputs, not app assets or public fixtures.

Every selected video came from previously acquired local training footage. Exact creator URLs, source time ranges, original local hashes and transformations are recorded per case in the manifest. A public redistribution license was **not established**: no public redistribution or model training is authorized by these records. Original creator faces/interiors and captions may remain. The corpus agent performed no remote upload or native model execution.

Limits: a small convenience sample, repeated source/dog groups and overlapping intervals, no new no-dog case, no actual PAWS cue, and no live camera/device/storage validation. Treat frame quality, conservative abstentions, false accepted records, interval error and source-group counts separately; do not summarize this as population accuracy.

`manifest-reserve.json` and `RESERVE-FROZEN.sha256` hold a separate, unopened reserve of three more source videos: 1,322,978 bytes and 5.75 seconds. They contain one Sit, one Down and one walking negative from visually distinct subjects. Their source IDs do not overlap v1 or the initial v2 batch. The ignored media files are ready, but were deliberately **not staged for the initial upload**. Copy only the reserve manifest's selected files from `.expo/hold-validation-v2-media/` when a separately frozen follow-up run is needed. Expected reserve output location is `.expo/hold-validation-reserve-results/`. Three reserve clips are only supplemental smoke evidence, not a complete independent benchmark.
