"""Render the completed Gemini experiment as an offline, reproducible review page.

python -X utf8 scripts/hold-validation/render-gemini-review-html.py
Reads frozen local artifacts only. No API calls, credentials, downloads, or CDN.
"""
import argparse
import hashlib
import html
import json
import os
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DIR = ROOT / "docs/qa/gemini-handheld-front-2026-11-14"
MANIFEST = ROOT / "scripts/hold-validation/data-handheld-front-v1/manifest.json"
NATIVE = ROOT / "docs/qa/handheld-front-2026-11-12/unique-frame-diagnostics.json"
POSES = {"sit", "down", "stand", "unknown"}


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def escape(value):
    return html.escape(str(value), quote=True)


def script_json(value):
    # A JSON string may contain </script> even inside a non-executable script tag.
    return (json.dumps(value, ensure_ascii=False, separators=(",", ":"))
            .replace("&", "\\u0026").replace("<", "\\u003c")
            .replace(">", "\\u003e").replace("\u2028", "\\u2028")
            .replace("\u2029", "\\u2029"))


def local_link(path, output_dir):
    resolved = path.resolve()
    resolved.relative_to(ROOT)  # Keep generated links inside this workspace.
    return Path(os.path.relpath(resolved, output_dir)).as_posix()


def at_time(segments, timestamp):
    return next((s for s in segments if s["startMs"] <= timestamp < s["endMs"]), None)


def build_data(artifact_dir):
    prediction = read_json(artifact_dir / "prediction.json")
    execution = read_json(artifact_dir / "execution.json")
    request = read_json(artifact_dir / "request.json")
    preflight = read_json(artifact_dir / "preflight.json")
    manifest = read_json(MANIFEST)
    native = read_json(NATIVE)
    case = manifest["cases"][0]
    duration = case["endVideoMs"]
    video = (MANIFEST.parent / case["videoPath"]).resolve()
    if hashlib.sha256(video.read_bytes()).hexdigest() != case["sha256"]:
        raise ValueError("Video hash does not match the frozen manifest")
    if preflight["videoSha256"] != case["sha256"]:
        raise ValueError("Gemini and reference artifacts refer to different videos")
    if execution["status"] != "completed" or execution["httpStatus"] != 200:
        raise ValueError("Expected a completed, successful API execution")
    segments = prediction["segments"]
    previous_end = 0
    for segment in segments:
        if (segment["pose"] not in POSES or segment["startMs"] != previous_end
                or not segment["startMs"] < segment["endMs"] <= duration):
            raise ValueError("Prediction intervals are not a complete, ordered timeline")
        previous_end = segment["endMs"]
    if previous_end != duration:
        raise ValueError("Prediction timeline does not cover the complete video")
    frames = native["frames"]
    if not frames or any(a["timestampMs"] >= b["timestampMs"] for a, b in zip(frames, frames[1:])):
        raise ValueError("Native frame timestamps must be ordered and unique")
    reference = case["groundTruth"]["labels"]
    counts = {"clear": 0, "ambiguous": 0, "geminiCorrect": 0, "appleCorrect": 0}
    for frame in frames:
        truth = at_time(reference, frame["timestampMs"])
        model = at_time(segments, frame["timestampMs"])
        if truth is None or model is None or truth["pose"] != frame["reference"]:
            raise ValueError("Native frame reference does not match the frozen timeline")
        if truth["pose"] == "unknown":
            counts["ambiguous"] += 1
        else:
            counts["clear"] += 1
            counts["geminiCorrect"] += model["pose"] == truth["pose"]
            counts["appleCorrect"] += frame["predicted"] == truth["pose"]
    input_video = next(part for part in request["input"] if part["type"] == "video")
    comparison_path = next((artifact_dir / name for name in ("comparison.json", "metrics.json")
                            if (artifact_dir / name).exists()), None)
    if comparison_path:
        metrics = read_json(comparison_path)
        if "geminiFrames" in metrics and "appleFrames" in metrics:
            gemini_metric = metrics["geminiFrames"]["clearReference"]
            apple_metric = metrics["appleFrames"]["clearReference"]
            if (gemini_metric["support"] != counts["clear"]
                    or gemini_metric["correct"] != counts["geminiCorrect"]
                    or apple_metric["correct"] != counts["appleCorrect"]):
                raise ValueError("Displayed reference agreement differs from metrics.json")
    data = {
        "durationMs": duration, "segments": segments, "reference": reference,
        "frames": frames, "execution": execution, "preflight": preflight,
        "counts": counts, "boundaryUncertaintyMs": prediction["boundaryUncertaintyMs"],
        "overallObservations": prediction["overallObservations"],
        "requestedFps": input_video["processing"]["fps"],
        "resolution": input_video.get("resolution", "API 기본값 (요청에서 미지정)"),
        "referenceBoundaryMs": case["groundTruth"]["boundaryUncertaintyMs"],
        "nativeSpacingMs": native["observedTimestampSpacingMs"],
        "videoUrl": local_link(video, artifact_dir),
    }
    links = [
        ("고정 요청 · request.json", artifact_dir / "request.json"),
        ("실행 전 기록 · preflight.json", artifact_dir / "preflight.json"),
        ("실행 결과 · execution.json", artifact_dir / "execution.json"),
        ("Gemini 판정 · prediction.json", artifact_dir / "prediction.json"),
        ("API 응답 원본 · response.raw.json", artifact_dir / "response.raw.json"),
        ("기준 라벨 · manifest.json", MANIFEST),
        ("Apple 프레임 · unique-frame-diagnostics.json", NATIVE),
    ]
    if comparison_path:
        links.append(("상세 비교 지표 · " + comparison_path.name, comparison_path))
    for label, filename in [("판정이 표시된 비교 영상", "comparison.mp4"),
                            ("타임라인 이미지", "timeline.png"),
                            ("결과 보고서", "REPORT.md")]:
        path = artifact_dir / filename
        if path.is_file():
            links.append((label, path))
    for _, path in links:
        if not path.is_file():
            raise FileNotFoundError(path)
    return data, links


