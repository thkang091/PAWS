# 카메라 초점과 시작 대기 화면 정리

2026-11-11 (America/Chicago).

- `SoloCameraSurface.tsx`: `autofocus="on"` → `autofocus="off"`. 설치된 Expo Camera의 `CameraEnums.swift`에서 on은 `.autoFocus`(한 번 초점 후 고정), off는 `.continuousAutoFocus`다. 거리 변화 뒤 초점이 고정되는 설정을 수정했다. 네이티브 코드 변경이나 새 빌드는 필요 없다.
- `SoloFramingOverlay.tsx`: 추적 박스의 `Dog` 텍스트와 라벨 스타일 제거. 사각형 추적은 유지.
- `LongestHoldCameraScreen.tsx`: 상단을 `Place your dog inside the frame`으로 변경하고 정상 대기 상태의 반복 안내 문장을 제거.
- `SoloVerifiedCameraScreen.tsx`: 나머지 세 게임도 시작 버튼 위 반복 안내 문장을 제거. 권한·계정·지원 여부 때문에 시작할 수 없는 경우의 안내는 유지.

720p, 기본 렌즈, 목표 영역 좌표 및 기존 추적·자세 검증 규칙은 변경하지 않았다. 추적기는 프리뷰 해상도를 VGA로 낮추거나 흐림 효과를 추가하지 않는다.

검수: TypeScript PASS, 실제 앱 개발 fixture의 390/320px 렌더링 8항목 PASS. 네 게임 모두 박스 라벨이 없고, 삭제 대상 안내 문장이 없으며, Start round 버튼이 화면 안에 있다. iPhone 서버의 실제 bundle에도 새 초점 설정과 문구가 포함됐는지 확인했다.

**실제 광학적 선명도 개선은 iPhone에서 아직 실측하지 못했다.** 웹 fixture는 UI 검수용이다. 앱을 완전히 종료하고 기존 서버 QR로 열어, 가까운 물체와 먼 물체를 번갈아 비출 때 초점이 다시 맞는지 확인할 수 있다.

[작은 화면 렌더링](longest-sit-320.png) · [화면 검수 결과](ui-report.json) · [아이폰 서버 확인](development-server.json)

commit·push·merge·배포는 실행하지 않았다.
