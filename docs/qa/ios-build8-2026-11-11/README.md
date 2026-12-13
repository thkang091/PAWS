# iOS 개발 빌드 8: 실제 카메라 초점 적용

작업 시작: 2026-11-11 (America/Chicago).

**빌드 8 완료: 2026-11-12 00:03 America/Chicago.**
[내부 개발 빌드 설치](https://expo.dev/accounts/tminjae1124/projects/paws/builds/9b3adf05-2fb2-4fd5-9f2f-b95b894a9ea1).
[설치 QR](install-qr.png)로 기존 PAWS 위에 설치한 뒤 [서버 연결 QR](server-qr.png)을 연다.

실제 IPA(39,850,239 bytes)는 빌드 8, iPhone arm64, 개발 런처, 18개 바이너리·67개 필수 framework 참조 검사를 통과했다. 기존 등록 기기 1대를 유지하며 새 `pawsFocusVersion`·`getPawsFocusStatus`를 포함한 필수 네이티브 12항목이 모두 포함됐다. EAS의 Swift 컴파일 로그에 `CameraSessionManager.swift` 컴파일이 확인됐고 컴파일 오류는 없었다. 이는 실제 원거리 선명도 확인과는 별개다.

사용자는 iPhone 기본 카메라 1× 동영상에서는 먼 장면이 선명하지만 PAWS에서는 가까운 장면만 선명하다고 확인했다.

## 수정 근거

Expo Camera 56.0.8의 JS `autofocus="off"`는 네이티브 연속 초점으로 정상 변환된다. 그러나 CameraView의 기본 속성이 이미 연속 초점이면 prop setter가 생략되고, 실제 AVCaptureDeviceInput을 설치하는 `addDevice()`도 초점 설정을 적용하지 않는다. 따라서 요청 속성과 실제 장치 상태가 달라도 초기화 시 교정하지 않는 경로가 존재한다. 이전 JS 변경만으로 이를 해결했다고 볼 수 없다.

패치에서 실제 장치 입력 설치, 세션 활성화·복구, 백그라운드 복귀 시 요청된 초점 모드를 다시 적용한다. 기존 `setFocusMode()`의 장치 지원 확인, 실제 모드 비교, `lockForConfiguration()`을 그대로 사용한다. 렌즈, 줌, 해상도, 초점 거리 제한을 추정해 바꾸지 않았다.

`pawsFocusVersion=1`과 읽기 전용 `getPawsFocusStatus()`도 추가했다. 개발 앱은 카메라 준비 후 30초 동안 실제 초점 모드, 초점 조정 여부, 렌즈 위치 변화를 제한적으로 로그에 남긴다. 프레임·영상·개인 식별자는 포함하지 않는다. 렌즈 위치 숫자는 실제 거리 단위가 아니며, 연속 초점 상태만으로 광학적 선명도를 보증할 수 없다. [Apple 연속 초점 설명](https://developer.apple.com/documentation/avfoundation/avcapturedevice/focusmode-swift.enum/continuousautofocus), [초점 조정 상태](https://developer.apple.com/documentation/avfoundation/avcapturedevice/isadjustingfocus).

## 변경 범위

- `patches/expo-camera+56.0.8.patch`: 네이티브 초기화·복귀 경로, 진단 getter, JS wrapper·타입.
- `src/features/game/flow/SoloCameraSurface.tsx`: 기존 연속 초점 설정 유지, 새 빌드에서만 개발용 장치 상태 확인.
- `app.json`: iOS 내부 개발 빌드 번호 8.

추적 박스, 라벨·문구 정리, 20초 완료 및 중간 Stop 취소 규칙은 유지한다. 자세 판정·점수·기록 저장 로직은 수정하지 않았다.

## 실기기 확인 절차

1. 빌드 8을 기존 PAWS 위에 설치한다. 앱 삭제는 필요 없다.
2. 기존 서버 QR로 연결하고 Set up camera를 연다.
3. 같은 위치에서 가까운 글자·물체와 멀리 있는 대비가 뚜렷한 물체를 번갈아 비춘다. 기본 카메라 1× 동영상과 비교한다.
4. 앱을 나갔다 돌아오고, 카메라를 닫았다 다시 연 뒤에도 원거리 초점이 맞는지 확인한다.
5. 녹화를 시작한 뒤에도 확인하고, Stop recording으로 중단하면 준비 화면으로 돌아오는지 확인한다.

코드·빌드 검수와 실제 광학적 선명도 검수는 구분한다. 원거리 선명도는 iPhone에서 아직 실측하지 않았으며, 실제 장치 상태 로그와 사용자 확인이 필요하다.

## 사전 검수

- 전체 TypeScript 검사 PASS.
- 깨끗한 Expo Camera 56.0.8 기준에 패치를 재적용한 11파일이 현재 설치 소스와 일치.
- 촬영·카메라 준비·완료 조건 회귀 3개 모음 / 56개 테스트 PASS: `longestHoldCapture.test.ts`, `soloCameraPreparation.test.ts`, `soloRoundCompletion.test.ts`.
- 업로드 아카이브 959파일, 필수 소스 38파일 일치. 환경 파일·인증서·로그·비공개 검증 영상 포함 없음.
- 기존 Game main 6파일, 동결된 자세 판정·저장·추출기 6파일의 해시 일치.
- iPhone HTTPS 매니페스트 및 실제 JS bundle 응답 200, 새 초점 진단 코드 포함 확인.

진행·결과 자료: [업로드 소스 검수](archive-inspection.json), [기존 소스 보존](source-invariants.json), [빌드 결과](build-result.json), [설치 파일 검수](ipa-audit.json), [개발 서버](development-server.json), [QR 검수](qr-verification.json).

commit·push·merge·앱스토어 제출·프로덕션 배포는 하지 않았다. 기존에 승인된 Expo/EAS 프로젝트의 내부 개발 빌드만 생성했다.
