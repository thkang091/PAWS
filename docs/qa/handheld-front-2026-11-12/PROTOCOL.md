# 정면 핸드헬드 강아지 판정 검증 프로토콜

활성 프로토콜: `handheld-front-0-60-v1` · 작성일: 2026-11-12.

**현재 새 촬영 조건에 대한 게임 수용 검증은 성립하지 않았다.** `acceptanceEstablished: false`를 유지한다. 측면 영상의 결과, 합성 관절 테스트, 안내문 변경, capture metadata 통과는 이 상태를 바꾸지 않는다. 기존 보정 영상과 그 결과는 새 프로토콜의 개발·평가 근거로 재사용하지 않는다.

## 1. 실제 사용 조건

보호자가 평소처럼 휴대폰을 손에 들고 강아지 앞에서 촬영한다. 카메라 광축이 수평인 방향을 0°로, 아래쪽을 양수로 정의하며 목표 pitch는 0–60°다. 전신을 가능한 한 화면에 담되, 측면 촬영·삼각대·네 발의 동시 가시성을 기본 촬영 요구로 두지 않는다. 몸에 가려진 뒷다리, 긴 털, 보호자의 손, 움직이는 프레이밍을 정상 사용의 일부로 포함한다.

사용자가 정면의 yaw 범위를 수치로 지정하지는 않았다. 운영상 평가 범위는 **강아지 몸통의 정면에 대한 카메라 상대 yaw −45°부터 +45°**로 가정한다. 머리만 카메라를 바라보는 측면 몸통은 정면으로 세지 않는다. 이 가정과 실제 분포를 보고서에 남기고, 정면 ±15°와 앞쪽 사선 구간을 구분한다. 범위 밖 회전은 별도 스트레스 사례로 보존한다.

전화기의 pitch와 강아지를 내려다보는 시선의 elevation은 다를 수 있다. 광축 pitch 측정에는 기기 중력 좌표와 카메라 광축의 관계를 보정한 IMU/촬영 장비 기록이 필요하다. yaw는 강아지 몸통 방향과 카메라 위치를 함께 아는 보조 촬영·측정이 필요하다. 전화기 방향 센서만으로 상대 yaw를 확정하지 않는다. 영상 한 장이나 평가 대상 2D skeleton에서 각도를 추정해 `measured`로 기록하지 않는다.

## 2. 수집과 독립 정답

- 게임 수용용 영상은 실제 휴대폰으로 준비 구간, 실제 cue, **cue 이후 끊김 없는 20초 전체 라운드**, 리뷰·저장까지 촬영한다. 원본 해상도/방향/FPS, 기기/OS, 렌즈, 앱 버전, 원본 PTS, cue 동기화 불확실성, 취소 여부를 보존한다.
- 탐색용 공개 영상은 2–6초처럼 짧아도 사용할 수 있다. 정면·핸드헬드 여부와 전체 평가 구간을 실제 영상으로 검토하되, 짧은 영상으로 20초 연속 판정이나 앱 타이밍·저장 성공을 주장하지 않는다.
- 자세 정답은 `sit / down / stand / unknown`, 개의 운동은 `stationary / moving / transitioning / mixed`로 별도 기록한다. 보행 중 지지 자세가 Stand인 프레임도 이동 중일 수 있다. Stand가 정지 성공을 뜻하지 않는다. 자세가 전환 중이거나 기타 자세여서 세 클래스 중 하나를 명확히 지정할 수 없으면 `unknown`과 상세 행동 사유를 남긴다.
- Sit은 몸통이 세워지고 뒷부분을 내려 앉은 상태, Down은 몸통을 바닥 쪽으로 낮춰 지지하는 엎드림, Stand는 몸통이 발의 지지 위에 올라온 상태로 정의한다. play bow, 웅크림, 옆으로 누움, 구르기, 점프, 다른 개, 빈 화면을 부정/기타 사례로 보존한다. 애매한 정답을 Stand로 치환하지 않는다.
- 모델 출력 전에 원본을 검토한다. 최종 수용 정답은 독립된 두 검수자가 작성하고 불일치를 조정한다. agent의 육안 검토는 `reviewerKind: "agent"`이며 사람 검수라고 부르지 않는다. 숨겨진 접촉 상태는 동기화된 보조 뷰로 확인할 수 있지만 모델 입력은 실제 사용자 전화기 영상 하나다.
- 영상/라벨/측정 자료와 모델/추출기/규칙/평가 코드의 해시를 동결한다. 첫 결과를 본 뒤 모델을 바꾸면 새로운 독립 평가 자료가 필요하다.
- 같은 강아지·원본 소스·연속 촬영·세션의 모든 잘라낸 클립과 카메라 뷰는 같은 split에 둔다. `sourceGroup`만 바꿔 동일 강아지를 학습/테스트에 나누지 않는다. 신원을 확인할 수 없는 공개 영상은 그 한계를 명시한다.
- 공개 열람 가능 여부가 상업 학습·재배포 허가는 아니다. 평가/학습/재배포 권한을 각각 기록한다.

