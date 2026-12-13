> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Longest Sit / Down 구현 인계 — 2026-11-10

Longest Sit / Down의 선택 → 실제 촬영 → 영상 재검증 → 기기 내 기록 경로를 추가했다. 기존 **20초 제한**을 유지한다. 사용자 수정 요청에 따라 Sit/Down은 **Set up camera 이후 카메라 설정 화면에서만 선택**하고, 소개·준비 페이지의 원래 구성을 유지한다. Personal best와 최근 기록 표시는 제외했다. 업로드, 서버 기록, 코인 지급은 연결하지 않았다.

**현재 단계는 실기기 검증 전 구현이다.** EAS 내부 테스트용 **iOS 빌드 6**이 성공했고 실제 IPA에서 자세 인식 모듈과 카메라 확장 기능을 확인했다. 자세 검증에는 iOS 17+가 필요하다. 실제 카메라 녹화·실견 자세 판정·저장 실사용은 아직 확인하지 못했다. 실견 검증 데이터는 **0건**이며, 컴파일·설치 파일·JS 테스트와 화면 캡처가 native 정확도를 증명하지는 않는다.

## 동작과 기록 규칙

1. 소개·준비 페이지의 Set up camera를 누른 뒤 카메라 설정 화면에서 Sit/Down을 선택한다. 소개 페이지에는 자세 선택이나 Personal best를 표시하지 않는다.
2. 녹화를 먼저 시작하고 native 녹화 시작 콜백을 받은 뒤 3초 Ready 카운트다운을 진행한다. cue 시점의 native 녹화 시계를 읽은 뒤 Sit!/Down! 신호와 화면 stopwatch를 시작한다. 시계 호출 왕복이 500ms를 넘거나 타이밍이 유효하지 않으면 중단한다.
3. **화면 stopwatch와 저장 점수는 다르다.** 최종 검증의 시작 경계는 `cueVideoMs + 250ms + clock RTT`이다. 이 보수적 경계 이후 최소 600ms 연속으로 선택 자세가 관찰된 첫 구간의 첫 프레임부터 시간을 계산한다. 신호부터 자세를 취하기 전까지의 대기 시간은 기록에 포함하지 않는다.
4. 사용자가 End round를 누르거나 cue 후 20초가 되면 촬영을 종료한다. 예상하지 못한 native 녹화 종료는 완료로 처리하지 않는다. 뒤로 가기·백그라운드·카메라 단절·계정/강아지 변경은 진행 중 작업을 무효화한다.
5. 리뷰에서 실제 영상을 재생하고 Submit하면 로컬 영상 전체를 목표 **8fps**로 다시 읽는다. 실제 디코딩 PTS와 원시 관절 좌표를 사용하며, live estimate를 저장 점수로 쓰지 않는다. 검증의 종료 경계는 `min(videoDurationMs, cueVideoMs + elapsedSeconds × 1000)`이다.
6. 자세 이탈이 최소 300ms 연속 관찰되면 이탈 직전 마지막 목표 자세 프레임에서 기록을 끝낸다. 확인된 유지 중 가림·불명확한 자세·프레임 간격 누락·짧고 불확실한 이탈은 `unclear`이며 기록을 저장하지 않는다. 선택 자세가 확인되지 않으면 `not_performed`이다.
7. 사용자 종료 또는 20초 상한까지 자세가 명확히 유지되고 영상 말단 증거가 충분하면 `verified`와 `capped: true`로 **관측한 최소 유지 시간**을 저장한다. 종료 원인은 `recording_ended` 또는 `cap_reached`로 구분한다. 실제 자세가 언제까지 유지됐는지 추정하지 않는다. 결과의 `At least` 표시는 이 하한 의미이며, 0.1초 표시는 올림 없이 내림 처리한다.

cue의 250ms 여유와 RTT는 보수적 배제 구간이며 밀리초 정확도 보장이 아니다. native 녹화 시작 delegate 콜백도 첫 인코딩 프레임의 시각과 같다고 가정하지 않는다. live 프레임 PTS와 저장 파일의 시작 기준은 별개다.

## Native 자세 판정과 지원 범위

`PawsPoseModule`은 Apple Vision의 animal body pose와 dog recognition을 사용한다. 정확히 한 강아지의 관절 증거를 받아 측면 관절 높이·각도·몸통 비율로 Sit/Down/other/unknown을 분류한다. 이 geometry classifier는 **훈련되거나 실견으로 교정된 행동 인식 모델이 아니다.** 체형·털·가림·시점별 정확도는 미측정이다. `tailBottom`은 꼬리 뿌리, `tailTop`은 끝으로 사용한다.

