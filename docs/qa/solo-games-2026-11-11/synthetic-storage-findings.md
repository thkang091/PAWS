> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Solo synthetic filesystem round-trip audit

```text
node scripts/hold-validation/solo-storage-roundtrip.cjs --output docs/qa/solo-games-2026-11-11/synthetic-storage-report.json
```

**3 games, 12 separate processes, 45 contract checks passed. Real-video cases: 0.**

The actual production verifier generated original immutable results from synthetic native-shaped timelines. Combo produced 2500 ms, Spot produced a capped 1000 ms observed interval, and RGL produced 6875 ms after one complete red stop. These are fixture outputs, not observed animal performance or invented accuracy scores.

For each game, the production store wrote an isolated file under `.expo`, then a fresh Node process reloaded it and retried the same recording without another write. Further processes injected an actual adapter write failure and reloaded unchanged records and file hashes. Cloned results, genuine unclear outcomes, and cancelled saves were rejected with zero writes. Other account/dog scopes remained empty. No PB feature was added.

The report records production, harness, fixture and stored-file hashes, process identifiers, interval/config fields, and individual checks. Every subprocess required the same production hashes. All temporary audit directories were removed; app/user records were never accessed.

This checks production logic with actual filesystem persistence across process exits. It does not test React Native AsyncStorage on an iPhone, power-loss durability, concurrent independent processes, or real-video action recognition. The separately failed first heldout posture result remains a failure regardless of these storage checks.
