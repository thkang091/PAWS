> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# 기존 9개 영상의 동물 감지 진단 — 2026-11-11

Sit-platform-a의 2533.333ms 거절 원인이 재현됐다. **같은 위치에 거의 겹치는 Cat/Dog 후보 두 개를 두 마리로 센 문제와, Dog confidence가 0.6에 못 미친 문제가 동시에 있었다.** 중복 상자만 합쳐도 이 프레임은 기존 종 분류 기준을 통과하지 못한다. 이 진단을 근거로 production 코드나 임계값을 바꾸지 않았다.

이번 작업은 이미 승인된 원본 9개 calibration 영상의 추가 진단이다. 새로운 개체 영상이나 그 라벨·모델 결과는 열람하지 않았다. 새 독립 검증은 아직 **0건**이며, 이 결과를 독립 성능 평가로 세지 않는다.

## 재현 및 실행 확인

- macOS 26.4.1 (25E253), 실행 시간 17:33:51.677–17:34:18.504 UTC.
- 9개 프로세스 모두 완료, exit 0, timeout 0. 전체 **199프레임**이 `observed`; Vision 오류, 이미지 생성 실패 및 pixel-buffer 실패는 0개였다.
- Production extractor SHA256: `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`.
- Probe harness SHA256: `6c2822618c2fca292a1d30f48754f605a80573423cf31cfac030ae859102cf6c`.
- Manifest SHA256: `775e156198b422e58c58176271121399efeaaeab191ddeac627da28d777556e2`.
- 위 세 해시는 현재 검사 대상 파일과 일치했다. 영상 9개의 probe/기존 raw 입력 해시와 결과 9개의 기록된 파일 해시도 모두 일치했다.
- 기존 raw와 비교한 199개 PTS, production state 및 production animal count는 **모두 동일**했다. 기존 pose 137프레임의 19개 관절 좌표·confidence도 전부 동일했다.

따라서 아래 원인은 이번 재실행에서 직접 관찰했고, 이전 결과도 같은 출력으로 재현됐다. 단, 다른 실행이나 iOS에서도 항상 동일하다는 보증은 아니다.

원본 아티팩트는 `.expo/hold-validation-probe-artifact/probe/`의 `probe-run.json`과 각 `*.probe.json`이다. 비교 집계는 `.expo/hold-probe-audit.json`에 저장했다. Probe는 `diagnosticsOnly: true`이며 점수 입력용 `HoldPoseAnalysis`가 아니다.

## Sit-platform-a 2533.333ms

Body-pose 요청은 관절 관측 **1개**를 반환했다. Animal-recognition 요청은 아래 두 객체 후보를 반환했다. 상자 좌표는 Vision의 normalized bottom-left 기준이다.

| 후보 | confidence | x | y | width | height |
|---|---:|---:|---:|---:|---:|
| Cat | 0.619803 | 0.532794 | 0.180401 | 0.131313 | 0.261565 |
| Dog | 0.584530 | 0.532952 | 0.187638 | 0.130238 | 0.253800 |

두 상자의 IoU는 **0.962370**이다. 기존 시각 검수에서 한 마리였던 바로 그 위치의 서로 다른 종 후보이며, 서로 떨어진 두 동물의 관측은 아니다.

현재 코드의 `max(poses.count, animals.count)`는 2를 만들고, `count == 1` 검사를 실패시킨다. 동시에 Dog confidence 0.584530이 기존 `>= 0.6` 기준에 못 미쳐 통과한 dog 후보 수도 0이다. 따라서:

- 같은 동물의 중복 종 후보를 독립 개체 수로 해석한 것은 **개체 수의 의미를 잘못 표현하는 구현 문제**다.
- 그 중복을 제거해도 이 프레임의 종 분류 불확실성은 남는다. 이를 곧바로 유효한 dog pose로 바꾸는 수정은 별도의 정책 변경이다.
- 몸통/관절 관측이 없어서 발생한 거절은 아니다. 하지만 pose가 있다는 사실만으로 종이 dog임을 확정할 수는 없다.

