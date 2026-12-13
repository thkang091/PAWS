# Solo play flow — 2026-11-13

네 개의 실제 Singleplayer 흐름을 AI 판정과 분리해 연결했다. 별도 HTML 시안은 만들지 않았다.

게임 규칙 → 카메라/규칙 선택/강아지 추적 박스 → Ready → 20초 플레이 → 실제 영상 확인 → 플레이 기록 저장 → 내역에서 재열기.

## 게임별 동작

| 게임 | 카메라 준비 | 진행 | 저장한 설정 |
|---|---|---|---|
| Longest Sit / Down | Sit 또는 Down 선택 | Ready… → Sit!/Down! → 20초 카운트다운 | 선택 자세, 시작 시점, 영상 |
| Random Trick Combo | Sit·Down·Stand에서 3개 순서 지정, 각 칸 다시 선택 가능 | Ready… → Go! → 선택 순서 계속 표시 | 3개 동작 순서, 시작 시점, 영상 |
| Spot Sprint | 매트 탭, 테두리 스캔 또는 수동 조절, 네 모서리 잠금 | Ready… → Go! → 목표 테두리 유지 | 목표 좌표·실제 카메라 크기, 시작 시점, 영상 |
| Red Light, Green Light | 도착 영역 지정·잠금 | Ready… → Go! → 초록 3초/빨강 2초 반복 | 도착 영역, 시작 시점, 영상 |

모든 게임은 20초를 완료해야 리뷰로 이동한다. Stop recording은 중단 후 규칙/준비 화면으로 돌아가며, 늦게 도착한 녹화 파일도 버린다. Ready 사전 촬영과 파일 마무리 구간 때문에 전체 동영상 길이는 20초보다 길다. 저장된 roundDurationMs는 동일하게 20,000이다.

Combo는 시간 경과로 동작을 성공 처리하거나 다음 동작으로 자동 진입하지 않는다. Hold/Spot/RGL도 자세·영역 진입·반칙을 판정하지 않는다. 프레이밍용 강아지 사각형 인식/추적은 계속 사용하지만 점수와 연결하지 않는다.

## 기록과 AI 경계

- 저장 버튼은 실제 재생 가능한 영상 길이가 시작 시점 이후 20초를 포함하는지 확인한다.
- 원본 카메라 캐시를 앱의 문서 저장소로 복사하고 사용자·강아지별 메타데이터를 저장한다. 앱 재실행 후 동일한 프로필로 내역을 열 수 있도록 구현했다.
- `verificationStatus: unverified`, `scoreMs: null`, `localOnly: true`. 20초 촬영을 20초 유지 점수로 바꾸지 않는다.
- 기록 ID 중복 저장, 계정 변경, 복사 실패, 저장 실패, 불완전 영상, 경로 변조를 검사한다. 쓰기 실패 시 복사한 파일을 정리하고 리뷰의 원본은 재시도할 수 있게 둔다.
- 기존 AI 추출기·판정기·검증 점수 저장소는 보존했다. 현재 Solo 카메라와 공통 리뷰에서는 실행하지 않는다. 나중에 영상·설정·cue 시간을 입력으로 연결할 수 있다.
- 업로드, 점수, PB, 보상은 이 흐름에서 생성하지 않는다.

## 디자인 방향

1. 제품: 보호자와 강아지가 짧은 라운드를 연습하고 영상을 남긴다.
2. 성격: 기존 PAWS의 차분하고 친근한 인상.
3. 소재: 기존 손그림, 밝은 바탕, 버터색 버튼, 카메라 영상.
4. 주요 순간: 설정 선택 → 명확한 시작 신호 → 간단한 영상 저장.
5. 특징: 실제 영상이 중심이고, 하단 조작은 엄지로 접근하기 쉽게 유지한다.

새 대형 장식·소개 패널·가짜 성공 배지는 추가하지 않았다. 기존 Game main 및 공통 디자인 토큰 6개는 원본 SHA-256과 일치한다.

## 검수 결과

