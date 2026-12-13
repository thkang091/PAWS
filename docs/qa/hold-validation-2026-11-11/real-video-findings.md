> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Longest Hold 첫 실제 영상 평가 — 2026-11-11

**관절 추출은 실행됐지만 현재 production 자세 규칙은 이 corpus에서 유효한 hold를 확인하지 못했다.** 모든 점수가 보류됐으므로 오수여 0건을 판정 성공 또는 검증된 안전성으로 해석할 수 없다. 이번 평가에서는 점수 규칙·confidence threshold·모델을 변경하지 않았다.

## 실행 및 고정 근거

- 실제 영상 9건, native extraction 성공 9건. Production `HoldPoseExtractor.swift`를 직접 컴파일해 macOS에서 Apple Vision을 실행했다.
- 환경: macOS 26.4.1 (25E253), animal body pose request revision 1, animal recognition request revision 2. **iPhone 촬영·실시간 처리·AsyncStorage 실기기 내구성 검증은 아니다.**
- Native 원본 전체: 199프레임, `state:pose` 137프레임. 고정된 round 구간에 들어가는 평가 대상은 **198프레임, native pose 136프레임**이다. `down-rug-a`의 GT 종료 3450ms 이후 프레임 1개는 제외했다.
- GT는 모델 출력을 보기 전에 source frame을 8fps로 살핀 단일 에이전트의 독립 영상 판독이다. 사람이 합의·재검수한 정답 세트가 아니며, 경계 불확실성은 manifest에 기록돼 있다.
- Manifest SHA256: `775e156198b422e58c58176271121399efeaaeab191ddeac627da28d777556e2`
- Native extractor SHA256: `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`
- Production verifier SHA256: `853a1206c0e79bf68024f0e219f365ec33858838b6e62f775ade6b6687df1a5c`
- Production record store SHA256: `5c15d35a099262eb334a7cc1fd536c02c1b015e130d0d8587fc1ba09da17c8dd`

평가기는 원본 영상 SHA256, native 출력의 입력 영상 SHA256 및 extractor SHA256을 확인했다. 제외·실행 오류는 각각 0건이다. Source 단위 calibration/heldout 분리도 유지했다. Calibration 5건, heldout 4건이며 양쪽 모두 classification coverage는 0이다.

## Baseline 결과

| 항목 | 결과 |
|---|---:|
| 실제 평가 영상 | 9 |
| 평가 프레임 | 198 |
| 명확한 GT 프레임 / 모호한 GT 프레임 | 132 / 66 |
| Native pose / native unknown | 136 / 62 |
| Production known pose / unknown | 0 / 198 |
| Known-GT classification coverage | 0% |
| Verified / unclear / not_performed | 0 / 9 / 0 |
| GT 유효 hold 중 기록 미수여 | 5 / 5 |
| GT 음성 중 잘못 수여한 기록 | 0 / 4 |
| 비교 가능한 verified hold 구간 | 0 |

분류를 수행한 known 프레임이 없으므로 **분류된 프레임의 정확도와 precision은 계산 불가(null)**다. Abstention을 실패로 포함한 known-GT 정확도는 0%다. Sit·Down을 포함해 관측된 각 known class의 recall도 0이다. 단순히 “정확도 100%, 오류 0”이라고 표현하면 잘못된 보고다.

Verified hold가 없으므로 유지 시간·시작/종료 경계의 오차(MAE, bias 등)는 **측정할 수 없다**. 시간 점수가 정확하다는 근거도 얻지 못했다. 현재 점수 계약은 `floor(endMs - startMs)`인 검증 구간의 밀리초이며, confidence 가중 점수나 100점 환산은 없다.

## Unknown 원인의 독립 확인

| 첫 차단 지점 | 프레임 |
|---|---:|
| Native 단일 동물/pose 관측 gate에서 unknown | 62 |
| Neck 또는 tailBottom 몸통 기준점이 confidence/좌표 조건을 충족하지 못함 | 134 |
| 몸통 기준점 통과 후 완전한 한쪽 관절 부족 | 1 |
| 위 조건 통과 후 geometry 조건 불충족 | 1 |

Native pose 136프레임 중 **134프레임이 몸통 기준점 gate에서 중단**됐다. 현재 production은 필요한 각 관절에 confidence 0.65 이상을 요구한다. 아래 수치는 native pose 프레임의 **관절 confidence**이며 행동 정확도나 성공 확률이 아니다.

