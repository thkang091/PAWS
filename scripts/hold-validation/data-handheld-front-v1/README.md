# 정면·휴대폰 촬영 탐색 검증 v1

이 세트는 보호자가 손에 든 휴대폰으로 강아지를 주로 정면에서 내려다보는 사용 조건을 검토하기 위한 **탐색 표본**이다. 측정한 촬영 각도나 확인된 촬영 장비 장착 정보가 없어 제품 수용 기준을 충족한 표본은 0개다. 옆모습 기준의 과거 검증 자료는 이 세트에 포함하지 않는다.

## 현재 입력

- 원본: Fred Hassen의 [Daily dog training - iphone video](https://www.youtube.com/watch?v=pdqJVH5QIds), 2009-11-26 공개. 제목이 iPhone 촬영을 명시한다. 구체적인 기종, 촬영자와 개의 소유 관계, 마운트는 확인되지 않았다.
- 원본 131–151초의 연속 20초, 480×360 / 30fps. 음성 제거와 H.264 인코딩만 수행했다. 공간 자르기, 흔들림 보정, 프레임 보간, 속도 변경은 없다.
- 강아지 한 마리가 촬영자를 향해 서기·앉기·엎드리기를 반복한다. 촬영자의 후퇴와 배경 전체의 이동/롤 변화가 보인다. 머리 돌리기, 작은 피사체, 보도 경계의 발 가림도 입력에 유지했다.
- 내려다보는 각도 0–30°, 몸통 방향 −30–30°는 **육안으로 추정한 넓은 범위**다. 교정된 측정값이나 각 구간의 균등 표본이 아니다. 20–40° 및 40–60° 구간을 검증했다고 해석하면 안 된다.
- `handheld_observed`와 `mixed` 카메라 움직임으로 기록했다. 앉아 있는 동안 배경이 움직이는 구간도 포함한다. 휴대폰 확인과 정확한 각도를 모두 갖춘 `acceptance` 표본은 없다.

동일한 영상에 Sit과 Down 목표 규칙을 각각 적용하는 2개 케이스다. **독립 원본은 1개, 고유 영상 길이는 20초**다. 2개의 독립 영상이나 개체로 세지 않는다. 원본의 PAWS 촬영·큐 실행은 없으며 영상 시작을 평가 게이트로 사용한다.

## 정답과 동결

`manifest.json`에 시각 검토로 지정한 `stand/sit/down/unknown` 구간, 별도 움직임 구간, 첫 번째 목표 유지 구간을 기록했다. 하나의 에이전트가 8fps 시트로 검토했으며 사람/전문가가 독립적으로 판정한 정답은 아니다. 자세가 바뀌는 불확실한 경계는 `unknown`, 경계 불확실성은 125ms로 남겼다.

시각 검토와 정답·입력 선택을 새 원본의 네이티브 추론 전에 완료했다. `FROZEN.sha256`는 입력과 manifest를 고정한다. `candidates/front-round-review-1.jpg`부터 `-5.jpg`는 검토용 확대 시트이며 추론 입력은 원래 전체 프레임이다. 최초 평가 후 이 세트는 결과가 공개된 회귀/진단 자료이며 향후 조정의 새로운 독립 시험 세트로 다시 부를 수 없다.

## 후보 검토 범위와 제외 근거

기존 노출 원본을 제외한 로컬 41개 원본 ID에서 각각 첫 번째 이용 가능한 매핑 구간의 3개 시점을 점검했다. 전체 원본 41편을 모두 프레임별로 검토한 것은 아니다. `candidates/local-source-inventory.json`에 경로·원본 구간을, `local-audit-01.jpg`부터 `-06.jpg`에 초기 시트를 보관한다. 이후 가능성이 있는 구간은 더 촘촘히 검토했다. 추가 에이전트가 9개 매핑 구간을 점검한 결과도 `candidates/gap-review.json`에 남긴다.

| 원본 | 검토 결과 |
| --- | --- |
| [Kikopup: bpzvqN9JNUA](https://www.youtube.com/watch?v=bpzvqN9JNUA) | 원본 207–218초 상세 검토. 짧은 정면 서기 후보는 있으나 몸통 방향·각도 확신이 낮고 215–216초에는 두 번째 개가 나타난다. 화면 속 탁자 위 휴대폰은 촬영 장비의 증거가 아니다. 챌린지 후보로 보존. |
| [Pupford: PX0t8yosJyk](https://www.youtube.com/watch?v=PX0t8yosJyk) | 원본 117.8–130.033초 매핑의 후반은 정면 접근에 가깝지만 추정 각도 범위가 60°를 넘을 수 있고 몸 일부가 잘린다. 촬영 기기도 확인되지 않아 제외. |
| [Pupford POV: 5WMl5lYC7j8](https://www.youtube.com/watch?v=5WMl5lYC7j8) | 이동 중 측면·뒷모습이 많다. [제작자 설명](https://pupford.com/blogs/all/pov-dog-training-puppy-chewing)은 트레이너에게 부착한 카메라를 설명하므로 손에 든 휴대폰 근거로 사용하지 않는다. |
| [Zak George: kGbYT5zMRVk](https://www.youtube.com/watch?v=kGbYT5zMRVk) | 로컬 매핑 초반 8초를 2fps로 재검토. 정면 접근은 약 4.0–4.7초뿐이고 5초에는 측면·뒷모습이 된다. 2초 이상의 적합한 구간이 없어 제외. |
| [Sully: N51a_UvCXkQ](https://www.youtube.com/watch?v=N51a_UvCXkQ) | 7초 영상을 확인했으나 숲에서 엎드린 개의 뒤/옆모습이다. |
| [TenThirtyTwo: bTQBoyyD6g4](https://www.youtube.com/watch?v=bTQBoyyD6g4) | 정면·하향 구간은 있으나 제목/설명의 Mentra POV와 두 손이 등장하는 촬영 방식은 손에 든 휴대폰을 입증하지 않는다. 활성 세트에 넣지 않는다. |
| [Delightful Paws: 4iwDHQMtI8w](https://www.youtube.com/watch?v=4iwDHQMtI8w) | 대부분 훈련자와 개가 함께 나오는 제3자 측면/고정 구도다. 일부 높은 구도도 휴대 촬영 근거가 충분하지 않다. |
| [Darrens Dogz: xwynJWfrMDE](https://www.youtube.com/watch?v=xwynJWfrMDE) | 검색 후보지만 원본을 취득하지 못했다. 시각 검토나 유효성 확인을 했다고 세지 않는다. |

다른 개가 보이는 구간, 자연스러운 몸 돌리기, 범위를 넘을 수 있는 하향 각도는 후보 기록에서 삭제하지 않는다. 이번 판정 대상에 넣지 않았다는 사실과 한계를 남긴다. 선택에는 모델의 예측 결과를 사용하지 않았다.

## 재현

```powershell
node scripts/hold-validation/native/run.mjs scripts/hold-validation/data-handheld-front-v1/manifest.json artifacts/hold-validation/native --validate-only
node scripts/hold-validation/evaluate.cjs --manifest scripts/hold-validation/data-handheld-front-v1/manifest.json --output docs/qa/handheld-front-2026-11-12/baseline-replay.json
```

첫 명령의 검증 전용 모드는 추론하지 않는다. 실제 Apple Vision 추론은 고정한 앱의 Swift 추출기를 macOS EAS 작업에서 컴파일하여 저장 영상에 실행한다. iPhone 실기기 촬영/실시간 콜백/게임 전체 진행 검증과는 별개다. 실행 결과와 동결 코드 일치 확인은 `docs/qa/handheld-front-2026-11-12/NATIVE-FINDINGS.md`에 기록한다.

최초 결과 공개 후 상태는 `CONSUMED.json`에 기록했다. 동결 manifest의 `heldout`은 최초 실행 전 상태를 보존한 역사적 표기이며, 다시 실행한다고 새로운 비공개 시험이 되지 않는다. 재실행은 새 `baseline-replay.json`에 쓰고 `baseline-first.json`을 보존한다.

공개 원본의 재배포 허락은 확인되지 않았다. 사용자 승인을 받은 비공개 검증에만 사용하며 공개 재배포나 모델 학습 데이터 사용을 허가받았다고 해석하지 않는다.
