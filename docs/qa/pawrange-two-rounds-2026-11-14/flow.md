# 포오렌지 — 두 라운드 진행 예시

현재 앱을 두 개의 독립된 로그인 세션으로 실행해 캡처했습니다. 새 UI 시안이나 합성 화면이 아닙니다. Rumi와 Bean은 테스트 참가자 이름이며, 실제 AI 대신 dev control로 결과를 입력했습니다. 웹에서 캡처했으므로 카메라 영상은 표시되지 않습니다.

한 라운드 = 같은 물체로 Rumi 한 차례 + Bean 한 차례. 이 예시는 총 4턴을 진행합니다.

| 단계 | 물체 | Rumi 결과 | Bean 결과 | 누적 점수 |
| --- | --- | --- | --- | --- |
| 1라운드 | Small ball | 성공 | 성공 | 1 : 1 |
| 2라운드 | Tug toy | 성공 | 실패 | 2 : 1 |
| 다음 준비 | Large soft toy | 아직 수행하지 않음 | 아직 수행하지 않음 | 2 : 1 유지 |

## 시작 전

호스트가 세 물체를 작은 것부터 입력하고, 두 참가자가 각각 준비합니다.

![물체 설정](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/00-choose-toys.png)
![준비 화면](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/01-ready.png)

## 1라운드 — 작은 공

아래 화면은 Rumi 기기 시점입니다. 본인 수행 → 결과와 친구에게 넘기기 → 친구 수행 관전 → 친구 결과 순서입니다.

![Rumi 수행](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/02-r1-rumi-playing-rumi-view.png)
![Rumi 성공과 넘기기](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/03-r1-rumi-result-rumi-view.png)
![Bean 수행을 관전](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/04-r1-bean-playing-rumi-view.png)
![Bean 성공 — 1대1](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/06-r1-bean-result-rumi-view.png)

같은 Bean 차례를 Bean 기기에서 보면 직접 수행하는 화면이 나옵니다. 각 기기의 왼쪽 자리는 항상 본인입니다.

![Bean 기기에서 본 자기 차례](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/05-r1-bean-playing-bean-view.png)

## 2라운드 — 터그 장난감

두 참가자가 1라운드를 마친 뒤에 물체가 바뀝니다. Rumi는 성공하고 Bean은 실패한 예시입니다.

![Rumi 2라운드 수행](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/07-r2-rumi-playing-rumi-view.png)
![Rumi 성공 — 2대1](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/08-r2-rumi-result-rumi-view.png)
![Bean 2라운드 수행을 관전](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/09-r2-bean-playing-rumi-view.png)
![Bean 실패 — 2대1 유지](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/10-r2-bean-result-rumi-view.png)

## 두 라운드 이후

현재 기본값은 3라운드이므로 여기서 게임이 끝나지 않습니다. Bean이 턴을 넘기면 세 번째 물체로 Rumi의 차례를 준비합니다.

![3라운드 준비](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/11-round3-next.png)

## 현재 개발용 판정

각 수행자가 Set dev result를 누르고 Mark passed / Mark missed를 직접 입력합니다. 성공 +1, 실패 +0의 개발용 점수이며 실제 영상 판정이나 공식 기록이 아닙니다.

![개발용 결과 입력](C:/Users/Minjae/Desktop/PAWS/docs/qa/pawrange-two-rounds-2026-11-14/12-dev-control.png)

캡처 검증: 실제 앱 렌더링 13장, 로그인 세션 2개, 실제 SQL RPC 진행, 2라운드·4턴 완료, 누적 점수 2:1, 다음 상태 Round 3 of 3 / handoff. 앱 코드는 변경하지 않았습니다.
