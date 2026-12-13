> **폐기된 촬영 전제 — 2026-11-12**
> 이 문서는 과거 측면/고정 카메라 중심 검증의 감사 기록입니다. 정면에서 내려다보는 0–60° 손촬영의 정확도·게임 성공 근거로 사용할 수 없습니다. 파생 검증 영상과 이를 쓰던 기본 회귀 테스트는 제거됐고, 이전 재현·시각화 명령은 폐기됐습니다. 현재 기준은 `docs/qa/handheld-front-2026-11-12/PROTOCOL.md`입니다. 원본 수치·소스 스냅샷은 과거 사실 확인용으로만 보존합니다.

# 실제 영상 검증 코퍼스 — 2026-11-11

`manifest.json`은 **실제 영상 9개, 평가 구간 합계 25.70초, 영상 17,162,217 bytes (16.37 MiB)**의 출처와 독립 시각 라벨이다. 모델 출력이나 측정 결과를 포함하지 않는다. 정적인 합성 관절 테스트와 별도로 사용한다.

원본에서 짧고 연속적인 구간만 잘라 오디오를 제거하고 H.264로 변환했다. AI 생성 영상·프레임 보간·의도적인 재생 속도 변경은 없다. 영상은 `.expo/hold-validation-media/`에 보관하며, 승인된 원격 실행에 필요한 복사본만 `.hold-validation-media/`에 준비한다. 두 위치 모두 Git에 넣지 않는다. 앱 런타임에는 추가하지 않는다.

## 업로드 대상 목록

| 파일 | 평가 구간 | 크기(bytes) | 독립 시각 관찰 | 분할 / 원본 |
| --- | ---: | ---: | --- | --- |
| sit-platform-a.mp4 | 3.50초 | 2,000,918 | 플랫폼 위 Sit 유지 | calibration / Pupford |
| sit-platform-b.mp4 | 1.75초 | 759,587 | 보상 중 Sit 유지 | calibration / 같은 Pupford 개체 |
| down-rug-a.mp4 | 3.45초 | 3,778,568 | 러그 위 Down, 앞쪽 사선 시점 | heldout / Zak George |
| down-sofa-b.mp4 | 2.50초 | 318,334 | 소파 위 Down, 옆쪽 사선 시점 | calibration / Terrie Hayward |
| sit-transition.mp4 | 5.50초 | 2,544,116 | 서기 → Sit → 서기 | calibration / 같은 Pupford 개체 |
| negative-stand.mp4 | 1.00초 | 618,241 | 올라서기·걷기·서기, Sit 아님 | calibration / 같은 Pupford 개체 |
| negative-no-dog.mp4 | 1.00초 | 1,571,767 | 포장도로와 연석만 보임 | heldout / Vitaly Zdanevich |
| negative-multiple.mp4 | 3.50초 | 5,162,813 | 두 마리, 풀에 일부 가림 | heldout / Umngeni |
| negative-occluded.mp4 | 3.50초 | 407,873 | 먼 거리, 침대 가장자리가 발·하체를 가림 | heldout / Dogkind |

`down-rug-a`의 파일 길이는 약 3.467초이므로 평가 끝을 3.450초로 제한했다. `sit-platform-b`도 프레임 단위 인코딩 때문에 실제 파일 길이와 요청한 평가 창에 수십 ms 차이가 있다. 실행기는 실제 PTS를 사용한다.

## 출처와 사용 범위