| 양성 사례 | Native pose 프레임 | Neck confidence 최소–최대 | Neck 중앙값 | Neck ≥0.65 |
|---|---:|---:|---:|---:|
| sit-platform-a | 25 | 0.522–0.657 | 0.600 | 1 |
| sit-platform-b | 8 | 0.569–0.679 | 0.602 | 1 |
| down-rug-a | 25 | 0.372–0.508 | 0.456 | 0 |
| down-sofa-b | 19 | 0.310–0.391 | 0.366 | 0 |
| sit-transition | 29 | 0.363–0.678 | 0.572 | 3 |

Neck 하나가 threshold를 넘는 것만으로는 부족하다. 같은 프레임의 tailBottom 및 같은 쪽 다리 관절까지 조건을 만족해야 하므로, 두 몸통 기준점을 동시에 통과한 프레임은 전체에서 2개뿐이었다.

- `sit-platform-a`, PTS 2666.67ms: neck 0.657, tailBottom 0.732이고 왼쪽 관절들도 gate를 통과했다. 그러나 앞·뒷발 거리/몸통 길이 비율이 **0.314**로, 현재 최소값 **0.35**를 밑돌아 geometry가 unknown이 됐다. 이 한 프레임에서는 “관절을 추출하지 못했다”가 아닌 기하 조건의 차단임을 확인했다.
- `sit-transition`, PTS 4666.67ms: 몸통 기준점은 통과했지만 왼쪽 BackElbow 0.519, 반대쪽에도 confidence 미달 관절이 있어 완전한 측면 관절 세트가 없었다.
- `negative-multiple`은 실제 두 마리 음성 영상인데 27프레임 중 23프레임이 native `pose`/`animalCount:1`로 전달됐다. 현재는 몸통 confidence gate가 점수화를 막았다. 단순히 confidence 기준만 낮추면 다중 동물 오인 위험이 함께 바뀔 수 있으므로 별도 평가가 필요하다.
- Native `unknown` payload만으로는 관절 추론 실패와 동물 인식 confidence gate를 완전히 구분할 수 없다. `animalCount`와 state 이상을 추정해 원인을 단정하지 않았다.

## 기록 저장 검사 범위

실제 production `verifyLongestHold` 및 `createLongestHoldRecordsStore`를 호출했다. 이 9건의 결과는 모두 unclear이며, **9건 모두 production 저장 로직이 거절하고 write 0건을 유지**했다. 실제 사용자 기록에는 쓰지 않았다.

저장 어댑터는 독립된 메모리 구현이므로 기기 AsyncStorage의 성공·재시도·내구성이 실측됐다는 뜻은 아니다. 성공 기록의 idempotency, 사용자/강아지 scope 분리, 저장 실패 시 PB 미생성은 **별도 합성 하네스 테스트**에서 검증했다. 실제 영상에서 verified가 0건인 이번 측정으로 성공 기록 저장 경로까지 실증됐다고 주장할 수 없다.

평가 하네스의 합성 테스트 14개는 통과했다. 이는 분모·unknown 처리·오수여 검출·오차 계산·source/GT gate·저장 계약을 검증하며, 모델 정확도와 분리된 결과다.

## 후속 교정 방향 — 이번에는 적용하지 않음

1. 관절 종류별 confidence 분포와 시점/가림 조건을 독립 라벨 데이터로 교정한다. 하나의 동일 threshold를 숫자만 낮춰 통과시키지 않는다.
2. Front/side/oblique view와 관절 가림을 명시적으로 다루고, 그에 맞는 몸통·발 기준점과 판정 가능 조건을 검증한다. 정상 Sit에서도 앞·뒷발이 가까워지는 경우를 포함한다.
3. 실제 다중 동물을 놓치는 native 관측과 posture 판정을 분리 평가한다. 낮은 confidence를 받아들이는 변경은 음성 영상의 오수여와 함께 확인한다.
4. Calibration과 겹치지 않는 **별도 강아지·견종·촬영 환경**의 heldout 영상을 추가하고 가능하면 사람이 GT를 재검수한다. 이 9개 짧은 외부 영상은 population accuracy나 배포 준비도를 입증하지 않는다.
5. 유효 hold가 실제로 확인된 이후에만 유지 시간의 경계 오차, 최소 관측 시간 표시, 실제 기기 저장까지 다시 검증한다.

## 산출물

- `real-video-report.json`: 전체 지표, 사례별 native provenance, 관절 confidence 통계, split 및 저장 검사 결과.
- `scripts/hold-validation/data/manifest.json`: 고정된 독립 GT와 원본 영상 출처.
- `.expo/hold-validation-results/*.analysis.json`: 실제 native 출력 9개. 원본 영상과 결과의 배포 범위는 사용자 승인에 따른 비공개 평가 범위다.

재현 명령:

```powershell
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data/manifest.json --output docs/qa/hold-validation-2026-11-11/real-video-report.json
```