PAGE = r'''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; media-src 'self' file:; img-src 'self' data:; connect-src 'none'; base-uri 'none'; form-action 'none'">
<title>PAWS · Gemini 영상 판정 리뷰</title>
<style>
:root{color-scheme:light;--ink:#182b32;--muted:#64767b;--line:#dce4e5;--paper:#f3f6f5;--sit:#5361bc;--down:#168978;--stand:#b77624;--unknown:#8c969b}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI","Malgun Gothic",sans-serif}button,a,input,select{touch-action:manipulation}button,select{font:inherit}a{color:#315e84;text-underline-offset:3px}button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #df9e31;outline-offset:3px}header{background:#183a3d;color:#fff;padding:32px max(24px,calc((100vw - 1240px)/2)) 36px}.brand{letter-spacing:3px;font-size:12px;font-weight:800;color:#abccc6}.heading{display:flex;justify-content:space-between;gap:20px;align-items:center}h1{font-size:clamp(26px,3vw,38px);line-height:1.3;margin:16px 0 10px;letter-spacing:-1px}header p{margin:0;color:#d3e1dd}.tag{white-space:nowrap;border:1px solid #65817c;border-radius:24px;padding:7px 13px;font-size:12px;color:#e0e9d5}main{max-width:1288px;margin:auto;padding:28px 24px 50px}.overview{display:flex;flex-wrap:wrap;gap:12px 28px;margin-bottom:22px;color:var(--muted);font-size:13px}.overview strong{color:var(--ink)}.grid{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(320px,1fr);gap:20px;align-items:start}.panel{background:#fff;border:1px solid var(--line);border-radius:14px;overflow:hidden}.panel-body{padding:22px}.video-wrap{background:#101b20;position:relative;display:grid;place-items:center;padding:12px}video{display:block;width:100%;max-height:470px;aspect-ratio:4/3;object-fit:contain}.video-note{font-size:12px;color:var(--muted);padding:12px 20px;border-top:1px solid var(--line)}.transport{display:flex;gap:9px;align-items:center;padding:14px 20px;flex-wrap:wrap}.control{background:#fff;border:1px solid #cfdada;border-radius:7px;padding:5px 10px;color:var(--ink);cursor:pointer}.control:hover{background:#eef5f3}.time{font-variant-numeric:tabular-nums;font-size:14px;font-weight:700;margin-left:auto}.range{width:100%;accent-color:#275d59}.panel h2{font-size:17px;margin:0 0 13px}.sub{font-size:12px;color:var(--muted);font-weight:400}.current-list{display:grid;gap:8px}.current{display:grid;grid-template-columns:1fr auto;gap:3px 10px;border:1px solid var(--line);border-radius:9px;padding:11px 13px}.current.primary{background:#f0f6f3;border-color:#b6d0c4}.current-title{font-size:12px;color:var(--muted)}.label{font-size:17px;font-weight:750}.detail{grid-column:1/-1;color:var(--muted);font-size:12px}.pill{display:inline-block;font-size:11px;color:#fff;border-radius:4px;padding:2px 8px;align-self:center}.evidence{margin-top:18px;padding-top:15px;border-top:1px solid var(--line)}.eyebrow{font-size:11px;font-weight:800;letter-spacing:.6px;color:#4f6c67;margin:0 0 6px}.evidence blockquote{margin:0;font-size:13px;line-height:1.65;max-height:145px;overflow:auto}.limits{font-size:12px;color:#657378;margin:9px 0 0}.movement{display:flex;gap:14px;flex-wrap:wrap;font-size:12px;margin:12px 0 0;color:#49635c}.timeline-panel{margin-top:20px;padding:22px}.section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.legend{display:flex;gap:14px;font-size:12px;color:var(--muted);flex-wrap:wrap}.legend span{display:flex;align-items:center;gap:5px}.legend i{height:8px;width:8px;border-radius:50%;display:block}.row{display:grid;grid-template-columns:155px 1fr;align-items:center;gap:14px;margin-top:15px}.row-label{font-size:13px;font-weight:650}.row-label small{display:block;color:var(--muted);font-size:11px;font-weight:400}.track{height:37px;position:relative;border-radius:5px;background:#e7edec;overflow:hidden}.segment{position:absolute;top:0;bottom:0;border:0;border-right:1px solid #ffffff80;color:#fff;padding:0;cursor:pointer;font-size:11px;overflow:hidden;white-space:nowrap;text-align:center}.segment:hover{filter:brightness(1.13)}.segment[aria-current="true"]{box-shadow:inset 0 0 0 2px #101e22}.native-track{height:24px}.native-track .segment{border-right:1px solid #ffffff45}.cursor{position:absolute;top:0;bottom:0;width:2px;background:#112b32;pointer-events:none;z-index:3;box-shadow:0 0 0 1px #ffffffb3}.axis{display:flex;justify-content:space-between;font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}.timeline-note{font-size:12px;color:var(--muted);margin:15px 0 0}.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:20px 0}.metric{background:#fff;border:1px solid var(--line);padding:17px 20px;border-radius:10px}.metric small{color:var(--muted);font-size:12px}.metric strong{display:block;font-size:26px;line-height:1.6;letter-spacing:-.5px}.metric p{margin:2px 0 0;font-size:11px;color:var(--muted)}.lower-grid{display:grid;grid-template-columns:minmax(0,1.48fr) minmax(320px,1fr);gap:20px}.segment-list{max-height:520px;overflow:auto}.segment-item{display:block;width:100%;border:0;border-top:1px solid var(--line);padding:13px 22px;text-align:left;background:#fff;cursor:pointer;color:var(--ink)}.segment-item:hover,.segment-item.active{background:#f0f6f3}.segment-top{display:flex;align-items:center;gap:10px;font-size:12px}.segment-top time{font-variant-numeric:tabular-nums;color:var(--muted);margin-left:auto}.segment-text{display:block;margin-top:5px;font-size:12px;line-height:1.6;color:#4d6064}.step{display:grid;grid-template-columns:26px 1fr;gap:12px;margin:17px 0}.number{width:25px;height:25px;border-radius:50%;background:#e8f0ec;color:#30685a;display:grid;place-items:center;font-weight:750;font-size:12px}.step h3{font-size:13px;margin:0 0 4px}.step p{font-size:12px;color:var(--muted);margin:0}.scope{margin-top:20px;border-left:3px solid #c19345;padding:15px 18px;background:#faf6ec;border-radius:0 8px 8px 0;font-size:12px;color:#6b5b3c}.scope strong{color:#534329}.scope p{margin:5px 0 0}.links{display:grid;gap:7px;font-size:12px;margin-top:14px}.provenance{font-size:11px;color:var(--muted);margin-top:22px;overflow-wrap:anywhere}details{margin-top:18px;padding-top:14px;border-top:1px solid var(--line)}summary{cursor:pointer;font-size:12px;font-weight:650}.error{color:#9b361b;background:#fff0e8;padding:14px;display:none}footer{font-size:12px;color:var(--muted);margin-top:20px}noscript{display:block;padding:20px;background:#fff4d8}.empty{color:var(--muted)}
@media(max-width:880px){.grid,.lower-grid{grid-template-columns:1fr}.heading{align-items:flex-start;flex-direction:column;gap:10px}.tag{font-size:11px}.row{grid-template-columns:110px 1fr;gap:8px}.row-label{font-size:11px}.metrics{grid-template-columns:1fr}.metric strong{font-size:23px}.metric{padding:12px 16px}.panel-body,.timeline-panel{padding:17px}.overview{gap:7px 18px}main{padding:20px 14px 36px}.segment-list{max-height:400px}header{padding:23px 20px}.segment{font-size:9px}}
</style>
</head>
<body>
<header><div class="brand">PAWS / VIDEO REVIEW</div><div class="heading"><div><h1>한 영상, 세 가지 판정</h1><p>정면 핸드헬드 20초 · 실제 Gemini API 응답과 기존 판정을 함께 확인합니다.</p></div><span class="tag">탐색 실험 · 제품 검증 아님</span></div></header>
<main>
<div class="overview"><span><strong>@@MODEL@@</strong></span><span>입력 <strong>480 × 360 · 무음</strong></span><span>샘플링 <strong>@@FPS@@ FPS 요청</strong></span><span>해상도 <strong>@@RESOLUTION@@</strong></span><span>응답 <strong>@@LATENCY@@초</strong></span></div>
<noscript>동기화된 판정과 타임라인은 JavaScript가 필요합니다. 영상과 아래 원본 파일 링크는 그대로 확인할 수 있습니다.</noscript>
<div class="grid">
<section class="panel" aria-label="검증 영상"><div class="video-wrap"><video id="video" controls playsinline preload="metadata" src="@@VIDEO@@">이 브라우저는 MP4 재생을 지원하지 않습니다.</video></div><div class="error" id="video-error">영상을 불러오지 못했습니다. review.html과 저장소의 .hold-validation-media 폴더 위치를 유지한 채 열어 주세요. 네트워크 영상은 사용하지 않습니다.</div><div class="transport"><button class="control" id="back" type="button">−0.5초</button><button class="control" id="play" type="button">재생</button><button class="control" id="forward" type="button">+0.5초</button><label class="sub" for="speed">속도</label><select class="control" id="speed"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="1.5">1.5×</option></select><span class="time" id="clock">00:00.000 / 00:20.000</span><input id="scrub" class="range" type="range" min="0" max="20000" value="0" step="1" aria-label="영상 탐색, 밀리초"></div><div class="video-note">연속 원본 구간을 그대로 재생합니다. 관절 오버레이 없음: Gemini 응답에는 관절 좌표가 없습니다.</div></section>
<section class="panel"><div class="panel-body"><h2>지금 보이는 자세 <span class="sub" id="current-time">0.000초</span></h2><div class="current-list"><div class="current primary"><span class="current-title">GEMINI · 영상 의미 판정</span><span class="pill" id="gemini-pill">—</span><span class="label" id="gemini-label">—</span><span class="detail" id="gemini-detail"></span></div><div class="current"><span class="current-title">기준 · 추론 전 고정한 육안 라벨</span><span class="pill" id="reference-pill">—</span><span class="label" id="reference-label">—</span><span class="detail" id="reference-detail"></span></div><div class="current"><span class="current-title">APPLE 관절 + 기존 PAWS 규칙</span><span class="pill" id="apple-pill">—</span><span class="label" id="apple-label">—</span><span class="detail" id="apple-detail"></span></div></div><div class="evidence"><p class="eyebrow">GEMINI가 반환한 관찰 근거 · 원문</p><blockquote id="evidence"></blockquote><p class="limits" id="visibility"></p><div class="movement"><span id="dog-motion"></span><span id="camera-motion"></span></div></div></div></section>
</div>
<section class="panel timeline-panel"><div class="section-head"><h2>판정 타임라인 <span class="sub">구간을 누르면 해당 시점으로 이동</span></h2><div class="legend"><span><i style="background:var(--sit)"></i>앉음</span><span><i style="background:var(--down)"></i>엎드림</span><span><i style="background:var(--stand)"></i>서 있음</span><span><i style="background:var(--unknown)"></i>판정 보류</span></div></div><div class="row"><div class="row-label">Gemini<small>반환한 연속 구간</small></div><div class="track" id="gemini-track"></div></div><div class="row"><div class="row-label">기준 라벨<small>육안 검토 1회</small></div><div class="track" id="reference-track"></div></div><div class="row"><div class="row-label">Apple + 기존 규칙<small>실제 추출 150개 시점</small></div><div class="track native-track" id="apple-track"></div></div><div class="row"><span></span><div class="axis"><span>0초</span><span>5초</span><span>10초</span><span>15초</span><span>20초</span></div></div><p class="timeline-note">Gemini 경계 불확실성은 응답이 스스로 보고한 @@UNCERTAINTY@@ ms이며, 측정된 정확도가 아닙니다. 기준 라벨 경계는 @@REFERENCE_UNCERTAINTY@@ ms입니다. Apple은 약 @@NATIVE_SPACING@@ ms 간격의 실제 표본을 다음 표본까지 색으로 표시한 것으로, 그 사이를 연속 판정했다는 뜻은 아닙니다.</p></section>
<section class="metrics" aria-label="기준 라벨 일치율"><div class="metric"><small>Gemini · 명확한 기준 프레임과 일치</small><strong>@@GEMINI_RATE@@</strong><p>@@GEMINI_CORRECT@@ / @@CLEAR@@개 · unknown은 불일치로 계산</p></div><div class="metric"><small>Apple + 기존 규칙 · 같은 시점에서 일치</small><strong>@@APPLE_RATE@@</strong><p>@@APPLE_CORRECT@@ / @@CLEAR@@개 · 기존 파이프라인 전체 결과</p></div><div class="metric"><small>비교 범위</small><strong>한 영상 · 20초</strong><p>전체 @@FRAMES@@개 시점 중 기준이 모호한 @@AMBIGUOUS@@개 제외</p></div></section>
<div class="lower-grid"><section class="panel"><div class="panel-body"><h2>Gemini가 나눈 @@SEGMENTS@@개 구간</h2><p class="sub" style="margin:0">각 항목을 누르면 구간 시작으로 이동합니다. 아래 문장은 API가 반환한 짧은 관찰 설명입니다.</p></div><div class="segment-list" id="segment-list"></div></section><section class="panel"><div class="panel-body"><h2>이번 검증은 이렇게 진행했습니다</h2><div class="step"><span class="number">1</span><div><h3>영상·요청 고정</h3><p>같은 20초 MP4의 해시를 확인하고, 자세 정의·JSON 형식·8 FPS 요청을 고정했습니다. 기준 라벨과 Apple 결과는 API에 보내지 않았습니다.</p></div></div><div class="step"><span class="number">2</span><div><h3>실제 API 1회 실행</h3><p>@@MODEL@@ · HTTP @@HTTP@@ · @@STATUS@@<br>@@LATENCY@@초 · 입력 @@INPUT_TOKENS@@ / 출력 @@OUTPUT_TOKENS@@ / 사고 @@THOUGHT_TOKENS@@ 토큰<br>store: false · 자동 재시도 없음</p></div></div><div class="step"><span class="number">3</span><div><h3>동일 시점에서 비교</h3><p>기존 Apple 추출의 150개 실제 타임스탬프에서 Gemini 구간과 고정 기준을 비교합니다. 명확한 기준 @@CLEAR@@개에 대한 일치율이며, 게임 점수나 전체 제품 정확도가 아닙니다.</p></div></div><div class="scope"><strong>이 결과가 아직 보여 주지 못하는 것</strong><p>이미 사용한 영상 1개, 강아지 1마리 관찰입니다. 기준은 추론 전에 고정했지만 에이전트 1인의 육안 검토이며 전문가·복수 사람의 합의 정답이 아닙니다.</p><p>촬영 각도는 0–30°로 육안 추정한 저해상도 가로 영상입니다. 새 강아지·근거리·세로 촬영·40–60°와 전체 0–60° 성능은 검증하지 않았습니다. 카메라 움직임 판정에도 오차가 남을 수 있습니다.</p></div><details><summary>원본 파일과 실행 기록 열기</summary><div class="links">@@LINKS@@</div><p class="provenance">영상 SHA-256<br>@@SHA@@<br><br>완료 시각 (UTC)<br>@@ENDED@@</p></details></div></section></div>
<footer>로컬 파일만 읽는 리뷰 화면입니다. 이 페이지는 영상을 업로드하거나 API를 다시 호출하지 않습니다. 원본 영상은 개인 평가 용도로만 사용하며 공개 재배포하지 않습니다.</footer>
</main><script id="review-data" type="application/json">@@DATA@@</script>
<script>
'use strict';
const data=JSON.parse(document.getElementById('review-data').textContent);
const video=document.getElementById('video');
const $=id=>document.getElementById(id);
const names={sit:'앉음',down:'엎드림',stand:'서 있음',unknown:'판정 보류'};
const motionNames={stationary:'제자리',moving:'이동',transitioning:'자세 전환',unknown:'불명',still:'대체로 정지'};
const reasonNames={unreliable_torso:'몸통 관절 근거 부족',insufficient_forelimb_support:'앞다리 지지 근거 부족',geometry_sit:'앉음 기하 조건',geometry_down:'엎드림 기하 조건',geometry_stand:'서 있음 기하 조건'};
const color=pose=>`var(--${Object.hasOwn(names,pose)?pose:'unknown'})`;
const seconds=ms=>(ms/1000).toFixed(3);
const clock=ms=>{const s=Math.max(0,ms)/1000;return `${String(Math.floor(s/60)).padStart(2,'0')}:${(s%60).toFixed(3).padStart(6,'0')}`;};
const find=(segments,t)=>segments.find(s=>s.startMs<=t&&t<s.endMs);
const span=s=>`${seconds(s.startMs)}–${seconds(s.endMs)}초`;
function seek(ms){video.currentTime=Math.min(Math.max(ms,0),data.durationMs)/1000;update();}
function buildTrack(id,segments,native=false){
 const track=$(id);
 segments.forEach((s,index)=>{
  const b=document.createElement('button');b.type='button';b.className='segment';
  b.style.left=`${s.startMs/data.durationMs*100}%`;b.style.width=`${(s.endMs-s.startMs)/data.durationMs*100}%`;b.style.background=color(s.pose);
  b.dataset.index=String(index);b.title=`${names[s.pose]} · ${span(s)}`;b.setAttribute('aria-label',b.title);
  if(!native&&s.endMs-s.startMs>850)b.textContent=names[s.pose];
  b.addEventListener('click',()=>seek(s.startMs));track.append(b);
 });
 const cursor=document.createElement('span');cursor.className='cursor';track.append(cursor);
}
const nativeSegments=data.frames.map((f,i)=>({startMs:f.timestampMs,endMs:data.frames[i+1]?.timestampMs??data.durationMs,pose:f.predicted}));
buildTrack('gemini-track',data.segments);buildTrack('reference-track',data.reference);buildTrack('apple-track',nativeSegments,true);
data.segments.forEach((s,i)=>{
 const b=document.createElement('button');b.type='button';b.className='segment-item';b.dataset.index=String(i);
 const top=document.createElement('span');top.className='segment-top';
 const pill=document.createElement('span');pill.className='pill';pill.textContent=names[s.pose];pill.style.background=color(s.pose);
 const seq=document.createElement('span');seq.textContent=String(i+1).padStart(2,'0');
 const time=document.createElement('time');time.textContent=span(s);top.append(seq,pill,time);
 const evidence=document.createElement('span');evidence.className='segment-text';evidence.textContent=s.evidence;
 b.append(top,evidence);b.addEventListener('click',()=>seek(s.startMs));$('segment-list').append(b);
});
function current(prefix,pose,detail){$(prefix+'-label').textContent=names[pose]||names.unknown;$(prefix+'-pill').textContent=pose.toUpperCase();$(prefix+'-pill').style.background=color(pose);$(prefix+'-detail').textContent=detail;}
function update(){
 const ms=Math.min(Math.max(video.currentTime*1000,0),data.durationMs),t=Math.min(ms,data.durationMs-.001);
 const g=find(data.segments,t),r=find(data.reference,t);let nativeIndex=0;
 for(let i=0;i<data.frames.length&&data.frames[i].timestampMs<=t;i++)nativeIndex=i;
 const f=data.frames[nativeIndex];
 $('clock').textContent=`${clock(ms)} / ${clock(data.durationMs)}`;$('current-time').textContent=`${seconds(ms)}초`;$('scrub').value=String(ms);
 current('gemini',g.pose,`${span(g)} · 경계 불확실성 ${data.boundaryUncertaintyMs} ms (모델 보고)`);
 current('reference',r.pose,`${span(r)} · 에이전트 1인의 사전 육안 라벨`);
 const reason=f.diagnostic?.reasonCode||'';
 current('apple',f.predicted,`직전 실제 표본 ${seconds(f.timestampMs)}초 · ${reasonNames[reason]||reason||'사유 없음'}`);
 $('evidence').textContent=g.evidence;$('visibility').textContent=`가시성 한계 (API 원문): ${g.visibilityLimitations||'별도 설명 없음'}`;
 $('dog-motion').textContent=`강아지: ${motionNames[g.dogMotion]||g.dogMotion}`;$('camera-motion').textContent=`카메라: ${motionNames[g.cameraMotion]||g.cameraMotion}`;
 document.querySelectorAll('.cursor').forEach(c=>c.style.left=`${Math.min(ms/data.durationMs*100,99.9)}%`);
 for(const [id,index] of [['gemini-track',data.segments.indexOf(g)],['reference-track',data.reference.indexOf(r)],['apple-track',nativeIndex]]){
  $(id).querySelectorAll('button').forEach(b=>b.setAttribute('aria-current',String(Number(b.dataset.index)===index)));
 }
 $('segment-list').querySelectorAll('button').forEach(b=>b.classList.toggle('active',Number(b.dataset.index)===data.segments.indexOf(g)));
 $('play').textContent=video.paused?'재생':'일시정지';
}
$('play').addEventListener('click',()=>{if(video.paused)video.play().catch(()=>{$('video-error').style.display='block';});else video.pause();});
$('back').addEventListener('click',()=>seek(video.currentTime*1000-500));$('forward').addEventListener('click',()=>seek(video.currentTime*1000+500));
$('speed').addEventListener('change',()=>video.playbackRate=Number($('speed').value));$('scrub').addEventListener('input',()=>seek(Number($('scrub').value)));
['timeupdate','seeked','play','pause','loadedmetadata','ended'].forEach(event=>video.addEventListener(event,update));
video.addEventListener('error',()=>{$('video-error').style.display='block';});
update();
</script></body></html>
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact-dir", type=Path, default=DEFAULT_DIR)
    args = parser.parse_args()
    artifact_dir = args.artifact_dir.resolve()
    artifact_dir.relative_to(ROOT)
    data, links = build_data(artifact_dir)
    counts, execution = data["counts"], data["execution"]
    usage = execution["usage"]
    values = {
        "MODEL": execution["returnedModel"], "FPS": data["requestedFps"],
        "RESOLUTION": data["resolution"], "LATENCY": f'{execution["latencySeconds"]:.2f}',
        "VIDEO": data["videoUrl"], "UNCERTAINTY": data["boundaryUncertaintyMs"],
        "REFERENCE_UNCERTAINTY": data["referenceBoundaryMs"],
        "NATIVE_SPACING": f'{data["nativeSpacingMs"]:.1f}',
        "GEMINI_RATE": f'{counts["geminiCorrect"] / counts["clear"]:.1%}',
        "APPLE_RATE": f'{counts["appleCorrect"] / counts["clear"]:.1%}',
        "GEMINI_CORRECT": counts["geminiCorrect"], "APPLE_CORRECT": counts["appleCorrect"],
        "CLEAR": counts["clear"], "AMBIGUOUS": counts["ambiguous"],
        "FRAMES": len(data["frames"]), "SEGMENTS": len(data["segments"]),
        "HTTP": execution["httpStatus"], "STATUS": execution["status"],
        "INPUT_TOKENS": f'{usage["total_input_tokens"]:,}',
        "OUTPUT_TOKENS": f'{usage["total_output_tokens"]:,}',
        "THOUGHT_TOKENS": f'{usage["total_thought_tokens"]:,}',
        "SHA": data["preflight"]["videoSha256"], "ENDED": execution["endedAt"],
    }
    document = PAGE
    for key, value in values.items():
        document = document.replace("@@" + key + "@@", escape(value))
    document = document.replace("@@LINKS@@", "\n".join(
        f'<a href="{escape(local_link(path, artifact_dir))}">{escape(label)}</a>'
        for label, path in links))
    document = document.replace("@@DATA@@", script_json(data))
    output = artifact_dir / "review.html"
    output.write_text(document, encoding="utf-8", newline="\n")
    print(json.dumps({"output": str(output.relative_to(ROOT)), "video": data["videoUrl"],
                      "segments": len(data["segments"]), "nativeFrames": len(data["frames"]),
                      "comparison": counts, "localLinksChecked": len(links)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