- Pupford: [How to STOP Your Dog From Running Out the Front Door](https://www.youtube.com/watch?v=s0gz8sOZsWw). 기존 로컬 학습 콘텐츠 원본 시간 매핑은 `docs/train-youtube-section1.md`에 있다.
- Zak George: [원본 영상](https://www.youtube.com/watch?v=5kstTBK0ks8). 같은 문서의 furniture-boundary level 3 매핑을 사용했다.
- Terrie Hayward: [Dog Nail Trims Without Drama](https://www.youtube.com/watch?v=cwJEiyZvzZk). `scripts/training-youtube-sources.json`의 `3-2/01` 매핑을 사용했다.
- Dogkind: [원본 영상](https://www.youtube.com/watch?v=2O0T7FijIEE). `docs/train-youtube-section1.md`의 furniture-boundary level 4 매핑을 사용했다.
- Umngeni: [Africanis Dogs Resting In Grass](https://commons.wikimedia.org/wiki/File:Africanis_Dogs_Resting_In_Grass.ogv), [CC0](https://creativecommons.org/publicdomain/zero/1.0/). 제목과 달리 선택 구간의 앞쪽 개는 서 있고 두 번째 개가 뒤에 보인다.
- Vitaly Zdanevich: [Batumi2025dog-laying-relax](https://commons.wikimedia.org/wiki/File:Batumi2025dog-laying-relax.webm), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). 첫 1초만 잘랐으며 오디오 제거·인코딩을 변경했다. 이 구간에는 개가 없다.

YouTube 4개 원본은 **재배포 라이선스를 확인하지 못했다**. 기존 로컬 영상의 비공개 평가용 참조이며, 공개 저장소·공개 테스트 fixture·학습 데이터로 재배포하지 않는다. 출처 표기가 권리 허락을 대신하지 않는다. Commons 두 영상은 위 라이선스와 변경 내역을 보존한다. 일부 영상에 공개 원본의 트레이너 얼굴·실내가 남아 있으므로 원격 업로드 승인 범위에는 이 짧은 영상들도 포함해야 한다. 코퍼스 작성자는 업로드를 수행하지 않았다.

## 라벨과 해석

- 원본 및 잘라낸 영상의 8fps 타임스탬프 contact sheet를 **모델 결과를 보기 전에** 직접 살폈다. `reviewerKind: agent`이며 사람·전문가의 판정으로 표현하지 않는다. contact sheet와 미디어 감사 기록은 `.expo/hold-validation-corpus/`에 있다.
- 구간은 `[startMs,endMs)`이다. 안정된 자세 구간은 경계 오차 ±125ms, 전환은 ±250ms로 둔다. Sit 전환 사례는 1.375–1.625초와 4.375–4.625초를 `unknown`으로 남겼다. 자세 유지의 대표 구간은 1.625–4.375초다.
- `unknown`은 실제 실패 자세와 다르다. 두 마리·강아지 없음·다리 가림은 기록을 수여하면 안 되는 관측 조건이다. 가림 영상에서 개가 실제 Down을 했는지 단정하지 않는다.
- 끝까지 유지한 영상의 기대 기록은 촬영 종료로 잘린 하한이다. 모든 `cueVideoMs: 0`은 평가 시작점이며 실제 PAWS 신호가 아니다. 이 자료로 앱 신호 시각·카메라 시계·실시간 피드백·녹화 중 성능을 검증할 수 없다.
- source/dog가 겹치는 사례를 같은 분할에 묶었다. 특히 두 Sit 유지 영상과 전환·서기 영상은 같은 개이며 일부 시간이 겹친다. **독립적인 heldout Sit 개체가 없고**, 이 9개를 독립 시행 9회 또는 전체 정확도로 일반화하면 안 된다. heldout 결과로 조정하면 해당 source 전체를 calibration으로 옮기고 새 heldout을 확보한다.
- Down 양성 영상에도 사선 시점·반대쪽 다리의 자체 가림이 있다. 눈으로 보이는 자세가 맞아도 보수적인 native 관절 신뢰도 조건은 통과하지 못할 수 있다. 이런 미수여를 성공으로 바꾸거나 라벨을 모델 출력에 맞춰 바꾸지 않는다.

## 다음 실촬영 계획

처음에는 보호자가 평소 편하게 수행하는 짧은 Sit/Down만, 미끄럽지 않은 평평한 바닥에서 촬영한다. 한 마리의 몸과 발이 모두 보이는 옆쪽 사선 고정 카메라를 기준으로 각 자세 2–3회, 2–5초만 유지하고 충분히 쉬게 한다. 억지로 자세를 누르거나 오래 버티게 하지 않는다.

그 뒤 동일한 성공 동작에서 거리·조명·시점 중 한 조건만 바꾼다. 자연스러운 일어서기/걸어 나가기와 빈 공간도 찍는다. 가림 실험은 개를 가리거나 놀라게 하지 않고 카메라 앞에 물체를 잠깐 통과시킨다. 두 마리 실험은 안전하게 함께 있는 기존 영상이나 별도 자발적 장면만 쓴다. 실제 앱 신호가 들리는 녹화로 시계 오차를 따로 측정하고, 최소 두 명의 독립 판정자가 전환 프레임을 합의한 후 모델 출력을 연다.
