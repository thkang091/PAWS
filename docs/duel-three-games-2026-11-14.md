# Duel: 세 게임 진행 흐름과 화면

가위바위멍은 2026-11-14부터 개발 보류·비활성화했습니다. 구현과 기존 기록은 보존하고, 앱 목록에서 제외했습니다. 이전 방·직접 링크에서는 개발 보류 안내가 나오며 카메라가 켜지지 않습니다. 서버도 새 선택·시작·게임 진행 요청을 차단합니다. 방으로 돌아가기·중단·나가기는 유지됩니다.

## 현재 공통 흐름

방 만들기/참가 → 둘 다 준비 → 호스트가 게임 선택 → 게임별 설정 확인 → 둘 다 카메라 준비 → 공통 카운트다운 → 20초 녹화 → 각자 영상 확인 → 둘 다 라운드 완료 → 둘 다 다음 라운드 → 마지막 라운드 후 완료 → 대기실

AI 판정은 연결하지 않았습니다. 동작 성공·실패, 유지 시간 오차, 점수, 승패는 아직 계산하지 않습니다. 아래 라운드 수와 시간은 현재 기본 흐름 검증용 설정입니다.

| 게임 | 현재 진행 |
| --- | --- |
| 하나 더! | 같은 명령 조합을 두 참가자에게 보여줍니다. 1개에서 시작해 매 라운드 하나씩 추가하고, 기존 순서를 유지하며 총 5라운드를 진행합니다. |
| 딱 맞춰! | 호스트가 앉기 또는 엎드리기를 선택합니다. 3초 → 5초 → 7초 목표를 사전에 확인하고, 진행 중에는 시계를 숨깁니다. 총 3라운드입니다. |
| 포오렌지 | 호스트가 합의한 물체 3개를 입력합니다. 작은 물체부터 순서대로 한 라운드에 하나씩 가져오기를 진행합니다. 총 3라운드입니다. |

## 실제 앱 렌더링

별도 디자인 시안이 아닌 현재 앱 화면입니다. 격리된 로컬 PostgreSQL과 테스트 참가자를 사용했습니다. 진행·완료 화면의 녹화 메타데이터는 화면 검수를 위한 테스트 상태이며, 실제 카메라 녹화 성공을 뜻하지 않습니다. 카메라 자리에는 웹에서 제공하는 안내가 표시됩니다. 실제 영상 확인 화면은 아이폰에서 녹화된 파일이 있어야 표시되므로 대체 영상을 만들지 않았습니다.

### 하나 더!

| 준비 | 진행 | 라운드 완료 |
| --- | --- | --- |
| ![하나 더 준비](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/one-more-setup.png) | ![하나 더 진행](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/one-more-playing.png) | ![하나 더 완료](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/one-more-round-complete.png) |

![하나 더 두 번째 라운드](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/one-more-round-2.png)

### 딱 맞춰!

| 준비 | 진행 | 라운드 완료 |
| --- | --- | --- |
| ![딱 맞춰 준비](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/just-right-setup.png) | ![딱 맞춰 진행](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/just-right-playing.png) | ![딱 맞춰 완료](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/just-right-round-complete.png) |

### 포오렌지

| 준비 | 진행 | 라운드 완료 |
| --- | --- | --- |
| ![포오렌지 준비](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/pawrange-setup.png) | ![포오렌지 진행](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/pawrange-playing.png) | ![포오렌지 완료](C:/Users/Minjae/Desktop/PAWS/docs/qa/duel-pause-2026-11-14/pawrange-round-complete.png) |

## 변경과 검수

- 활성 게임 목록·기본 선택·시작 조건·직접 접근·오류 안내를 수정했습니다. 핵심 파일은 `duelFlow.ts`, `DuelFlowScreen.tsx`, `DuelPlayroom.tsx`, `DuelLobbyPanels.tsx`, `duelRoomState.ts`, `duelRoomApi.ts`, `useDuelRoom.ts`, `duelFlowApi.ts`입니다.
- 기존 PAWS Supabase 프로젝트에 `20261114071017_duel_pause_rock_paper_woof`를 적용했습니다. 기존 데이터 변경·삭제와 신규 권한 부여는 없습니다.
- 앱 Duel 검사 109개와 전체 타입 검사 통과.
- 로컬·실제 서버 검사 각각 80개 통과: 보류 게임 차단, 정리 경로 유지, 나머지 3게임 총 11라운드 진행. 실제 서버 테스트는 롤백했고 잔여 테스트 강아지 0건을 확인했습니다.
- 기존 Game main 기준 파일 5개 해시가 모두 동일합니다.
- 보류된 게임의 이전 진행 방 복귀 시 자동 재진입도 차단했습니다.
- 실제 두 아이폰의 카메라 녹화와 네이티브 제스처 검증은 이번 화면 검수 범위에 포함되지 않습니다.
- Commit, push, merge, 앱 배포는 하지 않았습니다.

상세 증거는 `docs/qa/duel-pause-2026-11-14/`에 저장했습니다.