- TypeScript 검사 통과.
- 자동 테스트 8개 suite / 201개 통과. 저장·완료·중단·재진입, 타깃 좌표, 프레이밍, 신호 주기를 확인했다.
- 네이티브 카메라 소스 계약 18개 검사 및 expo-camera 패치 11개 파일의 깨끗한 원본 재적용 통과.
- 실제 앱 컴포넌트와 라우트를 390×844, 320×667에서 렌더링하여 34개 상태/진입 항목 확인. 버튼 가림, 가로 넘침, 선택 상태, 미검증 표시를 검사했다.
- Cua Driver에 PAWS 창/브라우저 승인 연결이 없어 기존의 분리된 로컬 headless 검수 브라우저를 사용했다. 사용자 브라우저는 조작하지 않았다.
- 실제 카메라가 없는 PC에서 카메라/저장 결과 화면은 **Development fixture** 표시가 있는 실제 앱 컴포넌트로 검수했다. 박스·영상 placeholder는 명시된 테스트 입력이며 실제 강아지 인식이나 저장 영상으로 주장하지 않는다.
- 통합 테스트의 카메라·시계·파일·저장 어댑터는 모의 구현이다. iPhone 광학 초점, 촬영 중 박스, 실제 영상 재생과 앱 재실행 뒤 문서 파일 보존은 실기 검수가 남아 있다.

[자동 테스트](automated-tests.json) · [카메라 UI](camera-ui-report.json) · [규칙/기록 UI](records-ui-report.json) · [네이티브 소스](native-capture-audit.json) · [Game main 보존](game-main-preserved.json)

## 실제 앱 렌더링

| 화면 | 390px | 320px |
|---|---|---|
| Hold 규칙 | [보기](longest-sit-rules-390.png) | [보기](longest-sit-rules-320.png) |
| Sit/Down 선택 | [보기](longest-sit-setup-390.png) | [보기](longest-sit-setup-320.png) |
| Combo 순서 선택 | [보기](trick-combo-setup-390.png) | [보기](trick-combo-setup-320.png) |
| Spot 목표 잠금 | [보기](spot-sprint-setup-390.png) | [보기](spot-sprint-setup-320.png) |
| Red/Green 진행 | [보기](red-light-green-light-playing-390.png) | [보기](red-light-green-light-playing-320.png) |
| 기록 화면 | [보기](trick-combo-record-390.png) | [스크롤 상세](spot-sprint-record-details-320.png) |
| 기록 내역 진입 | [보기](play-history-390.png) | — |

## 주요 변경 파일

- `src/features/game/flow/LongestHoldCameraScreen.tsx`, `SoloVerifiedCameraScreen.tsx`: 판정 없이 설정·시작·20초 촬영, 추적 박스 유지.
- `SoloCameraSurface.tsx`, `.web.tsx`, `patches/expo-camera+56.0.8.patch`: 녹화 시계·영상 방향·촬영 중 박스 추적을 자세 판정과 분리.
- `SoloReviewScreen.tsx`, `SoloPlayReviewScreen.tsx`, `SoloPlayVideo.tsx`: 실제 영상 확인 및 저장.
- `soloPlayRecords.ts`: 기기 내 영구 영상 복사와 계정·강아지별 미검증 기록.
- `SoloPlayHistoryScreen.tsx`, `SoloPlaySettings.tsx`, `app/game/history.tsx`, `app/game/play-record.tsx`: 내역·기록 재열기.
- `SoloScreens.tsx`, `gameFlow.ts`, `GameFlowUI.tsx`, `SoloTargetSelector.tsx`: 규칙·문구·내역 진입·타깃 조작 정리.
- `app/game/play-record-dev.tsx`: 저장하지 않는 명시적 개발용 레이아웃 검수 경로.
- `src/__tests__/soloPlayRecords.test.ts`, `soloPlayIntegration.test.ts`: 새 저장/연결 검수.
- `app.json`: 내부 개발 빌드 번호 9.

commit, push, merge, App Store 제출, 프로덕션/OTA 배포는 하지 않았다. 승인된 기존 프로젝트에서 내부 개발 빌드만 생성했다.
