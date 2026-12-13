# Singleplayer 제출 → 게임 메인 → 결과 흐름

2026-11-14. 기존 네 가지 Solo 게임의 촬영·20초 라운드·게임별 판정 규칙을 유지하고 제출 이후 흐름을 변경했다.

## 실제 동작

1. **Review your round → Submit**: 현재 화면에서 영상 준비·업로드 상태를 표시한다.
2. 업로드 완료 진행 이벤트(또는 검증 응답 수신)를 확인하면 같은 화면에서 **Your result is sent!**를 표시한다. 약 1.1초 후 게임 메인으로 돌아간다. 추가 제출 페이지나 모달은 열지 않는다.
3. 게임 메인의 Care 강아지 캐릭터가 **Analyzing the video**를 표시한다. 기존 `assets/walk/dog.png`, `lines.png`를 재사용한다.
4. 실제 판정과 기기 내 기록 저장이 모두 성공하면 **Your result is ready!**로 바뀐다. 이를 누르면 해당 `recordId`의 결과 화면이 열린다. 결과 화면에서 뒤로 가면 게임 메인으로 돌아온다.
5. 실패하면 원인과 재시도 버튼을 표시한다. 판정 성공 후 저장만 실패한 경우에는 기존 응답을 재사용해 저장만 재시도한다.

## 수명·기록 보호

- 제출 상태를 앱 Provider에서 관리해 Review 화면을 떠나도 판정과 저장을 이어간다.
- 제출 시 영상과 설정을 복사해 고정하고, 제출 ID별 중복 호출을 합친다.
- 영상 파일 사용권을 유지해 Review 정리 또는 다음 촬영이 진행 중인 파일을 삭제하지 않도록 했다. 실패 시 재시도를 위해 보존하고, 성공·취소 후 파일 읽기가 끝나면 해제한다.
- 계정·강아지 변경 시 이전 작업을 취소하고 알림을 즉시 숨긴다. 결과는 기존 계정·강아지별 저장소에 보관한다.
- 늦게 도착한 업로드 이벤트가 완료 상태를 분석 중으로 되돌리지 않도록 요청 시도를 구분한다.
- Review의 자동 복귀 타이머는 화면 포커스·현재 소유자·앱 활성 상태를 확인한다.
- 작업은 앱 세션 동안 유지된다. 앱 강제 종료 후 작업 복원이나 운영체제 백그라운드 작업은 추가하지 않았다. UI에 PAWS를 열어 두라는 안내를 포함했다.

## 검증

- 관련 6개 Jest 묶음 **127개 통과**: `soloSubmissionJobs`, `soloRecordingLease`, `soloVideoClient`, `soloPlayIntegration`, `soloPlayRecords`, `soloVideoRecords`.
- 새 작업 수명·파일 보존 테스트 21개: 화면 구독 해제 후 계속 실행, 업로드/저장 순서, 중복 제출, 변경된 설정 거부, 저장만 재시도, 계정 변경, 늦은 진행 이벤트, 새 촬영 중 원본 보존, 제출 URI 일치 검사 등.
- 최종 `npm run typecheck` 통과.
- 320px·390px 브라우저: 전송 완료, 분석 중, 결과 준비, 오류 표시를 확인했다. 가로 넘침 없이 Care 강아지가 표시되며 결과/재시도 버튼 이벤트가 동작한다.
- 실제 게임 메인에는 검증용 가짜 작업이 나타나지 않는 것을 확인했다.
- `browser-checks.json`에 브라우저 검사 결과, 각 상태의 PNG에 화면을 기록했다. `ios-dev-bundle.json`은 최종 HTTPS iOS 개발 번들의 검사 결과이다.

화면 검증은 `/game/submission-dev?stage=sent|analyzing|ready|error`의 명시적인 개발용 표시 자료를 사용했다. 이 경로는 실제 작업 관리자에 작업을 삽입하거나 API를 호출하거나 점수를 저장하지 않는다. 실제 전송의 작업 수명은 제어된 의존성을 사용한 테스트로 검증했다. 이번 변경에서 유료 영상 API를 새로 호출하지 않았으며, 물리 iPhone에서 촬영→제출→결과 전체 흐름을 직접 실행한 것은 아니다.

## 주요 변경 파일

- `SoloPlayReviewScreen.tsx`, `SoloSubmissionSent.tsx`: 현재 화면의 제출과 전송 확인.
- `soloSubmissionJobs.ts`, `SoloSubmissionProvider.tsx`, `AppProvider.tsx`: 화면 수명과 독립적인 판정·저장.
- `soloRecording.ts`: 진행 중 영상 보존.
- `SoloSubmissionNotice.tsx`, `app/(tabs)/game.tsx`: 실제 작업 상태를 보여주는 Care 강아지 알림.
- `SoloPlayHistoryScreen.tsx`: 결과 제목과 게임 메인으로 돌아가는 경로.
