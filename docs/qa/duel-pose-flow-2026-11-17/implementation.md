# 자세 선택 패널과 게임 흐름 — 2026-11-17

Random Trick Combo와 하나 더!의 자세 선택을 위쪽 화살표 슬롯과 아래에서 펼쳐지는 패널로 바꿨습니다. 앱의 실제 컴포넌트를 수정했으며 별도 HTML 시안을 만들지 않았습니다.

## 변경 동작

- Random Trick Combo: 화살표 슬롯을 누르면 1·2·3 순서와 Sit/Down/Stand 강아지 그림이 나옵니다. 자세를 고르면 다음 빈 순서로 이동하고, `Use this sequence`로 확정합니다. 기존 순서를 다시 눌러 편집할 수 있습니다.
- 하나 더!: 자기 차례에 추가할 자세 하나를 선택하고 `Add + ready`로 확정합니다. 다음 순서 번호와 직전 동작 제한은 실제 경기 상태를 따릅니다.
- 선택 패널을 닫으면 임시 선택을 버립니다. 확정 전에는 준비 상태나 저장된 순서가 바뀌지 않습니다.
- 연속으로 같은 자세를 고를 수 없고, 중간 자세를 수정할 때도 앞뒤 동작을 모두 확인합니다. 턴이 바뀌면 이전 패널의 선택을 제출하지 않습니다.
- 하나 더!의 마지막 여섯 번째 동작에서는 실행될 수 없는 일곱 번째 선택을 보여주지 않습니다.
- 기존 PAWS 강아지 그림, 디자인 토큰, 버튼, 모션 감소 설정과 PlayroomSheet의 올라오는 동작을 재사용했습니다. 게임 판정·AI·서버 규칙은 변경하지 않았습니다.

## 디자인 검수 방향

unslop by Damir Sokolovsky (https://heydamir.design/unslop, CC BY 4.0)의 소규모 정돈 기준을 적용했습니다.

- 제품: 강아지와 함께 카메라 앞에서 동작 순서를 수행하는 게임.
- 성격: 따뜻함, 손그림, 명확한 순서.
- 배경: 기존 PAWS의 카메라 화면과 크림·노란색 계열.
- 강조: 선택 패널의 강아지 동작 그림과 현재 순서.
- 고유 요소: 기존 손그림 강아지가 수행하는 실제 자세.

기존 화면에서는 텍스트 선택 버튼이 늘어서 있고 동작을 시각적으로 구분하기 어려웠습니다. 화살표 슬롯으로 펼치기 동작을 표시하고, 실제 선택은 하나의 패널에 모았습니다. 대형 마스코트나 소개 문구는 추가하지 않았습니다.

## 검수

- 전체 TypeScript 검사 통과.
- 관련 Jest 5 suites / 66 tests 통과: 순서·준비 상태, Solo 설정, 세 게임의 실제 reducer 전환.
- React 컴포넌트 검수: 임시 선택과 확정 상태 구분, 최신 선택 제한 재검사, 턴 변경 처리, 접근성 라벨과 터치 영역 확인.
- Game main, 탭 레이아웃, 디자인 토큰, GameArt, modePaths의 기존 SHA-256과 현재 값이 모두 동일합니다.
- 실제 렌더링 및 클릭 검수 결과는 `flow-review.md`와 이 폴더의 화면·검수 JSON을 참고합니다.
- 아이폰용 HTTPS 개발 서버도 갱신했습니다. manifest와 실제 iOS bundle 응답은 모두 200이며 새 자세 선택 코드 10개 표식을 확인했습니다. 주소가 같아 기존 QR을 계속 사용할 수 있습니다. 근거: `iphone-server.json`.

화면 속 이름·점수·카메라 샘플은 개발용 시뮬레이션입니다. 실제 앱 화면과 게임 reducer를 사용했지만 두 기기 연결 또는 Gemini 판정 정확도 검증을 대신하지 않습니다. 사용자 요청대로 두 기기 실물 검증은 진행하지 않았습니다. Supabase 재배포와 Git commit/push/merge도 하지 않았습니다.

## 주요 파일

- `src/features/game/flow/GamePosePicker.tsx`
- `src/features/game/flow/SoloVerifiedCameraScreen.tsx`
- `src/features/game/duel/DuelLiveView.tsx`
- `src/features/game/duel/duelLivePresentation.ts`
- `src/features/game/duel/DuelLiveReview.tsx`
- `src/features/game/duel/duelLiveReviewFixtures.ts`
- `src/__tests__/duelLivePosePicker.test.ts`
- `src/__tests__/duelLiveReviewFixtures.test.ts`
