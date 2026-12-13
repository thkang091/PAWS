# 자세 선택 위치 변경 검수 — 2026-11-10

이번 변경 이후의 최신 화면은 `*-selection-camera-390.png`다. 앞선 QA.md의 설정 화면 선택/PB 설명과 기존 setup 스크린샷은 변경 전 기록이다.

- Cua Driver의 새 전용 브라우저에서 실제 Details를 확인했다. 자세 radio는 0개이며 Choose a pose/PB 블록이 없다. 제목·설명·20초 표시·Longest hold·How to play·Bring along·Set up camera는 유지됐다.
- Set up camera 클릭 후 카메라 setup에 Sit/Down이 표시됐다. 기본 Sit에서 Down을 클릭하자 Down checked=true와 Longest Down 제목을 확인했다. 웹은 기존처럼 지원 불가 안내와 disabled Start round를 표시했다.
- 390×844 실제 렌더링에서 Details 문서폭은 390px로 가로 넘침이 없고 CTA가 보인다. 정확한 모바일 폭은 앞서 확인된 Cua 최소창폭/DevTools background 제한에 따라 새 headless 브라우저로 보완했다. 앱 상태를 주입하지 않았다.
- Ready 개발 화면은 기존 390px PNG와 SHA256이 같았다. **Development fixture · no camera or record** 라벨과 Ready…/3/Cancel 구성도 Cua에서 확인했다. 실제 native 촬영 성공 증거는 아니다.
- review PB 제거는 이 웹 GUI 패스의 검증 범위가 아니다. 녹화·판정·저장 fixture를 만들지 않았고 native 기능/전체 테스트도 재실행하지 않았다.

새 브라우저에서 이전 UI가 남아 있던 원인은 CI 모드 Metro의 파일 감시 중지였다. 승인 후 QA 소유 8082만 public allowlist 설정으로 재시작하고 CI를 제거했다. 서버는 최신 코드와 파일 감시를 켠 채 유지한다. 사용자 Chrome와 다른 서버는 조작하지 않았다.

| 화면 | 파일 |
| --- | --- |
| 실제 Details | [details-selection-camera-390.png](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/details-selection-camera-390.png) |
| 실제 카메라 setup / Down | [camera-down-selection-camera-390.png](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/camera-down-selection-camera-390.png) |
| 개발용 Ready | [dev-ready-selection-camera-390.png](C:/Users/Minjae/Desktop/PAWS/docs/qa/longest-hold-2026-11-10/dev-ready-selection-camera-390.png) |

관찰 텍스트와 radio 상태는 `selection-camera-observations.json`에 보존했다. 이번 검수에서 프로덕션 소스 수정·commit·push·merge·배포를 하지 않았다.
