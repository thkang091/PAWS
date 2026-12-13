# 기존 강아지 사각형 추적 복구

2026-11-11 (America/Chicago).

직전 변경은 자세 이벤트에서 감지 문구만 표시했다. 기존 사각형 객체 추적기와 프레이밍 오버레이가 새 카메라 화면에 연결되지 않은 상태였으므로, 이를 기존 필터 복구라고 설명한 것은 잘못이었다. 이 수정이 해당 준비 화면 변경을 대체한다.

## 실제 연결

준비 화면 → `SoloCameraSurface.pawsTrackingEnabled` → 기존 iOS `PawsObjectTracker`의 강아지 인식·추적 → `onPawsTrackingUpdate` → 기존 `projectSoloTrackingEvent` → 기존 `createSoloFramingGuide` → `SoloFramingReticle`.

- 실제 객체 박스 좌표를 화면 비율에 맞춰 표시한다. 고정된 사각형을 감지 성공으로 취급하지 않는다.
- 기존 Distance / Visibility / Position, 중앙 안내, 재중앙 정렬 버튼을 재사용한다.
- Sit/Down 또는 trick 선택은 박스를 초기화하지 않는다. 추적 상실·카메라 변경·화면 이탈 때는 기존 초기화·만료 규칙을 따른다.
- 목표 영역의 다각형과 구분하도록 추적 박스에 작은 `Dog` 라벨을 넣었다.
- 문구 전용 `soloDogPresence` 연결 및 코드는 제거했다.

기존 네이티브 객체 추적과 자세 추출은 동시 활성화할 수 없다. 준비 화면에서는 객체 추적을 활성화하고, 녹화나 목표 영역 스캔을 요청하면 객체 추적을 끄고 자세 스트림으로 전환한다. 네이티브 시각 기준 이후의 새 프레임을 받은 뒤에만 녹화한다. 강아지가 없는 `unknown` 프레임도 스트림 준비 확인에는 유효하다. 취소·시간 초과·오래된 이벤트는 녹화를 시작하지 못한다. 종료 후 준비 상태로 돌아오면 객체 추적을 다시 켠다.

기존 네이티브 API로 연결했으며 새 네이티브 빌드는 만들지 않았다. 20초 라운드 완료 및 Stop recording 취소 동작은 유지했다.

## 검수

- TypeScript: PASS.
- 관련 회귀: **7 suites / 138 tests PASS**. 프레이밍·좌표 변환, 목표 좌표, 스트림 전환, 취소, 20초 완료·제출·저장 경로.
- 렌더링: **11 checks PASS**. 네 게임 × 390/320px의 실제 앱 개발 fixture, Sit/Down 전환 시 박스 위치 유지, searching/lost/unavailable에서는 감지 성공 박스 없음.
- 기존 Game main 및 동결된 판정·저장·추출기: 12파일 SHA-256 일치.
- 기존 iPhone 서버: HTTPS manifest와 실제 JavaScript bundle HTTP 200. 새 박스·재중앙 정렬·전환 코드 포함 확인.

**실제 iPhone에서 강아지를 따라 움직이는 박스나 카메라 출력 전환은 이 PC에서 실측하지 못했다.** 아래 스크린샷은 렌더링 fixture이며 실제 강아지 인식 성공 증거가 아니다. 네이티브 AI 모델·기존 판정 기준은 변경하지 않았다.

## 변경 파일

- `src/features/game/flow/LongestHoldCameraScreen.tsx`, `SoloVerifiedCameraScreen.tsx`: 기존 추적 입력과 박스·안내 연결.
- `src/features/game/flow/useSoloFramingGuide.ts`, `SoloFramingOverlay.tsx`: 기존 상태·좌표 처리 재사용, 안내와 재중앙 정렬.
- `src/features/game/flow/SoloCameraSurface.tsx`, `soloCameraPreparation.ts`: 준비 추적과 녹화 분석의 전환.
- `src/__tests__/soloCameraPreparation.test.ts`: 새 전환·취소 회귀.
- `app/game/hold-dev.tsx`, `app/game/solo-dev.tsx`: 명시적 렌더링 fixture.

## 자료

- [박스 복구 화면](longest-sit-tracking-390.png), [목표 영역과 함께 표시](spot-sprint-tracking-320.png)
- [회귀 결과](regression.json), [화면 결과](ui-report.json), [소스 보존](source-invariants.json), [iPhone 서버 확인](development-server.json)

앱을 완전히 종료하고 기존 서버 QR을 다시 열면 수정된 코드를 받는다. commit·push·merge·배포는 하지 않았다.