## 3. 필수 평가 행렬

| 축 | 구분 | 확인할 실패 |
| --- | --- | --- |
| 자세 × pitch | Sit / Down / Stand × 0–20°, 20–40°, 40–60° | 9개 조합을 따로 보고하고 빈 칸을 오류 0건으로 취급하지 않음 |
| 정면 정도 | yaw ±15°, 앞쪽 사선 15–45°(좌/우) | 몸통 방향 기준, 머리 방향과 구별 |
| 카메라만 움직임 | stationary dog + 자연 손떨림·팬·기울임·거리 변화 | 정지인데 실패/시간 단축/이동 위반이 생김 |
| 개가 움직임 | moving/transitioning dog + 작은 카메라 변동 | 걸음·반쯤 앉기·play bow에 성공을 줌 |
| 둘 다 움직임 | 개와 보호자가 함께 움직이거나 개를 따라 촬영 | 화면상 위치가 같다고 실제 이동을 놓침 |
| 자연 가림 | 자기 가림, 긴 털, 손, 부분 프레임 이탈 | 관측 불가를 정상으로 채우거나 평가에서 제거함 |
| 촬영 방향/화질 | 실제 portrait와 landscape, 원본 해상도·압축·기기 | 단순 회전/리사이즈로 다른 실제 촬영 조건을 확보했다고 주장함 |
| 거리/크기 | 보호자가 가까이 서 있는 정면, 먼 거리, 이미지 내 개 크기 | 작은 개 영상이나 인위적 crop만으로 가까운 정면 사용을 대변함 |
| 환경/다양성 | 체형·크기·털 길이/색, 실내외, 배경/조명, 기기 | 동일 개·장소의 프레임 수로 다양성을 부풀림 |

각도 범위가 bin 경계를 넘으면 `cross-band`로 세며 여러 bin을 동시에 채우지 않는다. validator는 전체 [min,max] 범위를 사용한다. 20° 단일값은 `20-40`, 40° 단일값은 `40-60`이다. 시간을 나눠 평가하려면 사전 측정 라벨을 만들고 부분 구간을 전체 게임 성공 표본으로 중복 계산하지 않는다.

카메라 운동은 배경·측정된 camera pose·외부 촬영으로 검토한다. 개 keypoint의 이미지 변위만으로 카메라/개 운동의 정답을 만들지 않는다. 보정 실패를 보정 성공으로 가정하지 않는다. 현재 capture의 motion 값은 구간 전체의 요약이며 시간별 상세 motion 정답과 동등하지 않다.

거리·방향·해상도는 실제 수집 조건을 기록한다. 측정할 수 없는 거리는 추정임을 표시하고, 개의 이미지 점유율을 거리의 확정값으로 치환하지 않는다. crop·회전·리사이즈 증강은 강건성 실험일 수 있지만 실제 portrait/근거리 촬영 표본을 늘리지 않는다.

현재 동결된 단일 20초 탐색 후보는 480×360 landscape, 화면에서 작은 개, 낮은 0–30° 추정 pitch 조건이다. 전체 현대 휴대폰 사용을 대표하지 않으며 40–60°, portrait, 가까운 정면 Down 등의 증거가 비어 있다. 0–30° 추정 구간은 `cross-band`이며 측정된 0–20°와 20–40° 두 구간을 채운 것으로 계산하지 않는다. 정확한 inventory는 활성 manifest와 capture coverage로 확인하며, 후보의 존재 자체는 정확도 결과가 아니다.

## 4. capture metadata와 tier

정확한 구현은 [capture-contract.cjs](../../../scripts/hold-validation/capture-contract.cjs)를 따른다. manifest의 `captureProtocol`과 case의 `capture.protocol`은 모두 활성 프로토콜이어야 한다.

