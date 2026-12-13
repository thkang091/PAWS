# 카메라 감지 표시 복구 · 중도 중단 취소

> 감지 문구 부분은 사용자가 요청한 기존 사각형 추적 복구가 아니었다. 해당 부분은 [후속 사각형 추적 복구](../solo-box-tracking-2026-11-11/README.md)로 대체했다. 아래 결과는 당시의 변경·검수 기록이며, 20초 완료와 중도 취소 규칙은 유지된다.

검수일: 2026-11-11 (America/Chicago).

## 반영한 동작

- Set up camera 이후 실제 네이티브 감지 이벤트로 `Looking for your dog`, `Dog detected`, `Dog not confirmed`, 여러 동물, 감지 중단, 사용 불가 상태를 표시한다.
- 감지 표시는 Sit/Down·trick 선택과 독립적이다. 감지 성공이 자세 성공이나 점수를 의미하지 않는다. 카메라의 새 이벤트가 끊기면 약 1–1.25초 안에 정상 표시를 해제한다.
- 네 Solo 게임 모두 Ready 이후 플레이 구간은 20초다. 화면의 Stop recording은 즉시 라운드를 취소하고 해당 게임의 기존 준비 화면으로 돌아간다.
- 취소된 영상은 검토 ID를 만들거나 저장하지 않는다. 취소 후 늦게 도착한 파일도 폐기한다.
- 타이머가 끝난 영상만 검토로 이동한다. 제출 시 완료 메타데이터와 실제 네이티브 영상 길이를 모두 확인한다. 15초·30초 구형 라운드, 부분 녹화, 길이가 모자란 파일은 새 제출 규칙을 통과하지 못한다.
- 동작을 일찍 완료하거나 자세가 바뀌어도 녹화를 유지한다. 기록은 기존 규칙대로 검증된 유지 시간·콤보 완료 시간·목표 영역 체류 시간·도착 시간이다.
- 분석 범위는 공통 20초 구간으로 고정한다. 원본 파일에는 Ready 구간과 카메라 종료 지연이 포함되므로 원본 컨테이너 길이가 밀리초 단위로 동일하도록 자른 것은 아니다.

## 검수 결과

| 검사 | 결과 | 범위 |
| --- | --- | --- |
| TypeScript | PASS | 변경 완료 후 전체 타입 검사 |
| 관련 Jest 회귀 | 11 suites / 255 tests PASS | 감지, 촬영, 완료 조건, 검증 규칙, 점수·저장 |
| 촬영·제출 통합 | PASS | Sit/Down 각각과 다른 3게임의 20초 완료, 중도 취소, 지연 파일 폐기, 저장 실패·재시도·재로드 |
| 감지 화면 | 10 checks PASS | 6상태, Down 선택 후 감지 유지, 4게임 작은 화면 배치 |
| 중단 화면 | 8 checks PASS | 4게임 × 390/320px, 남은 시간, 취소 안내, 버튼 가시성 |
| 기존 화면·판정 소스 | 12 SHA-256 일치 | Game main 6파일, 기존 동결 판정·저장·추출기 6파일 |
| iPhone 개발 서버 | manifest/bundle HTTP 200 | 실제 내려받은 iOS 코드에서 새 감지·취소·20초 조건 확인 |

화면 검수는 실제 앱의 개발 전용 렌더링 fixture를 격리된 웹 브라우저에서 실행했다. fixture는 촬영·제출·기록 저장을 하지 않는다. 테스트에서는 합성 시계·영상 관측·저장 어댑터를 사용했다. 이 변경으로 실제 iPhone 촬영이나 AI 인식 정확도를 검수했다는 의미는 아니며, 이전 실제 강아지 영상의 낮은 판정 성공률도 달라지지 않았다.

## 주요 변경 파일

- `src/features/game/flow/soloDogPresence.ts`, `useSoloDogPresence.ts`: 독립적인 감지 상태와 만료 처리.
- `src/features/game/flow/SoloFramingOverlay.tsx`: 기존 스타일을 사용하는 감지 안내.
- `src/features/game/flow/LongestHoldCameraScreen.tsx`, `SoloVerifiedCameraScreen.tsx`: 감지 이벤트 연결, Stop 취소, 타이머 종료 안내.
- `src/features/game/flow/longestHoldCapture.ts`: 외부 수동 완료 API 제거, 타이머만 완료 가능.
- `src/features/game/flow/gameFlow.ts`: 4게임 공통 20초와 규칙 문구.
- `src/features/game/flow/soloRoundCompletion.ts`: 완료 메타데이터·실제 영상 길이 검사.
- `src/features/game/flow/LongestHoldReviewScreen.tsx`, `SoloVerifiedReviewScreen.tsx`: 제출 전에 완료 검사.
- `app/game/hold-dev.tsx`, `app/game/solo-dev.tsx`: 감지 상태 렌더링 fixture.
- `src/__tests__/soloDogPresence.test.ts`, `soloRoundCompletion.test.ts`, `longestHoldCapture.test.ts`, `soloGameplayIntegration.test.ts`: 관련 회귀 검사.

## 확인 자료

- [회귀 검사](game-regression.json), [감지 화면](ui-report.json), [중단 화면](stop-ui-report.json)
- [기존 소스 보존](source-invariants.json), [iPhone 서버 검증](development-server.json)
- [감지 표시와 Down 선택](hold-detected-down-390.png), [중단 안내](trick-combo-stop-320.png)

기존 개발 빌드 7과 서버 QR을 사용한다. 앱을 완전히 닫았다가 서버 QR을 다시 열면 최신 코드를 받는다. 새 네이티브 빌드는 필요 없다. commit, push, merge, EAS 빌드, 앱스토어 배포 또는 OTA 업데이트를 실행하지 않았다.
