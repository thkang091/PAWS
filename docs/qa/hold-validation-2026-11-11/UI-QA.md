> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Countdown and recording-control UI check — 2026-11-11

This is a **web rendering check**, not an iPhone camera run, AI verification result, or saved record. Every `ui-fixture-*` capture visibly says `Development fixture · no camera or record`.

## Observed results

| Check | Result |
| --- | --- |
| Hold fixture, 8.4 seconds elapsed in a 20-second round | `00:12` remaining, rather than elapsed stopwatch text |
| Cue fixture, 0.2 seconds elapsed | `00:20` and `Sit!` |
| Ready fixture | `Ready…`, `3`, and Cancel remain visible |
| Recording control | `Stop recording` text and accessible button name |
| 390 × 844 viewport | No horizontal overflow; recording button x=24, y=772, width=342, height=56, fully visible |
| 320 × 700 viewport | No horizontal overflow; recording button x=24, y=628, width=272, height=56, fully visible |
| Instructions | Existing illustration/layout preserved; instructions explain countdown and Stop recording |
| Personal best | No Personal best card or recent-record list on the observed instructions/camera screens |
| Actual web camera route | Sit/Down remain on the camera screen; explicit phone-only fallback and disabled Start round |
| Shared real-capture source | `LongestHoldCameraScreen.tsx` and `SoloCameraScreen.tsx` both use Stop recording; their real paths still call `round.finish()` |

The remaining `End round` in `GameSessionScreen.tsx` belongs to its non-recording preview flow; it is not the actual camera control.

## Evidence

- [390px recording fixture](ui-fixture-holding-390.png)
- [320px recording fixture](ui-fixture-holding-320.png)
- [Ready fixture](ui-fixture-ready-390.png)
- [Sit cue fixture](ui-fixture-sit-390.png)
- [Current instructions](instructions-current-390.png)
- [Actual web camera selection/fallback](camera-selection-web-390.png)
- [Cua native-window capture](countdown-cua-window.png)
- [Raw rendering observations](ui-observations.json)

## Method and limits

Cua Driver 0.38.0 controlled an isolated Chrome window in background mode. Its semantic page state and native screenshot independently showed `00:12`, `Recording. Time remaining`, and `Stop recording`. The requested 508-pixel native window width was clamped to 879 pixels, so Cua could not produce the exact mobile viewports. A separate task-owned headless Chrome, using the existing CDP capture helper, supplied the exact 390px/320px captures above. These are actual current app components served by Metro on port 8082.

The fixture does not execute a recording or a progressing timer. Runtime countdown boundaries and stopping behavior require the existing controller tests and physical-device capture checks. The web accessibility tree exposed the clock label but did not emit an `aria-valuetext` for the generic React Native View; native screen-reader behavior was not tested here. No native-video, AI-quality, score, or storage success is inferred from these screenshots.

The Cua session and task-owned headless browser were closed after checking. Existing Metro/iPhone servers were left running. No commit, push, merge, or deployment was performed.
