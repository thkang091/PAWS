# Longest Sit — 20초 앉기 편집 영상 테스트

결과: **실제 검증 서버에서 20.00초 / 20초, `verified`**. 사전에 정한 높은 점수 기준인 19–20초를 충족했다. API 호출은 1회이며 프롬프트·게임 규칙·임계값을 변경하지 않았다.

## 영상 구성

- 원본: 기존 정면 손촬영 진단 영상의 2.000–4.500초. [원 출처의 해당 시작점](https://www.youtube.com/watch?v=pdqJVH5QIds&t=133).
- 같은 2.5초 구간을 8번 반복해 20.000초, 600프레임, 30 FPS, 480×360으로 구성했다. 고유한 장면은 2.5초이며 반복 연결 지점은 7개이다.
- 앉기 구간과 컷 직전·직후를 시각적으로 확인했다. 크롭, 안정화, 느리게 재생, 정지 화면, AI 생성 프레임, 프레임 보간은 없다. 무음 H.264 CRF18 재인코딩이다.
- 파일: `.hold-validation-media/sit-montage-v1/sit-loop-20s.mp4`, 1,792,998바이트.
- SHA-256: `708cefd892abba4851a4bb1175620e75be892ffca6444906cb0b5113d63e13ef`.
- 편집 내역·해시·사전 기대 결과는 API 호출 전에 `fixture.json`, `build-audit.json`, `pre-inference-expectation.json`으로 고정했다. 원본 자료와 이전 평가 결과는 변경하지 않았다.

## 실제 검증 경로와 결과

새 검증용 익명 계정/강아지 → 실제 JWT 인증 → 강아지 소유권 검사 → multipart 영상 업로드 → 배포된 `verify-solo-video` → Gemini → 공통 Longest Sit 규칙 → 앱의 응답 검증 및 동일 점수 재계산을 실행했다. 실제 iPhone 촬영·화면 조작을 수행한 테스트는 아니다.

| 항목 | 실제 결과 |
| --- | --- |
| HTTP | 200 |
| 모델 | `gemini-4-hydrogen` |
| 프롬프트 / 규칙 | `dog-video-v2` / `solo-gemini-v1` |
| 게임 설정 | `longest-sit`, `sit`, cue 0 ms, 20,000 ms |
| API 관찰 | 0–20,000 ms 전체: 동일한 강아지 1마리, `sit`, `stationary`, 카메라는 `moving` |
| 점수 | **20,000 ms** |
| 판정 | `verified`, `cap_reached`, `capped: true` |
| 시간 구간 | 0–20,000 ms |
| 시간 불확실성 | 125 ms — 모델/규칙의 추정치이며 독립적으로 입증된 시간 정확도는 아님 |
| 전체 요청 / 서버 분석 | 12.162초 / 11.883초 |
| 앱 응답 검사 | 수락; 서버 점수와 공통 규칙의 재계산 결과가 정확히 일치 |

`capped: true`는 라운드 끝까지 관찰한 최소 유지 시간이라는 뜻이다. 영상 처음부터 끝까지 같은 자세의 구간이므로 내부 자세 전환 경계의 불확실성 차감이 없었다.

Gemini는 2.5초마다 카메라 장면이 반복된다는 사실도 응답에 명시했다. **현재 경로는 이 편집 입력에도 20초를 부여한다.** 따라서 이번 결과는 높은 점수를 생성하는 API·게임 규칙 연결을 확인한 것이며, 실제 강아지가 연속 20초 앉아 있었다는 증거나 편집 영상 차단 테스트 통과를 의미하지 않는다.

## 자료와 재현

- `review.html`: 입력 영상·점수·구간별 실제 근거를 함께 보는 독립 실행형 로컬 페이지.
- `montage-contact-sheet.jpg`: 시작/중간/반복 컷/마지막 프레임 검토.
- `live-run-1/response.raw.json`: 실제 서버 원문 응답.
- `live-run-1/client-replay.json`: 실제 앱 파서와 공통 규칙으로 재검증한 결과.
- `live-run-1/high-score-check.json`: 사전에 고정한 점수 기준과 실제 결과 비교.
- `ffmpeg-decode-check.log`: 전체 영상 디코딩 및 20초/600프레임 확인.

영상 생성: `python -X utf8 scripts/hold-validation/build-sit-montage.py` (기존 고정 파일 덮어쓰기 거부).

실제 호출은 다음 명령으로 수행했다. 감사 파일이 이미 있으므로 같은 출력 폴더로 재실행할 수 없다. 재검증만 할 때는 네트워크를 사용하지 않는 replay 명령을 사용한다.

```powershell
node scripts/hold-validation/smoke-solo-video.mjs --execute --fixture docs/qa/solo-sit-montage-2026-11-14/fixture.json --out docs/qa/solo-sit-montage-2026-11-14/live-run-1
node scripts/hold-validation/replay-solo-video.mjs --out docs/qa/solo-sit-montage-2026-11-14/live-run-1
python -X utf8 scripts/hold-validation/render-sit-montage-review.py
```

이번 테스트 계정은 검증 후 전체 로그아웃했다. 임시 계정/강아지 삭제는 이전 Supabase 도구의 별도 삭제 확인 요구에 따라 실행하지 않았고, 정확한 식별자를 포함한 정리 기록을 남겼다. 실제 사용자 계정이나 점수 기록은 변경하지 않았다. 영상과 페이지는 사용자 요청에 따른 비공개 평가 자료이며 공개 배포하지 않았다.