주변 2400ms와 2666.667ms는 각각 Dog confidence 0.659315와 0.620458로 통과했다. 이 사이의 종 분류 흔들림이 기존 단일 프레임 gate에서 unknown을 만든 것이다. 관측되지 않은 종 확신을 임의로 보간하거나 그 프레임을 점수 입력으로 대체하지 않았다.

## 기존 unknown 62프레임의 분해

여기서 dog 수는 기존 confidence 0.6 기준을 만족한 recognition 후보 수이다. Pose 수와 recognition 후보 수는 서로 다른 요청의 출력이다.

| Pose 수 | Recognition 후보 수 | 통과 dog 수 | 프레임 수 | 관찰된 거절 조건 |
|---:|---:|---:|---:|---|
| 1 | 1 | 0 | 37 | 관절은 있지만 종 분류가 dog 기준을 통과하지 못함 |
| 1 | 2 | 0 | 2 | 겹치는 Cat/Dog 후보, dog 기준도 미달 |
| 0 | 0 | 0 | 11 | 두 요청 모두 무검출 |
| 2 | 1 | 1 | 4 | 두 body-pose 관측으로 다중 개체 gate 거절 |
| 1 | 0 | 0 | 4 | 관절은 있지만 recognition 무검출 |
| 0 | 1 | 0 | 2 | body-pose 무검출 및 dog 기준 미달 |
| 1 | 2 | 1 | 2 | 겹치는 Cat/Dog 후보로 raw count가 2가 됨 |

네이티브 raw의 count=2는 총 8프레임이었다. 이 중 4개는 두 body-pose 결과이고, 다른 4개는 거의 동일한 위치의 Cat/Dog recognition 후보 중복이었다.

| 영상·시각 | 중복 상자 IoU | Dog confidence | 기존 gate |
|---|---:|---:|---|
| sit-platform-a 2533.333ms | 0.962370 | 0.584530 | dog 미달 + count 2 |
| negative-stand 400ms | 0.956151 | 0.569578 | dog 미달 + count 2 |
| negative-occluded 2133.333ms | 0.991875 | 0.629615 | count 2 |
| negative-occluded 2266.667ms | 0.992973 | 0.619666 | count 2 |

`negative-multiple`의 나머지 4개 count=2 프레임은 recognition 중복이 아니다. 각각 **pose 2개 / recognition 1개 / 통과 dog 1개**였다. 1468.133, 1735.067, 1868.533, 2002.000ms에서만 두 body-pose가 검출됐다. 실제 두 마리가 보이던 나머지 23프레임에서는 두 요청 모두 하나씩만 반환했다. 단순 bbox 중복 제거는 이 추가 동물 미검출을 고치지 못한다.

이번 probe의 모든 body-pose observation confidence는 1이었다. 이 값만으로 추가 pose를 낮은 신뢰도로 판단해 버리거나 대표 pose를 고르는 근거는 없다. 관절별 confidence와 관측 위치를 별도로 다뤄야 한다.

## 수정 범위 판단

명확한 개선 대상은 **recognition 후보 수와 실제 개체 수를 구분하는 것**이다. 향후에는 거의 같은 위치의 서로 다른 종 후보를 묶고, 해당 묶음과 pose의 공간적 관계를 확인한 뒤 `detected entity count`, `species confidence`, `pose quality`를 분리해 표현할 수 있다. 현재 코드에는 pose와 dog recognition이 동일 개체인지 확인하는 연결 검사가 없지만, 이번 자료만으로 실제 다른 개체끼리 잘못 연결된 사례까지 확인한 것은 아니다.

그 수정도 종 분류 오인·무검출·가림·실제 추가 동물 미검출을 해결하지는 않는다. 이 9개 자료에는 독립적인 고양이 거절 검증도 없으므로, Dog 기준을 낮추거나 앞뒤 프레임의 dog 라벨로 대체하는 변경의 안전성을 입증할 수 없다. 같은 위치의 서로 다른 두 동물이 겹치는 경우도 별도로 검증해야 한다.

이번 단계에서는 기존 iOS build 6와의 계약을 유지하며 production native gate, 고정된 v2 기하 분류기 및 기존 raw 결과를 변경하지 않았다. 새 네이티브 정책이 필요하면 별도 구현·빌드·검증 대상으로 다뤄야 한다.
