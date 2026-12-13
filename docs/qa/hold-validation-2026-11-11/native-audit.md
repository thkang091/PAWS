> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# Longest Hold 네이티브 분석 독립 검수 — 2026-11-11

실제 영상 9개에 대해 앱의 **수정하지 않은 `HoldPoseExtractor.swift`**를 EAS macOS 작업에서 실행한 결과를 검수했다. 원본·소스·결과의 해시와 데이터 형식은 일치하고 모든 프로세스가 완료됐다. 그러나 이는 자세 판정 정확도나 iPhone 촬영 검증의 통과를 뜻하지 않는다. 특히 두 마리 영상의 23/27프레임에서 네이티브가 한 마리만 감지했다.

이 검수에서는 production 코드, 판정 임계값, 결과 JSON을 변경하지 않았다. 새 추론 작업을 제출하지 않았고, 이미 회수된 결과와 해당 입력 파일만 검사했다.

## 실행 및 원본 확인

- 실행: 2026-11-11 17:07:05.272–17:07:32.997 UTC, macOS 26.4.1 (25E253), arm64, Swift 6.3.1.
- Apple Vision 요청 revision: animal body pose 1, animal recognition 2. 다른 모델이나 합성 관절로 대체하지 않았다.
- 원본 런 기록: `.expo/hold-validation-final-artifact/native/native-run.json`. 보존본: [native-output/native-run.json](native-output/native-run.json).
- `extractorSha256`: `89e0147d6960f20ecaf0896b571b33827f5432ef9e979f9695811f3cd5ffc85b`. 현재 production 파일, iOS build 6 업로드 보존본, 이번 macOS 업로드 보존본, 런 기록 및 9개 결과 envelope가 일치한다.
- `manifestSha256`: `775e156198b422e58c58176271121399efeaaeab191ddeac627da28d777556e2`. 현재 manifest, 업로드 보존본 및 런 기록이 일치한다.
- `harnessSha256`: `6b15519b3614af5ea6a31d9e1496746c61d0579c4cb35b1269a219c695611379`. 현재 Swift 진입점과 런 기록이 일치한다.
- 입력 9개 모두: 로컬 영상과 업로드 보존 영상의 SHA256 = manifest SHA256 = 런 기록 `videoSha256` = 결과 `inputVideoSha256`.
- 결과 9개 모두: 원본 아티팩트 및 `.expo/hold-validation-results` 복사본의 SHA256 = 런 기록 `analysisSha256`. 별도 보존본 확인은 [native-artifact-audit.json](native-artifact-audit.json) 참고.

이 일치는 추론에 사용된 **소스 파일의 동일성**을 확인한다. macOS 실행 바이너리가 iOS 앱 바이너리와 같다는 의미는 아니다.

## 프레임과 시간 데이터

아래 수치는 평가 시간창으로 자르기 전 **raw 전체**이다. `pose`는 관절 관측을 반환했다는 뜻이며 Sit/Down 성공 판정이 아니다.

| 영상 | 영상 길이 ms | 프레임 | pose | unknown | animalCount 분포 | 마지막 PTS ms | 인접 PTS 간격 ms |
|---|---:|---:|---:|---:|---|---:|---|
| sit-platform-a | 3500 | 27 | 25 | 2 | 1:26, 2:1 | 3466.667 | 133.333 |
| down-rug-a | 3500 | 27 | 26 | 1 | 0:1, 1:26 | 3466.333 | 133.000–133.333 |
| negative-multiple | 3504 | 27 | 23 | 4 | 1:23, 2:4 | 3470.133 | 133.467 |
| sit-platform-b | 1767 | 14 | 8 | 6 | 1:14 | 1733.333 | 133.333 |
| down-sofa-b | 2500 | 19 | 19 | 0 | 1:19 | 2400.000 | 133.333 |
| negative-stand | 1000 | 8 | 5 | 3 | 1:7, 2:1 | 933.333 | 133.333 |
| negative-no-dog | 1001 | 8 | 0 | 8 | 0:8 | 934.267 | 133.467 |
| negative-occluded | 3500 | 27 | 2 | 25 | 0:2, 1:23, 2:2 | 3466.667 | 133.333 |
| sit-transition | 5500 | 42 | 29 | 13 | 1:42 | 5466.667 | 133.333 |
| **합계** | — | **199** | **137** | **62** | 0:11, 1:180, 2:8 | — | — |

평가기는 `down-rug-a`의 `endVideoMs=3450` 뒤 한 프레임을 제외하므로, 점수 보고서의 **198프레임 / pose 136개**와 다르다. 두 수치를 혼용하면 안 된다.

전체 199프레임의 시간은 유한하고 0부터 단조 증가한다. 중복·역행·음수·영상 길이 밖 PTS, 판정기의 허용 간격 218.75ms를 초과하는 간격은 각각 0개다. 출력의 `sampleIntervalMs=125`는 목표 샘플 간격이다. 실제 추출은 다음 디코딩 프레임을 선택하므로 약 133ms 간격이며 정확한 8fps 격자를 합성하지 않는다. 소스는 `CMSampleBufferGetPresentationTimeStamp`를 그대로 사용한다.

