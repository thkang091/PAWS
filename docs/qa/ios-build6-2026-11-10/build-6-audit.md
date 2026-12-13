# PAWS iOS build 6 — 설치 전 artifact 검증

Build ID: `28b9b23b-130e-4ca8-b732-8a19d13ce703` · EAS 상태: **FINISHED**

[Expo 설치 페이지](https://expo.dev/accounts/tminjae1124/projects/paws/builds/28b9b23b-130e-4ca8-b732-8a19d13ce703)

| 항목 | 결과 |
| --- | --- |
| IPA 크기 | 39,826,611 bytes — 수신 메타데이터 일치 |
| SHA256 | `4840664a4d9e50c2c74e568addc1efbb3a9ed585c93dee9dafe11b01524cbae5` — 일치 |
| 앱 | `com.tminjae1124.paws`, 1.0.0, build 6 |
| 플랫폼 | 실제 기기용 iPhoneOS; iPhone/iPad device families |
| 앱 최소 OS | 16.4; Longest Hold의 runtime 지원 조건은 별도 iOS 17+ |
| 권한/링크 | 카메라·마이크 사용 설명과 paws URL scheme 포함 |
| Framework | 앱/embedded framework 바이너리 18개, required @rpath 67개 검사 PASS |
| ExpoModulesJSI | 포함 및 비어 있지 않음 |
| Native marker | 필수 7개와 보조 2개 모두 PAWS 실행파일에서 확인 |
| Provisioning | 이전 build 5와 동일한 등록 기기 집합 1개, 앱 식별자 일치 |
| Profile 만료 | 2027-07-15 04:07:02 UTC; 검사 시 유효 |
| 설치 QR | 최종 설치 페이지 URL로 재디코딩 일치; 511×511px |

필수 native marker는 `PawsPoseModule`, `isHoldSupported`, `extractHoldFromVideo`, `pawsPoseVersion`, `getPawsRecordingTime`, `onPawsPoseUpdate`, `onPawsRecordingStarted`다. 보조 marker `HoldPoseExtractor`, `apple-vision-animal-pose-v1`도 확인했다. 이전 build 5와 기기를 메모리 내 비교했으며 UDID와 인증서 원문은 출력하거나 보고서에 저장하지 않았다.

검사 도구는 `.expo/longest-hold-qa/verify-ipa.py`이며 최신 `scripts/verify-ios-frameworks.py`를 호출했다. 전체 상세 결과는 [build-6-audit.json](C:/Users/Minjae/Desktop/PAWS/.expo/longest-hold-qa/build-6-audit.json)에 있다.

[설치 QR PNG](C:/Users/Minjae/Desktop/PAWS/.expo/longest-hold-qa/build-6-install-qr.png) · [QR 검증 metadata](C:/Users/Minjae/Desktop/PAWS/.expo/longest-hold-qa/build-6-install-qr.json)

이 결과는 바이너리 포함 여부·framework 의존성·provisioning metadata 검사다. Windows에서 CMS/codesign 서명을 암호학적으로 검증하지 않았으며, 실제 iPhone 설치/실행·카메라·cue timing·실견 자세 판정·기록 저장 성공은 아직 확인하지 않았다. 사용자의 실제 기기 테스트가 다음 단계다.

이번 artifact 검사에서 클라우드 빌드, 서버, GUI, 프로덕션 소스를 변경하지 않았다.
