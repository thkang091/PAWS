# iOS development build 7 — 게임별 검증 방법과 결과 비교

기준: 2026-11-11 작업의 최종 소스 및 보존된 검수 자료. **iOS 개발 빌드 7은 완료되었고 IPA 정적 검수도 통과했다.** [EAS 빌드](https://expo.dev/accounts/tminjae1124/projects/paws/builds/a888f09f-7564-4ef2-b7f5-dbdc685c8984)는 2026-11-12 03:19:26 UTC, Chicago 현지 11월 11일 21:19:26에 `FINISHED`가 되었다. 이 문서는 실행된 컴파일/검증 결과와 아직 iPhone에서 실행해야 할 검사를 구분한다. 연결된 실제 기기가 없어 설치·앱 실행·카메라 정합 검사는 아직 수행하지 않았다.

[build-result.json](build-result.json)과 [ipa-audit.json](ipa-audit.json)에 build number 7, iPhoneOS arm64, 기존 등록 기기 1대 유지, development-client launcher, 필수 native marker 10/10, 18개 바이너리의 필수 `@rpath` 참조 67개 및 ExpoModulesJSI 포함 검수 통과가 기록되어 있다. IPA는 39,845,908 bytes, SHA256 `d17681815dc98e064c1213c851c5b83e8a5d2394e17cd313d7c54dfa8541c805`다. 이는 네이티브 코드의 컴파일·포함 증거이며 실제 capability 값·카메라 동작·iPhone 설치 성공의 증거는 아니다.

현재 판단은 **게임 규칙·저장 계약은 검증되었지만, 자동 실견 판정은 검증 완료가 아니다**. 독립 영상에서 정상 Sit/Down을 놓쳤고, Combo·Spot·Red/Green의 실제 강아지 전체 플레이 영상은 아직 평가하지 않았다. 테스트 통과 수와 AI 정확도는 다른 지표다.

판정 소스는 [v3-reserve-freeze.json](../hold-calibration-v2-2026-11-11/v3-reserve-freeze.json)의 Hold `longest-hold-side-view-v3`, 공용 classifier v3, 새 3게임 `solo-evidence-v2`와 일치한다. 빌드용 camera/live UI 변경과 frozen 기록 판정 규칙을 구분한다.

## 1. 게임별 현재 결과

| 게임 | 실제 판정 및 점수 | 자동 테스트 근거 | 실제 강아지 영상 결과 | 현재 결론 |
| --- | --- | --- | --- | --- |
| Longest Sit | 선택한 Sit의 첫 연속 확인 구간. 600 ms 확인 후 시작을 되짚고 마지막 명확한 프레임까지만 계산. 점수 `heldMs`, 길수록 좋음. | Hold verifier 40, live 19(기존 15+추가 4), records 21, 공용 classifier 30, capture 9; 실제 입력 회귀 6 및 evaluator 20. 공유 수를 게임별로 더하면 안 됨. | 개발 18개 중 Sit 평가 9개: 정상 5개 모두 미수여, 부정 4개 오수여 0. 독립 reserve Sit 평가 2개: 정상 1개 미수여, 걷기 1개 오수여 0. | 정상 Sit 점수 부여를 실제 영상에서 입증하지 못함. |
| Longest Down | Sit과 같은 구간 규칙, stance만 Down. 점수 `heldMs`, 길수록 좋음. | 같은 Hold 규칙/저장/공용 모듈. 실제 Down의 반대 stance인 Sit 거절도 회귀 테스트에 포함. | 개발 Down 평가 9개: 정상 4개 중 2개 점수, 부정 5개 오수여 0. 독립 reserve Down 정상 1개 미수여. | 개발 영상 두 사례의 최소 시간만 저장. 새 영상 일반화 실패. |
| Random Trick Combo | 선택한 Sit/Down/Stand 3개 순서, 각 400 ms 이상 관측. `combo_time`, cue부터 세 번째 동작 확인까지의 `scoreMs`, 짧을수록 좋음. | 전용 규칙 9개 + 공통 규칙; live 13개; 새 3게임 공용 store 19개. | 전체 게임 실견 평가 0건. 실제 posture 영상의 frame classifier는 공유하지만 그 결과가 Combo 성공 검증을 대신하지 않음. | 합성 순서·시간·저장 검증 통과. 실견 순서 완주/실패 판정 미검증. |
| Spot Sprint | 확인한 4각 영역 안에 네 발이 연속 관측된 최장 구간, 최소 400 ms. `zone_hold`, `scoreMs`, 길수록 좋음. 항상 관측 최소값인 `capped: true`. | 전용 규칙 6개 + 영역 공통 3개; target geometry 16개; 공용 store. | 실제 영역 체류 게임 평가 0건. 네이티브 사각형 탐색은 기존 9개 영상에서 실행/응답 형태만 확인. | 합성 포함 판정과 좌표 변환 통과. 실제 매트 경계·발 위치·체류시간 정확도 미검증. |
| Red Light, Green Light | 3초 green / 2초 red, 400 ms 반응 여유, 완전한 red stop 1회 이상 후 green에서 finish 영역 400 ms 확인. `finish_time`, cue부터 finish 확인까지의 `scoreMs`, 짧을수록 좋음. | 전용 규칙 15개 + 공통 규칙; target geometry와 store 공유. | 실제 stop/go 전체 게임 평가 0건. | 합성 stop/go·경계시간·거절 검증 통과. 실제 이동/카메라 흔들림 구분과 완주시간 미검증. |

점수 단위는 **정수 밀리초(ms)** 이며, verified 결과에서 `floor(endMs - startMs)`를 저장한다. 화면은 사람이 읽기 쉬운 초 단위로 표시할 수 있지만 저장 원본을 반올림하거나 confidence로 가중하지 않는다. 관절 confidence는 행동 정확도 백분율이 아니며, 100점 환산식도 없다. Hold/Spot의 길수록 좋은 시간과 Combo/RGL의 짧을수록 좋은 시간을 서로 같은 순위 지표로 비교하면 안 된다.

라운드 제한은 Hold 20초, Combo 30초, Spot 20초, RGL 15초다. Ready 3초는 이 게임 시간에 포함하지 않는다. 화면의 남은 시간 카운트다운과 영상 검증 후의 저장 점수는 같은 값일 필요가 없다.

## 2. 실제로 실행된 테스트 수와 범위

최신 단일 통합 실행 [jest-game-final.json](jest-game-final.json)은 **17 suites / 333 tests / 333 passed / 0 failed**다. 기존 모듈 호환성과 추가 통합/live 회귀까지 포함한 빌드 7 준비 결과다. TypeScript typecheck도 통과했다. 모든 수는 Jest의 펼쳐진 `test.each` 결과 수이며, 영상 수나 독립 표본 수가 아니다. 보고서 SHA256: `68ba2fd993331ea302b4f0389e81d527d74ce166b71b12abc46498c78d0ad5e6`.

| 테스트 파일 | 통과 수 | 주로 확인한 것 |
| --- | ---: | --- |
| [longestHoldVerification.test.ts](../../../src/__tests__/longestHoldVerification.test.ts) | 40 | Sit/Down 분리, 연속 구간, 첫 hold, break, cap/manual stop, unknown 최소 기록, 움직임·타임라인 거절 |
| [longestPoseClassifier.test.ts](../../../src/__tests__/longestPoseClassifier.test.ts) | 30 | 합성 관절 기하, 좌우/비율 변환, 낮은 신뢰도·누락·잘못된 입력, v3 해부학 조건 |
| [longestHoldLive.test.ts](../../../src/__tests__/longestHoldLive.test.ts) | 19 | native PTS 기반 advisory streak, gap/역행/unknown에서 시간 부풀림 방지, 확인 전 이동 뒤 fresh anchor |
| [longestHoldCapture.test.ts](../../../src/__tests__/longestHoldCapture.test.ts) | 9 | native recording 시작→Ready→cue clock, 취소·지연·timeout·조기 종료 |
| [longestHoldRecords.test.ts](../../../src/__tests__/longestHoldRecords.test.ts) | 21 | 원본 결과만 저장, 계정/강아지 scope, 중복, write 실패, 버전 호환, 최소 구간 저장 |
| [longestHoldRealVideo.test.ts](../../../src/__tests__/longestHoldRealVideo.test.ts) | 6 | 보존된 실제 native 입력 회귀: Down 정상 1, 반대 stance 1, 부정 종류 4 |
| [holdValidationEvaluator.test.ts](../../../src/__tests__/holdValidationEvaluator.test.ts) | 20 | 평가 집계, 독립 GT/provenance, 오류/unknown 분리, prefix 저장과 거절, 파일 재시작 검수 |
| [soloGameVerification.test.ts](../../../src/__tests__/soloGameVerification.test.ts) | 41 | Combo 9 + Spot 6 + RGL 15 + 영역 공통 3 + 시간/출처/불변 결과 공통 8 |
| [soloComboLive.test.ts](../../../src/__tests__/soloComboLive.test.ts) | 13 | advisory cue 진행, 중단 후 재관측, 잘못된 순서 안내, 과거 gap/PTS 재사용 방지 |
| [soloTargetGeometry.test.ts](../../../src/__tests__/soloTargetGeometry.test.ts) | 16 | aspect-fill·미러링 좌표, 4각 포함, 교차/좁은 영역 거절, native scan 응답 검증 |
| [soloGameRecords.test.ts](../../../src/__tests__/soloGameRecords.test.ts) | 19 | 3게임 기록 값/config 보존, scope·중복·취소·재시도, 손상/복제 결과 거절 |
| [soloGameplayIntegration.test.ts](../../../src/__tests__/soloGameplayIntegration.test.ts) | 6 | 5가지 게임/stance의 capture→metadata→검증→저장 연결, 취소/retake |
| [soloGameNativeNegativeReplay.test.ts](../../../src/__tests__/soloGameNativeNegativeReplay.test.ts) | 5 | 기존 실제 관절의 제한된 static/no-dog 부정 회귀 |
| [soloRecording.test.ts](../../../src/__tests__/soloRecording.test.ts) | 16 | review ID, take 교체, 늦은 cleanup, cache video 밖 경로 삭제 거절 |
| [soloTrackingGeometry.test.ts](../../../src/__tests__/soloTrackingGeometry.test.ts) | 31 | bounding-box crop/미러링, native event 검증, 잘못된 크기·confidence·시각 처리 |
| [soloRoundController.test.ts](../../../src/__tests__/soloRoundController.test.ts) | 17 | 기존 recording controller의 countdown/stop/중단/늦은 파일/재시도 호환성 |
| [soloFramingGuide.test.ts](../../../src/__tests__/soloFramingGuide.test.ts) | 24 | advisory 프레이밍, 일시 손실·stale/역행·낮은 신뢰도에서 가짜 확정 안내 방지 |
| **합계** | **333** | 독립적인 실제 강아지 333회 실험이 아님 |

실제 입력 회귀 6개는 기존 개발 영상 5개를 재사용한다. 특히 네 부정 테스트는 각각 Sit/Down 두 요청을 검사한다. 이 수를 6개의 새 영상 또는 추가 독립 검증으로 계산하지 않는다. `redGreenLight.test.ts` 등 저장소의 다른 테스트 파일은 이 최종 333개 보고서에 포함되지 않으므로, 존재한다는 이유만으로 이번 통과 수에 더하지 않았다. 기존 `soloRoundController`의 테스트는 호환성 검사이며, 새 verified 게임의 Ready 전에 녹화하는 `longestHoldCapture` 흐름과 혼동하지 않는다.

### 빌드 7 준비 중 추가한 좁은 통합·회귀 검사

기존 [jest-final.json](../solo-games-2026-11-11/jest-final.json)의 **11 suites / 230 passed**는 이전 이력으로 보존한다. native 담당자는 먼저 다음 세 모음 30개를 scoped 실행했다(19개와 11개로 나누어 실행). 그중 15개는 기존 Hold live와 겹쳐 **새 고유 사례는 15개**였다. 이후 위 최신 통합 실행은 230 + 새 15 + 기존 recording/tracking/controller/framing 호환성 88 = **333개를 한 번의 17-suite 실행으로 재확인**했다. 아래 수를 최신 333개에 다시 더하지 않는다.

| 추가 실행 | 통과 수 | 무엇을 연결했는가 | 한계 |
| --- | ---: | --- | --- |
| [soloGameplayIntegration.test.ts](../../../src/__tests__/soloGameplayIntegration.test.ts) | 6 | Sit/Down/Combo/Spot/RGL 각 1개: 실제 capture controller→recording registry→verifier→write 실패/재시도/중복/reload/scope. 별도 1개: 취소→retake metadata 분리. | native clock·관절·파일·스토리지는 합성/모의. React Native 화면·Vision·iPhone은 실행하지 않음. |
| [soloGameNativeNegativeReplay.test.ts](../../../src/__tests__/soloGameNativeNegativeReplay.test.ts) | 5 | 기존 실제 static Sit/Down으로 Combo 미완료 2개; 실제 no-dog로 Spot/RGL 무점수 2개; 같은 no-dog로 Hold 양 stance 무점수 1개. | 원본 개발 영상의 기존 관절 재생. 새 inference/독립 영상 없음. 영역은 임의 polygon이며 실제 매트 GT가 아님. |
| `longestHoldLive.test.ts` | 19 (새 4개) | 확인 전 움직인 Sit/Down의 fresh anchor 2개, 반복 이동 시간 합산 거절 1개, 이미 확인된 hold 뒤 이동을 새 hold로 숨기지 않음 1개. | advisory live 회귀. frozen 기록용 classifier/verifier/score 규칙 변경 없음. |

추가 통합 테스트 이름은 다섯 게임 각각 `native cue metadata flows through recorded review, bounded verification, failed-save retry and reload`이며, 취소 검사는 `cancelled capture cannot create a review ID, and a later retake owns its own metadata`이다. 3100 ms의 0이 아닌 movie cue와 350 ms uncertainty를 실제 metadata로 전달하고, Hold/Spot 관측은 3450 ms 이후, Combo/RGL speed 시작은 원래 3100 ms로 유지되는지 확인한다. 저장 실패 때는 record가 없고, 같은 원본 결과/recording ID로 재시도한다. 새 store instance reload는 같은 메모리 adapter이며, 별도 프로세스 파일 durability는 4절의 독립 하네스 근거를 사용한다.

추가 actual-native 부정 테스트는 **제한된 거절 사례**를 보탠다. Combo·Spot·RGL의 정상 실견 전체 round 수는 여전히 0이다. 새로운 영상 5개를 더한 것이 아니므로 실제 corpus도 여전히 21개다.

### Longest Sit / Down의 핵심 통과 조건

- `confirms a hold then backdates the start and excludes unobserved time before the break`: 합성 구간 500–2000 ms를 정확히 1500 ms로 기록.
- `verifies down independently and does not award it for standing`: Down 정상 입력과 서 있는 부정 입력을 분리.
- `slow cumulative translation cannot earn a stationary hold even when each frame resembles Down`: 조금씩 이동하는 입력을 누적 비교해 거절. 작은 bounded jitter는 별도 정상 테스트에서 허용.
- `does not bridge ... within an established hold`: 누락/낮은 confidence는 마지막 명확한 prefix까지만 최소값, 다중 개/타임라인 gap은 거절.
- `uses the first confirmed hold even when a later hold is longer`: 같은 영상의 후반 긴 구간으로 점수를 바꾸지 않음.
- `explicit manual ending stores only a fully observed hold minimum` 및 cap/unknown-ending 테스트: 수동 Stop, 시간제한, 시야 상실의 reason과 capped 상태를 구별.
- `too-short evidence remains unclear and cannot be stored`, `no-dog evidence remains unclear and cannot be stored`: 600 ms 미만 prefix 또는 활성 hold 중 개 사라짐으로 점수를 만들지 않음.
- `records first, then waits for native start and an actual movie clock before the cue`: 녹화 시작과 Ready의 JS 시간을 영상 cue로 임의 대체하지 않음. 단, 이는 모의 clock 기반 단위검증이며 실기기 동기화 오차 실측은 아님.

`visibility_lost`는 최소 600 ms 확인된 첫 연속 prefix의 마지막 명확한 프레임까지만 저장한다. 이후 unknown/회복된 자세를 이어 붙이지 않는다. 이미 끝난 prefix 뒤의 사라짐·gap은 조기 반환 후 검사하지 않을 수 있으므로, 저장 기록은 **영상 전체의 완전한 관측 인증**이 아니다. 이 차이는 정상 자세의 실제 전체 유지시간보다 훨씬 짧은 점수로 나타날 수 있다.

### Combo의 전용 9개 규칙 테스트와 live 13개

9개 규칙 테스트의 실제 이름은 다음과 같다. 정상/부정 입력이 한 테스트 안에 함께 있을 수 있으므로 이를 9개의 독립 정확도 표본으로 해석하지 않는다.

1. `requires exactly three ordered supported tricks; nonconsecutive repetition is allowed`
2. `confirms three trick dwells in order and measures from the cue` — 합성 순서가 1750 ms에 완료됨.
3. `does not turn an unsupported or unclear pose into Stand`
4. `requires a fresh transition for a nonconsecutive repeated trick`
5. `a sustained wrong next trick rejects the ordered combo`
6. `short poses and unknown interruptions do not combine into a confirmed trick`
7. `combo cannot cross native unknown evidence`
8. `combo cannot cross multiple evidence`
9. `a bounded geometric transition can precede a separately observed next dwell`

live tracker의 13개는 native PTS에서 동작당 400 ms를 새로 관측해야 cue를 넘기고, unknown/개 없음/다중 개/weak joints 및 gap 뒤 현재 dwell만 초기화하며, 이미 표시한 cue를 보존하는지 검사한다. 대표 회귀는 `a historical sample gap no longer poisons all later live progress`와 `wrong-order guidance does not advance the prefix or erase completed cues`다. **live 완료 표시는 advisory이며 저장 권한이 없다.** recorded-video verifier가 다시 전체 규칙을 확인한다.

### Spot의 전용 6개 및 영역 공통 3개

- `Spot measures only the longest continuously observed four-paw segment`: unknown 전후를 합산하지 않고 합성 입력의 긴 구간 750–1500 ms만 750 ms로 저장.
- `Spot does not join two short observed pieces over an unknown frame`: 각각 짧은 조각을 합쳐 최소시간을 넘기지 않음.
- `Spot does not infer a fourth paw when outside / missing / weak / multiple`: 네 가지 부정 입력에서 score가 null.
- 영역 공통 3개: `requires a convex ordered four-corner area and a known camera frame`, `polygon membership supports either winding and does not accept an outside foot`, `target aspect must match the recording, while same-aspect resizing is allowed`.

별도 geometry 16개에는 perspective 영역의 bounding box 안이지만 실제 polygon 밖인 점 거절, edge tap 시 guide 범위, 앞 카메라 미러링의 역변환, 교차/너무 좁은 영역 거절 등이 포함된다. 이는 수학적 좌표/입력 계약 검사다. 실제 발 관절 검출이나 매트 segmentation 정확도를 측정하지 않는다.

### Red/Green의 전용 15개

| 테스트 이름/묶음 | 펼쳐진 수 | 확인한 정상·거절 조건 |
| --- | ---: | --- |
| `Red/Green requires outside start, progress, still red phases and a green finish dwell` | 1 | 합성 정상 완주 6375 ms, 완전한 red stop 1회 |
| `Red/Green compares cumulative displacement against the red anchor, not just adjacent steps` | 1 | 조금씩 이동해 red 검사를 우회하지 못함 |
| `motion during the 400ms reaction grace is not counted as a red violation` | 1 | 반응 여유 안의 움직임 허용 |
| `head and tail-tip gestures do not become whole-body motion` | 1 | 코/꼬리끝만 움직인 정상 입력 허용 |
| `Red/Green does not score unknown / multiple / camera jump / dimensions` | 4 | 네 가지 불명확 입력에서 score null |
| `starting at the finish or merely staying outside cannot win` | 1 | 시작부터 finish 안 또는 도착하지 않은 입력 거절 |
| `an arrival that never holds for 400ms on green does not finish` | 1 | 짧게 진입한 것만으로 완주 처리하지 않음 |
| `motion near an uncertain red boundary cannot be called either a valid stop or a definite violation` | 1 | cue 불확실성이 겹친 경계 이동은 unclear |
| `an early green arrival cannot skip the required complete red stop` | 1 | 첫 green에 바로 들어가 stop 규칙 우회 불가 |
| `movement after the nominal red end but before its latest possible end cannot escape the stop check` | 1 | cue 오차 구간 끝까지 경계 확인 |
| `a position change between the last red sample and first green sample is not silently ignored` | 1 | 경계 사이 위치 도약을 무시하지 않음 |
| `a complete uncertain-clock stop can finish only once green is certain` | 1 | 충분히 멈춘 뒤 확실한 green에서만 완주 |

공통 8개는 cue uncertainty 750 ms의 관측 gate와 보수적인 speed score, 중복 PTS, sample gap, 잘못된 native source, 음수 cue, 영상 밖 end, 뒤쪽 증거 누락, immutable 원본 결과를 확인한다. 예를 들어 관측을 750 ms 늦춰 시작하더라도 speed score 시작은 원래 cue로 유지하여 점수를 인위적으로 빠르게 만들지 않는다.

## 3. 실제 강아지 영상 21개의 방법과 결과

실제 영상→생산 Swift extractor의 Apple Vision 관절/개체 수/PTS→생산 TS classifier/verifier→생산 store를 호출했다. 이는 macOS에서 저장 영상을 분석한 경로이며 iPhone 카메라의 full app run은 아니다. 실제 cue가 있는 전체 게임 영상 대신 사전에 고정한 평가 시간창을 사용했다. 라벨은 모델 결과를 보지 않은 단일 에이전트의 시각 검토이며 전문가 공동판정이 아니다.

**18개 개발 영상 + 3개 독립 reserve = 21개 고유 영상**이다. 처음 9개, v2 첫 9개, 합친 18개, reserve 결과를 모두 더하면 동일 영상을 중복 집계하게 된다.

| 근거 | 정상 영상 점수 부여 | 부정 영상 오수여 | 자세 분류/시간 결과 |
| --- | --- | --- | --- |
| v3, 소비된 개발 18개 | 2/9 | 0/9 | known GT 284프레임 중 169개 분류, coverage 59.51%. 실제 시간 기록 2개. 개발 중 본 자료라 독립 성능 아님. |
| v3, 첫 독립 reserve 3개 | 0/2 | 0/1 | 45프레임 중 1개만 분류, coverage 2.22%. 모두 unclear. 시간 오차 산출 불가. |

개발 자료에서 분류한 known GT 프레임이 169/169 일치하더라도 115개의 abstention과 놓친 정상 영상 7개를 제외한 조건부 수치다. reserve도 1개 분류가 맞았다는 이유로 “100% 정확도”라고 표현할 수 없다. 부정 사례에 점수가 없었다는 결과 역시 충분한 거절 인식과 전부 unknown인 경우를 구분해야 한다.

| 실제 저장된 개발 사례 | GT 구간 | 저장 구간/점수 | 오차와 의미 |
| --- | --- | --- | --- |
| `down-sofa-b` | 0–2500 ms | 0–2400 ms / 2400 ms, capped, recording_ended | −100 ms, 경계 불확실성 125 ms 안. |
| `v2-down-shepherd` | 0–3000 ms | 1066.667–2400 ms / 1333 ms, capped, visibility_lost | −1667 ms. 125 ms 경계 오차 밖의 큰 누락이며 전체 hold 정확한 계측 성공이 아님. |

이 두 사례만의 평균 절대 duration 차이는 883.5 ms다. 놓친 정상 7개를 포함한 전체 정확도처럼 사용할 수 없다. 독립 reserve는 verified interval 자체가 없으므로 duration error, cap 정확도, 정상 점수 저장 정확도는 추정할 수 없다.

이전 첫 v2 heldout은 정상 0/4, 부정 오수여 1/5로 실패했으며 그 원본도 보존되어 있다. 걷는 개의 잘못된 Down 1866 ms를 생산 store가 받아들였던 사실은 **저장 계약 통과가 AI 판정의 정답을 보증하지 않음**을 보여준다. v3에서 해당 개발 영상 오수여는 없어졌으나, 수정에 사용한 자료라 독립 성공으로 바꾸어 부르지 않는다.

근거: [18개 최종 보고서](../hold-calibration-v2-2026-11-11/regression-v3-final-report.json), [개발 결과 해석](../hold-calibration-v2-2026-11-11/regression-v3-final-findings.md), [첫 reserve 보고서](../hold-calibration-v2-2026-11-11/reserve-v3-first-report.json), [reserve 해석](../hold-calibration-v2-2026-11-11/reserve-v3-first-findings.md), [실패한 v2 첫 보고서](../hold-calibration-v2-2026-11-11/heldout-first-report.json).

## 4. 저장 검수와 실제 기기 저장의 차이

최종 [synthetic-storage-v3-report.json](../solo-games-2026-11-11/synthetic-storage-v3-report.json)은 **각 게임당 정상 합성 trace 1개**를 실제 production verifier에 넣고, 그 원본 verified 결과를 production store로 저장했다. 점수를 임의의 객체에 써 넣어 성공 처리한 테스트가 아니다. 관절 입력 자체는 합성이므로 실견 정확도 증거는 아니다.

| 게임 | 합성 정상 score | 양성/거절 입력 및 저장 검수 | 결과 |
| --- | ---: | --- | --- |
| Combo | 2500 ms, uncapped | 원본 verified 저장, genuine unclear 및 clone 거절, 취소/중복/scope/write 실패 | 15 checks, 4 processes 통과 |
| Spot | 1000 ms, capped | 같은 계약, 실제 config/polygon과 구간 보존 | 15 checks, 4 processes 통과 |
| RGL | 6875 ms, uncapped, completedRedStops=1 | 같은 계약, finish metric과 red evidence 보존 | 15 checks, 4 processes 통과 |
| **합계** | 서로 다른 게임의 시간은 비교하지 않음 | **3게임 / 45 checks / 12 별도 프로세스** | 모두 통과 |

새 프로세스에서 reload → 같은 recording ID 재시도 → 실제 파일 adapter write 실패 유발 → 다시 새 프로세스에서 기존 바이트/기록 보존을 확인했다. 계정/강아지 scope가 다르면 빈 기록이며, 임의 PB를 만들지 않았다. 재시도 중 소유자 변경은 awaited read 후 write 직전 guard로 거절한다. 기록 v1과 현재 `solo-evidence-v2`를 읽되 같은 ID를 새 규칙으로 덮어쓰지 않는다.

실제 영상 21개에서도 store audit을 실행했다. 개발 18개는 40 프로세스(정상 점수 2개 save/reload/idempotency/실패복구 + 나머지 16개 저장 거절), reserve 3개는 6 프로세스에서 저장 거절을 확인했다. **Node 파일 adapter 검수이며 iPhone AsyncStorage, 앱 강제 종료 중 저장, 서버 업로드/DB 검증은 아니다.** 실제 사용자 기록은 사용하거나 수정하지 않았다.

## 5. UI·네이티브 실행·빌드 증거의 구분

| 층위 | 실행된 확인 | 확인하지 않은 것 |
| --- | --- | --- |
| 새 3게임 UI | 실제 앱 web rendering 15개 관측. 390×844 / 320×700, 순서 선택, target lock, Ready, Stop recording/카운트다운, 실제 web unsupported 경로. | live/camera 화면은 명시된 개발 fixture. 녹화·AI·저장 성공을 실행하지 않음. RGL 실시간 cue 정확도나 화면 timer drift 실측 아님. |
| Hold UI | 관측 JSON 6개 상태: 390/320 holding, Ready, Sit cue, instructions, 실제 web unsupported 경로. | fixture 시간은 정지된 렌더 값. iPhone 영상/오디오 cue 또는 VoiceOver 확인 아님. |
| Swift pose 추출 | 실제 21개 영상에서 native 출력 확보, production extractor 소스 hash 결합. | iPhone에서 같은 모델 출력이 나옴을 보증하지 않음. native `pose` 반환은 Sit/Down 정답이 아님. |
| Swift target detector | 정확한 production detector를 macOS에서 컴파일하고 9개 영상에서 실행, schema 9/9 통과. | 임의 center tap이며 GT target boundary 없음. 사각형 탐색/매트 semantic segmentation 정확도 0건 측정. 후보 없음도 정상 smoke 결과. |
| 타입/JS 번들 | 최종 typecheck 통과, iOS JS export 5972 modules 통과. 개발 서버의 iOS manifest와 실제 JS bundle도 HTTPS 200. | JS export/HTTP 응답만으로 기기에서 앱이 실행되거나 번들이 정상 동작한다고 보증하지 않음. |
| Expo camera patch | 깨끗한 패키지 baseline에 11개 patch 파일 replay 및 결과 일치. 이후 빌드 7 네이티브 컴파일 성공, IPA에 fixed-preview-orientation marker 포함 확인. | physical rotation과 preview/movie 좌표 정합, runtime capability 값은 아직 실기기 미검증. |
| 빌드 7 IPA | EAS FINISHED. arm64/iphoneos/build 7, development launcher, native marker 10/10, 바이너리 18개·필수 @rpath 67개/ExpoModulesJSI 포함, 등록 기기 1대 유지. | 정적 아티팩트 검수. Windows에서 codesign/CMS 암호학적 검증이나 실제 iPhone 설치·launch·안정성을 확인하지 않음. |
| 개발 서버 | manifest HTTPS 200, iOS JS bundle HTTPS 200, 29,413,069 bytes. 개발 클라이언트용 연결 URL 준비. | 검사 당시 서버 전달 확인이며 iPhone 접속 성공 아님. development client IPA에는 embedded JS bundle이 없고 실행 시 Metro를 사용. |

근거: [기존 UI/JS checks](../solo-games-2026-11-11/final-checks.json), [3게임 UI 관측](../solo-games-2026-11-11/ui-observations.json), [Hold UI 방법/한계](../hold-validation-2026-11-11/UI-QA.md), [target native smoke](../solo-games-2026-11-11/native-target-scan/native-target-scan.json), [빌드 7 결과](build-result.json), [IPA 검수](ipa-audit.json), [개발 서버 응답](development-server.json).

기존 build 6에는 `pawsFixedPreviewOrientationVersion: 1`이 없어서 Spot/RGL target recording을 차단한다. 완료된 build 7에는 해당 capability 등록명과 native scanner가 포함되어 iPhone 검증의 전제가 마련되었다. marker 포함은 runtime 값의 확인이 아니며, 컴파일 완료만으로 preview/movie 정합이나 스캔 결과가 실기기에서 맞다고 결론 내리지 않는다.

## 6. 빌드 7 설치 후 실행할 게임별 실기기 절차 — 아직 결과 없음

아래는 제안된 다음 검수 방법이다. 완료 체크가 아니며, 실견 판정이 실패하면 그대로 미수여/오수여 및 영상을 기록해야 한다. 현재 인식 한계를 숨기기 위해 fixture 점수로 대체하지 않는다.

| 게임 | 정상 시나리오 | 부정/중단 시나리오 | 비교해야 할 근거 |
| --- | --- | --- | --- |
| Sit/Down | 같은 개의 Sit과 Down을 각각 선택, Ready 뒤 자세 유지, Stop으로 종료 및 20초 cap 종료를 별도로 녹화. 측면·발/몸 전체가 보이는 고정 카메라. | 반대 자세, stand, 짧은 유지, 시야 가림, 개 이탈, 두 마리, 카메라 이동. | 수동으로 독립 표시한 cue/첫 자세/마지막 명확한 자세와 실제 PTS/heldMs. 정상 저장률·부정 오수여·abstention·duration 오차를 모두 보고. capped는 최소값으로 비교. |
| Combo | 선택한 3개 순서를 각각 충분히 유지, 비연속 반복 순서(Sit→Down→Sit)도 별도 실행. | 잘못된 다음 순서, 한 동작 생략, 짧게 스침, 가림/다중 개, 이전 pose 계속 유지. | 화면 cue 진행은 advisory로 별도 기록. 최종 영상에서 각 dwell 순서/시간과 score 비교. live 완료를 최종 verified로 간주하지 않음. |
| Spot | 매트를 tap→검출 제안 확인/수동 조정→lock. 네 발이 들어간 뒤 2개 이상 길이의 체류 구간을 녹화. | 한 발 밖, 발 가림, 경계 가장자리, target 이동, 카메라 회전/viewport 변경, 스캔 취소 후 늦은 응답. | preview corner와 실제 저장 영상의 corner overlay 일치, 수동 네 발 포함 구간과 최장 연속 score 비교. unknown 구간 합산 금지. |
| RGL | outside 시작→green 이동→완전한 red stop→다음 green에서 finish dwell 후 Stop. | red에서 조금씩 이동, grace/boundary 부근 이동, 첫 green에 일찍 finish, 처음부터 inside, finish에 짧게 스침, camera pan. | 화면 light/영상 cue clock/실제 이동 시각을 함께 기록. 반응 여유와 cue 불확실성을 포함해 위반/unclear를 구분. 적어도 1회 red stop evidence 확인. |

공통으로 권한 거절/허용, camera warmup, Ready 취소, 앱 background/foreground, review 중 뒤로가기, account/dog 변경, retry, 앱 재시작 후 같은 ID 중복 저장, 저장 실패 안내와 재시도를 실제 기기에서 확인해야 한다. 타깃 게임은 camera restart/관측된 viewport·영상 크기 변경 뒤 영역 무효화를 확인한다. **모든 기기 물리 회전을 자동 감지하거나 기존 영역을 자동 해제한다고 보장하지 않는다.** 물리 방향을 바꾸어 촬영할 때는 먼저 새 영역을 선택하고 preview와 저장 영상 좌표 계약이 맞는지 비교하며, lock 뒤에는 카메라를 고정한다. 늦게 도착한 스캔/분석 응답이 새 화면·새 강아지 기록에 적용되면 실패다.

실기기 raw 결과와 GT가 아직 없는 항목은 정확도 %를 채우지 않는다. 이후 인식 규칙 개선에 사용한 영상은 개발 자료로 전환하고, 새 독립 영상에서 소스/라벨을 먼저 freeze한 뒤 평가해야 한다.

설치 후 상세 실행표는 [iPhone test plan](iphone-test-plan.md)에 있다. [native preflight](native-preflight.md)는 빌드 완료 전 소스/호스트 검토 이력으로 보존하며, 그 문서의 당시 컴파일 미검증 상태는 위 빌드 7 완료 아티팩트가 갱신한다. 물리 기기 미검증 상태는 그대로다.

## 7. 남은 핵심 공백과 이번 문서 작업의 범위

1. **인식:** 독립 Sit/Down 정상 2개 모두 missed. 다양한 개체·각도·가림에 대한 source 관측과 해부학 판정의 일반화가 부족하다. 단순 threshold 완화로 검증 성공을 만들지 않았다.
2. **새 3게임 실견 평가:** ordered action, 네 발 영역 포함, red stop/green finish의 실제 전체 round corpus가 없다. 기존 21개 자세 클립을 이 게임들의 통과 근거로 사용할 수 없다.
3. **좌표/동작:** target rectangle detection은 semantic mat recognition이 아니다. slow camera pan과 개 이동을 pose만으로 완전히 분리하지 못한다. 고정 카메라와 사용자 boundary 확인이 필요하다.
4. **기기/시계/저장:** 실제 iPhone camera frames/cue delay, orientation, background lifecycle, AsyncStorage persistence, 발열/성능, VoiceOver는 현재 자료로 완료 판정할 수 없다. 새 빌드 설치 후 확인 대상이다.

이번 문서 작성자는 기존 아티팩트·최신 333개 JSON·테스트 이름/개수를 직접 대조했고, 추가 통합 6개·실제 입력 부정 회귀 5개·live 회귀 4개와 기존 호환성 88개의 관계를 구분해 반영했다. frozen 생산 판정 규칙은 변경하지 않았다. 핵심 미검증 항목은 실제 영상 및 기기 관측이며, 단위 테스트 통과 수를 늘려 그 공백을 완료로 바꾸지 않는다. 문서 작성자가 별도 중복 테스트 실행이나 commit/push/merge/deploy를 수행하지 않았다.