| 필드 | 허용값/조건 |
| --- | --- |
| `capture.view` | `frontal`, `front_oblique` |
| `capture.pitchDegrees` | `{min, max, method}`, 범위 0–60, method `measured` 또는 `visual_estimate` |
| `capture.yawDegrees` | 같은 구조, 범위 −45–45 |
| `capture.cameraHandling` | `handheld_confirmed`, `handheld_observed` |
| `capture.cameraMotion` | `natural_handheld`, `deliberate_camera_motion`, `none_visible`, `mixed` |
| `capture.dogMotion` | `stationary`, `moving`, `transitioning`, `mixed` |
| `capture.review` | reviewer, 파싱 가능한 reviewedAt, 비어 있지 않은 evidence 배열; `independentOfModel: true`, `reviewedBeforeInference: true` |
| `capture.reviewedRangeMs` | 유효한 start/end; cueVideoMs부터 endVideoMs까지 전부 포함 |

`handheld_confirmed`는 촬영자/장비 기록 등 손에 들고 찍었다는 근거가 있어야 한다. 화면에서 관찰한 `handheld_observed`와 구분한다. `none_visible`는 구간에 카메라 운동이 보이지 않는다는 뜻이며 고정 카메라를 handheld로 바꾸는 값이 아니다.

- **acceptance tier**: `handheld_confirmed`이며 pitch와 yaw가 모두 `measured`. 수용 검증 **후보 자격**이며 통과 판정이 아니다.
- **exploratory tier**: 검증을 통과하지만 각도나 handling이 관찰/추정에 의존한다. 탐색 결과로만 보고한다.
- 범위 밖 각도, 미검토 촬영 방식, 은퇴한 corpus, 라운드를 덮지 않는 검수 범위는 제외 사유를 보존한다.

validator는 측정 자료의 진위, 두 명의 사람 검수, 20초 길이, dog-ID split, 모든 게임 성공을 자동 증명하지 않는다. coverage 요약은 언제나 `acceptanceEstablished: false`이며 표본 수만으로 자동 통과시키지 않는다.

## 5. 지표와 최소 증거

1. 자세별 confusion matrix, precision, abstention을 포함한 recall, coverage, unknown 사유를 함께 보고한다. pitch/yaw/카메라 운동 구간과 강아지별로 나눈다. unknown을 제외한 조건부 정확도 하나로 대신하지 않는다.
2. 게임별 정상 라운드 성공/누락, 부정 라운드의 잘못된 기록 저장을 센다. 카메라만 움직이는 정지 라운드의 오실패·오위반·시간 단축을 따로 센다.
3. hold/sequence/stop/zone 경계와 점수의 signed/absolute error, 과대 기록, 원본 PTS, 정답 boundary uncertainty를 보고한다.
4. 실제 기기의 지연·프레임 누락·20초 처리, 취소/배경 전환/회전, 리뷰부터 재실행 후 저장 확인을 수행한다. macOS 저장 영상 추론과 iPhone 촬영 E2E를 구분한다.

비교를 시작할 **권장 pilot 최소 표본**은 각 자세×pitch 조합에 서로 다른 개 5마리 이상에서 나온 10개 라운드, 전체 12마리 이상, 3개 이상의 기기 계열·환경이다. 각 bin에서 카메라만 움직이는 정상 사례와 실제 이동 부정 사례를 별도로 확보한다. 이는 결함을 찾기 위한 제안 하한이며 출시 정확도 보장이 아니다.

출시 수용 기준은 모델 동결 전에 false-award 한계, 정상 라운드 recall/coverage, 시간 오차, bin별 최소 표본과 신뢰구간을 별도 사전 확정해야 한다. 예를 들어 독립적인 부정 사례에서 0건 오류로 오류율 1% 미만을 단측 95% 수준에서 뒷받침하려면 약 299건이 필요하다. 같은 개/세션 반복은 독립 가정을 약하게 하므로 개/세션 군집을 고려한다. 몇 건의 성공 예시나 0/몇 건의 false award는 이 증거를 대체하지 못한다.

필수 행렬의 빈 구간, 추정 각도만 있는 구간, 실제 전체 라운드 부족, 독립 검수 부족 또는 아래 장애물이 남아 있으면 수용은 false다. 미측정 수치는 null로 보고한다. 현재 evaluator는 shared `sit/down/stand/unknown` 프레임 판정을 평가한다. Stand 프레임을 Sit/Down hold의 부정 정답으로 평가할 수 있지만 Combo의 Stand 성공이나 실제 게임 라운드 검증과는 별개다.

## 6. 현재 알고리즘 장애물