로컬 FFmpeg 7.1 `showinfo`를 이용한 독립 디코딩 PTS 대조에서 8개 영상은 모든 native PTS에 0.001ms 미만의 대응 시각이 있었다. `down-rug-a`는 별도 경계 차이가 남았다: FFmpeg의 기본 정규화 시간은 0–3433.333ms, native는 0–3466.333ms이며 중간 시각은 약 0.333ms, 마지막 시각은 약 33ms 차이가 난다. FFmpeg가 보고한 컨테이너 시작 시각은 33.008ms다. 이는 시작 시각·편집 처리 차이 가능성을 보여주지만, 원인을 확정하거나 어느 쪽의 실제 영상 제시 시각이 맞다고 단정하지 않았다. 따라서 모든 디코더의 프레임 시간 정합성이나 iPhone cue/영상 동기화가 검증됐다고 주장할 수 없다.

모든 프레임에 양수 영상 크기가 있고 0 크기의 디코딩 실패 표식은 없었다. 137개 pose 프레임은 각각 19개 관절을 반환했다. 좌표·confidence의 비유한 값과 [0,1] 범위 이탈은 0개다. unknown 62개는 빈 관절 목록을 유지했다. 낮은 confidence도 삭제하지 않고 보존되어, 총 2603개 관절 중 1289개가 현재 TS 기준 0.65 미만이다. 이 비율은 관절 정확도의 측정값이 아니다.

## 두 마리 영상의 개체 수 누락

`negative-multiple`의 원본 프레임 접촉표를 독립적으로 확인했다. 앞쪽에 큰 검은 개가 서 있고, 뒤쪽 풀 사이에 두 번째 개의 머리와 몸 일부가 보인다. 두 마리라는 원래 시각 라벨과 일치한다.

- raw 27프레임 중 **23개(85.2%)**는 `animalCount=1`, `state=pose`이다.
- 나머지 **4개(14.8%)**만 `animalCount=2`, `state=unknown`이다. 해당 PTS는 1468.133, 1735.067, 1868.533, 2002.000ms이다.
- 소스는 `max(poses.count, animals.count)`로 수를 정하며, 개체 수가 1이고 body-pose 결과가 1개이고 confidence 0.6 이상 dog recognition 결과가 1개일 때만 `pose`를 반환한다. 여러 결과를 먼저 한 개로 잘라서 생긴 현상은 아니다.
- 따라서 23개 pose 프레임은 두 Vision 요청 모두 개체를 1개만 반환했고 dog recognition 조건을 통과했다는 뜻이다. **실제 여러 마리가 있어도 모델이 추가 개체를 놓치면 단일 개체 검사를 통과할 수 있다.**
- 뒤쪽 개가 작고 풀에 가려져 있다는 시각적 상황은 확인된다. 다만 각 요청의 원본 결과 목록, 개별 bounding box, recognition label/confidence 및 개체 ID는 저장되지 않았으므로, 미검출 원인이나 두 요청이 같은 개를 가리켰는지는 확정할 수 없다.

이 영상의 pose 23개 모두 `neck` confidence가 0.65 미만(약 0.169–0.474)이므로 현재 후속 분류기의 자세 검증을 통과하지 못한다. 최종 점수가 없다는 결과를 여러 마리 감지가 성공했다는 증거로 해석해서는 안 된다. 현재 count는 실제 개체 수의 보증이 아닌 **모델이 감지한 수**이다. 반대로 single-dog 라벨 영상에서도 count=2가 나타나며, 개별 관측을 저장하지 않아 중복·오검출의 원인은 확인할 수 없다.

## 실행 오류와 관측 한계

9개 프로세스 모두 `extracted`, exit code 0, timeout false이고 런의 `errorCount=0`이다. 컴파일 오류는 없고 AVAsset `duration`, `tracks(withMediaType:)`, `preferredTransform`의 macOS deprecation 경고 3건만 있다.

각 영상의 stderr에는 동일한 한 줄 `IOServiceMatchingfailed for: AppleM2ScalerParavirtDriver`가 남았다. 실제 pose 결과가 137개 나온 점에서 전체 추론이 실행되지 않은 상태는 아니다. 이 메시지가 개별 프레임이나 성능에 영향을 주지 않았다고까지 확정하지는 않았다.

현재 production은 Vision `perform` 예외를 `unknown`, `animalCount=0`으로 변환하며 프레임별 NSError를 내보내지 않는다. 같은 형식은 정상 수행 후 무검출에서도 나온다. 따라서 **프로세스 수준 오류 0건은 확인했지만, 프레임 수준 Vision 예외 0건은 입증할 수 없다.** 특히 count=0인 11프레임은 이 둘을 구분할 수 없다. count>0인 unknown 51프레임은 요청 수행 후 gate에서 거절된 관측이다.

실제 iPhone 녹화, 실시간 callback, cue 시계 연결, 모바일 발열·배터리·지연 및 macOS와 iOS의 모델 출력 동등성은 이 작업에서 검증하지 않았다. 자세 분류와 기록 점수의 결과 및 실패 판단은 [real-video-findings.md](real-video-findings.md)와 [QA.md](QA.md)에 별도로 기록했다. 이번 검수는 분석 실행·데이터 연결을 확인하고 감지 한계를 드러낸 결과이며, 게임의 AI 검증 완료 판정이 아니다.
