# PAWS Duel 배포 검수 — 2026-11-17

기존 PAWS Supabase 프로젝트 `ytitmpodghiehzlmrhte`에 세 게임의 서버 기능을 적용했습니다. 새 프로젝트를 만들지 않았습니다.

- 마이그레이션: `20261117182917_duel_live_games.sql`. 원본 SQL을 변경하지 않고 호스팅된 마이그레이션 이력의 버전과 로컬 파일명을 맞췄습니다.
- Edge Function: `duel-live`, version 1, ACTIVE.
- 게임: 하나 더!, 딱 맞춰!, 포오렌지. 가위바위멍은 보류 상태를 유지합니다.
- 저장: private 스키마의 경기/커밋 테이블, 비공개 `duel-live-evidence` 사진 버킷.
- 접근: 앱 사용자는 서버 내부 RPC를 직접 호출할 수 없습니다. 함수가 사용자 인증, 방 참가자, 현재 턴을 확인합니다. WebSocket의 첫 메시지 인증을 위해 플랫폼 JWT 사전 검사만 끄고 함수 내부 인증은 유지합니다.
- Dev 판정은 배포 환경에서 비활성화되어 있습니다.

## 검수 결과

- 실제 호스팅 서버에 일반 테스트 사용자 두 명과 외부 사용자 한 명으로 **73개 검사 통과**, **Realtime 갱신 9회** 확인.
- 세 게임 모두 Create/Join, 중복 요청, 준비, 게임 선택, 시작, 동일한 상태 복원을 확인했습니다.
- 하나 더!/딱 맞춰!의 준비·취소와 설정, 포오렌지의 양방향 Skip 턴 교대를 확인했습니다. 외부 사용자 접근, 클라이언트 판정 위조와 Dev 판정은 거부되었습니다.
- 기존 `GEMINI_API_KEY`로 실제 Gemini Live 준비 응답을 **1.08초**에 받았습니다. 사진을 보내지 않은 연결 검증이며 자세·물체 인식 정확도 검증은 아닙니다.
- 생성한 테스트 사용자·강아지·방을 모두 삭제하고 부재를 확인했습니다.
- PAWS 스타일을 반영한 실제 앱 웹 렌더 **12개**(세 게임 × 준비/결과 × 두 크기)에서 넘침과 버튼 잘림이 없었습니다. 화면용 상태는 개발용 시뮬레이션입니다.
- UI 관련 Jest **2 suites / 9 tests**, 전체 TypeScript 검사와 Expo 개발용 웹 export가 통과했습니다.
- Game main 및 관련 디자인·아트 **5개 파일의 SHA-256이 기존과 동일**합니다.
- HTTPS 아이폰 개발 서버의 iOS manifest와 실제 bundle 응답은 모두 200입니다. QR을 디코딩해 주소 일치도 확인했습니다.

서버 권한 검수에서 새 Duel 관련 경고는 없었습니다. private 서비스 전용 테이블의 클라이언트 정책 부재는 의도한 기본 차단 상태이며 INFO로 기록되었습니다. 기존 프로젝트의 다른 진단 항목은 변경하지 않았습니다.

## 아이폰과 키 설정

사용자 요청에 따라 **두 번째 아이폰 등록·설치·두 기기 실물 검증은 보류**했습니다. 등록용 로그인 창을 닫았고, 새 기기 등록·재서명·네이티브 빌드는 하지 않았습니다. 현재 설치된 아이폰용 HTTPS 개발 서버는 실행 중입니다.

실제 아이폰 촬영, 네트워크 조건에 따른 지연, AI 자세 정확도와 물체 크기 비교는 추후 두 기기에서 검증해야 합니다. 서버 연결 검사와 화면 시뮬레이션이 이 검증을 대신하지는 않습니다.

키를 새로 설정할 필요는 없습니다. 향후 교체 경로와 두 기기 테스트 순서는 [아이폰 테스트 안내](../../duel-iphone-testing.md)에 있습니다.

## 이번 배포의 주요 변경 파일

- `supabase/migrations/20261117182917_duel_live_games.sql`
- `supabase/functions/duel-live/` 및 `supabase/functions/_shared/duel-live-*.ts`
- `src/features/game/duel/DuelLiveView.tsx`
- `src/features/game/duel/duelLivePresentation.ts`
- `src/features/game/duel/DuelLiveDevControls.tsx`
- `supabase/tests/duel_live_hosted.cjs`, `supabase/tests/duel_live_games.cjs`
- `docs/duel-iphone-testing.md` 및 이 검수 폴더

배포 원문 메타데이터는 `deployment.json`, 서버 검증은 `hosted-smoke.json`, 화면 검수는 `render-checks.json`, Game main 보존은 `game-main-unchanged.json`, 아이폰 서버는 `iphone-server.json`에 기록했습니다. Git commit/push/merge는 수행하지 않았습니다.