- `isHoldAvailable()`와 patched camera의 `pawsPoseVersion === 1`을 함께 요구한다. Android·web·지원되지 않는 native 빌드는 Start round를 막고 실제 지원 불가 안내를 표시한다.
- `extractHoldFromVideo({ videoUri, targetFps: 8 })`는 `version: 1`, `source: apple-vision-animal-pose-v1`, 영상 길이, sampling interval, 원시 프레임을 반환한다. 프레임에는 실제 PTS, 영상 크기, 동물 수, pose/unknown, 좌측 상단 기준 정규화 관절 좌표와 confidence가 들어간다.
- 누락·저신뢰·다중 동물 프레임도 unknown 증거로 남긴다. 최대 180초 로컬 파일, 120초 분석 deadline, 완전한 디코딩 완료를 요구한다. 분석 실패를 성공 결과로 대체하지 않는다.
- expo-camera patch는 opt-in live pose 이벤트, 녹화 시작 이벤트, 녹화 시계 조회를 추가한다. native 등록 파일과 patch가 포함된 **새 iOS 개발 빌드**가 필요하다. JS reload만으로 native 기능이 생기지 않는다.

공식 API 근거: [VNDetectAnimalBodyPoseRequest](https://developer.apple.com/documentation/vision/vndetectanimalbodyposerequest)는 iOS 17+ API다. Apple의 [animal body pose 예제](https://developer.apple.com/documentation/vision/detecting-animal-body-poses-with-vision)는 실제 iOS/iPadOS 17+ 기기를 요구한다. [AVCaptureFileOutput.recordedDuration](https://developer.apple.com/documentation/avfoundation/avcapturefileoutput/recordedduration)는 현재 출력 파일에 기록된 시간을 반환한다. 이 문서들은 API 용도와 지원 범위를 뒷받침하며, PAWS classifier 정확도를 검증한 자료는 아니다.

## 저장과 오류 처리

AsyncStorage를 계정/강아지별로 분리하고 Sit/Down 기록을 저장한다. 내부 최고 기록 집계는 유지하지만 Personal best 카드와 최근 기록 목록은 현재 UI에서 제외했다. 완료한 라운드의 결과와 저장 상태만 표시한다. 결과에는 `On-device posture check`와 `On this device`를 명시한다.

새 기록은 native source/version과 유효 타임라인을 만족한 verifier의 원본 verified 객체만 받는다. 복제·직렬화한 result를 새 저장 입력으로 인정하지 않는다. 녹화 당시 user/dog snapshot, 현재 로그인·강아지 소유자, recording ID, 화면 focus/generation을 확인하고 실제 쓰기 직전에도 취소 가드를 검사한다. 계정 전환·늦은 비동기 응답이 다른 강아지의 기록 UI를 갱신하지 않도록 막는다.

저장 성공을 기다린 뒤에만 saved 상태를 표시한다. 실패하면 같은 원본 검증 결과로 저장을 재시도할 수 있다. recording ID 중복은 같은 결과일 때 idempotent 반환하고, 다른 결과로 덮어쓰지 않는다. 손상되거나 지원하지 않는 기존 저장 내용은 오류로 남겨 보존한다. 이미 시작한 AsyncStorage 쓰기를 취소할 수는 없으며, 완료 후 화면 갱신은 stale guard로 차단한다. 이 가드는 앱 내부 무결성 보호이며 서버 인증이나 기기 변조 방지 보장은 아니다.

## 변경 파일 그룹

| 그룹 | 파일 | 역할 |
| --- | --- | --- |
| 전용 화면 | `src/features/game/flow/LongestHoldCameraScreen.tsx`, `LongestHoldReviewScreen.tsx` | 카메라 내 자세 선택, 실촬영 UI, 실제 영상 재검증과 저장 결과 |
| 상태·규칙·저장 | 같은 폴더의 `longestHoldCapture.ts`, `longestHoldLive.ts`, `longestHoldVerification.ts`, `longestHoldRecords.ts`, `longestHoldPresentation.ts` | 촬영 lifecycle, live estimate, 최종 판정, 기기 내 기록과 표시 |
| 기존 흐름 연결 | `SoloScreens.tsx`, `SoloCameraScreen.tsx`, `SoloReviewScreen.tsx`, `GameReviewScreens.tsx`, `GameFlowUI.tsx`, `gameFlow.ts`, `soloRecording.ts` | longest-sit 전용 분기와 metadata, 도움말·기록 경로 |
| 카메라 공통 연결 | `SoloCameraSurface.tsx`, `SoloCameraSurface.web.tsx`, `soloCameraStyles.ts` | opt-in native 이벤트/시계, 웹 지원 불가, 기존 스타일 추출 |
| Native 모듈 | `modules/paws-pose/index.ts`, `ios/HoldPoseExtractor.swift`, `ios/PawsPoseModule.swift`, `ios/PoseKeypoints.swift`, `ios/CoreMLPoseExtractor.swift`, `expo-module.config.json`, `ios/PawsPose.podspec` | 원시 관절·영상 증거 계약, Vision 추출과 native 등록 |
| 카메라 patch | `patches/expo-camera+56.0.8.patch` | live pose/recording callback/clock 확장 |
| 테스트·개발 화면 | `src/__tests__/longestHoldCapture.test.ts`, `longestHoldLive.test.ts`, `longestHoldVerification.test.ts`, `longestHoldRecords.test.ts`; `app/game/hold-dev.tsx` | 상태·증거·저장 테스트 및 저장 불가 개발용 UI fixture |

공통 촬영 lifecycle과 raw pose 계약은 이후 다른 게임에도 사용할 수 있다. 이번에는 나머지 Solo 게임의 개별 규칙/리뷰 흐름을 확장하지 않았다. 기존 Game main 6파일은 작업 전후 SHA256이 모두 같고, 추출한 공통 `soloCameraStyles`의 스타일 블록도 기존 블록과 동일함을 확인했다.

## 확인된 검증과 남은 검증

| 검사 | 결과 |
| --- | --- |
| 관련 자동 테스트 | **7 suites / 135 tests PASS**, 10.469초 |
| `npm run typecheck` | **PASS** |
| `npx expo export --platform ios --output-dir .expo/longest-hold-ios-export` | **PASS**, 5,968 modules, Hermes `.hbc` 생성 |
| EAS physical-device development build 6 | **FINISHED**, 실제 Swift/native 컴파일 완료, App Store 제출 없음 |
| 빌드 6 IPA 검사 | **PASS**, 바이너리 18개·필수 `@rpath` 67개, native 기능 marker와 기존 등록 기기 1개 확인 |
| 실제 웹 설정→Down→카메라 지원 불가→돌아오기 | 선택 유지, Start disabled 확인 |
| 390/360px 렌더링 | 가로 넘침·CTA 잘림 없음; 설명 스크롤 가능 |
| 기존 Game main | 6파일 SHA 동일; 현재 실제 화면 캡처 보존 |

**iOS export는 JS 번들 검사이며, 이후 EAS 빌드 6에서 Swift/native 컴파일도 성공했다.** 실제 iOS 17+ 기기에서 권한, 촬영과 pose 병행 성능, 방향·미러링, cue와 영상 시계 오차, 자세/가림/체형 판정, 중단·재시도, 리뷰 재생, 실제 user/dog 저장과 재진입은 여전히 확인해야 한다. 확인된 실제 native 성공 기록이나 실견 평가 영상은 아직 없다.

Cua Driver로 실제 앱 흐름을 검수했다. 이 호스트의 background DevTools/최소창폭 제한 때문에 정확한 390/360 캡처만 별도 headless Chrome으로 보완했다. 기존 Care의 native-map eager web import 오류를 우회한 임시 Metro resolver/throw shim은 검수 후 제거했고, QA 소유 8082 서버와 브라우저도 종료했다. 기존 서버는 유지했다. 상세 한계와 증거는 [QA 문서](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/QA.md)에 있다.

## 실제 렌더링 자료

아래 초기 설정 캡처에는 이후 제거한 자세 선택과 Personal best가 포함되어 있다. 현재 UI는 위 수정 기준을 따른다. Ready 및 촬영 중 화면 구성은 그대로 유지했다.

- [실제 Sit 설정 — 390px](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/setup-sit-390.png)
- [실제 Down 설정 — 390px](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/setup-down-390.png) · [360px](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/setup-down-360.png)
- [실제 웹 지원 불가](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/camera-unsupported-390.png)
- [개발용 Ready](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-ready-390.png) · [Sit cue](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-sit-390.png) · [Down cue](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-down-390.png)
- [개발용 holding — 390px](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-holding-390.png) · [360px](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-holding-360.png)
- [기존 Game main 현재 화면](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/game-main-current-390.png) · [6파일 SHA 비교](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/game-main-sha256.json)

`dev-*` 이미지는 실제 컴포넌트의 **Development fixture · no camera or record** 상태다. 시각 검수용이며 촬영·판정·저장을 실행하지 않는다. 성공 결과 화면이나 개인 기록을 만들어 캡처하지 않았다.

사용자 승인으로 기존 Expo/EAS 프로젝트에 내부 테스트용 iOS 빌드 6을 생성했다. commit, push, merge, App Store 제출은 하지 않았다.