- `posture.ts`는 관측된 목–엉덩이 2D 길이와 사지 chain에 의존한다. 정면에서는 몸통이 짧게 투영되고 뒷다리가 가려진다. image y 기반 높이 조건은 pitch/roll에 따라 달라진다. 문턱을 낮추거나 숨은 관절을 복제해 해결하지 않는다.
- `motion.ts:createDogStationaryTracker`는 고정 이미지 anchor와 발/몸통 변위를 비교한다. 카메라 운동을 개 운동과 구별하지 못하므로 정지 개의 hold를 끊거나 개를 따라 촬영할 때 이동을 놓칠 수 있다.
- `spatial.ts:hasDogMotionDiscontinuity/hasDogMoved`도 이미지 변위·크기에 의존한다. Spot/RGL polygon은 이미지 좌표에 고정되어 카메라가 움직이면 같은 실제 바닥 영역이라고 볼 수 없다.
- 현재 Spot/RGL은 네 발과 목/꼬리 뿌리 관측을 요구한다. 이는 구현 제한이며 사용자에게 요구하는 새 기본 촬영 조건이 아니다.
- 자세의 시점 변화 대응과 이동/바닥 기준의 camera compensation을 별도 검증해야 한다. RGB·관절·시간 정보 결합, 3D 추정, IMU/VIO·바닥 추적은 후보이며 적용·검증된 기능이 아니다.

안내문 변경은 이 장애물을 고치지 않는다. `longest-hold-side-view-v4`라는 규칙 이름은 기록 버전 호환을 위해 유지하며 새 조건을 통과했다는 뜻이 아니다.

## 7. 자료 출처와 한계

- [Apple Animal Body Pose](https://developer.apple.com/videos/play/wwdc2023/10045/) API는 개/고양이의 25개 2D 관절을 지원한다. PAWS의 현재 추출기·adapter는 그중 19개를 추출해 공통 schema로 사용하므로 API 전체 관절 수와 PAWS 관측 수를 구분한다. Apple은 자세·행동 해석을 개발자 알고리즘으로 구현하도록 설명하며, 정면 0–60° handheld 게임 정확도를 보장하지 않는다.
- [StanfordExtra](https://github.com/benjiebob/StanfordExtra)는 다양한 실제 개 사진의 관절/실루엣 자료다. 정면·가림 탐색에 유용할 수 있으나 각도·handheld·연속 시간 정답이 있는 게임 영상은 아니다.
- [InterPet4D 논문](https://arxiv.org/html/2607.10287v1)과 [공개 저장소](https://huggingface.co/datasets/ohicarip/interpet4d/tree/main)는 실제 사람–개 상호작용, head-mounted ego 영상과 스튜디오 다중 뷰를 다룬다. 저장소에 video/calibration이 추가되어 있다. 스마트폰 handheld와 같은 조건은 아니며 논문 split에는 같은 개가 양쪽에 있다. CC BY-NC 조건, 개별 파일과 각도/가시성을 확인해야 한다. 생성 모델의 FID는 자세 정확도가 아니다.
- [DigiDogs](https://cvssp.org/data/DigiDogs/), [MV-SyDog](https://cvssp.org/data/MVSyDog/), [SyDog-Video](https://cvssp.org/data/SyDogVideo/)는 합성 관절/카메라 다양성 연구 자료다. 실제 휴대폰 검증을 대체하지 못하고 공개 조건은 비상업 연구용이다.
- [3DDogs-Wild](https://arxiv.org/html/2406.14412v1)는 측면 보행 모션캡처에 marker 제거·배경 합성을 적용했다. “Wild”를 정면 handheld 자연 촬영으로 해석하지 않는다.
- [SuperAnimal-Quadruped 문서](https://github.com/DeepLabCut/DeepLabCut/blob/main/docs/ModelZoo.md)는 주된 측면 시점을 명시한다. TopViewMouse는 쥐 모델이며 강아지 위쪽 시점의 근거가 아니다.

최종 증거에 가장 직접적인 자료는 동의와 권한을 확보한 실제 PAWS 휴대폰 촬영이다. 공개 영상은 탐색용으로 활용하되 없는 angle·기기·독립성 근거를 추정으로 채워 수용 영상으로 올리지 않는다. 확인한 자료 중 새 조건을 그대로 통과한 완제품 “모든 각도 강아지 AI”의 근거는 없다.

## 8. 실행 경로

명령과 manifest는 [evaluate.README.md](../../../scripts/hold-validation/evaluate.README.md)를 따른다. 활성 manifest는 `scripts/hold-validation/data-handheld-front-v1/manifest.json`이다. 새 조건으로 검토한 사례만 담고 기존 자료를 이름만 바꾸어 옮기지 않는다.

`stage-handheld-native.cjs`는 업로드용 사본과 감사를 만든다. 클라우드 제출이나 추론 성공 자체가 게임 수용 검증은 아니다. Windows의 `--validate-only`는 파일/metadata 점검만 하며 Apple Vision 실행에는 macOS가 필요하다.
