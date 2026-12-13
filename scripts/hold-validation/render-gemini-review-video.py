"""Render actual response intervals next to original pixels; no invented skeletons."""
import argparse
import bisect
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / ".expo/pose-visual-tools"))
from PIL import Image, ImageDraw, ImageFont

OUT = ROOT / "docs/qa/gemini-handheld-front-2026-11-14"
BASE = ROOT / "docs/qa/handheld-front-2026-11-12"
VIDEO = ROOT / ".hold-validation-media/handheld-front-v1/front-iphone-round.mp4"
FFMPEG = ROOT / ".expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe"
COLORS = {"sit": "#47d8ac", "down": "#68aaff", "stand": "#f2c96a", "unknown": "#617184"}
KOREAN = {"sit": "앉기", "down": "엎드리기", "stand": "서기", "unknown": "판정 불가"}
FONT = "C:/Windows/Fonts/malgun.ttf"
BOLD = "C:/Windows/Fonts/malgunbd.ttf"
W, H = 1440, 980


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def font(size, bold=False):
    return ImageFont.truetype(BOLD if bold else FONT, size)


def label(draw, xy, text, size=22, fill="#e8eef5", bold=False):
    draw.text(xy, text, font=font(size, bold), fill=fill)


def wrapped(draw, xy, text, width, size=19, color="#c4cfdb", max_lines=6):
    words = text.split()
    lines, line = [], ""
    for word in words:
        test = (line + " " + word).strip()
        if draw.textlength(test, font=font(size)) > width and line:
            lines.append(line)
            line = word
        else:
            line = test
    if line:
        lines.append(line)
    for i, row in enumerate(lines[:max_lines]):
        label(draw, (xy[0], xy[1] + i * (size + 9)), row, size, color)


def at(segments, ms):
    return next(s for s in segments if s["startMs"] <= ms < s["endMs"])


def make_canvas(source, ms, prediction, reference, native, stamps):
    img = Image.new("RGB", (W, H), "#101822")
    d = ImageDraw.Draw(img)
    segment = at(prediction["segments"], ms)
    ref = at(reference, ms)
    index = max(0, bisect.bisect_right(stamps, ms) - 1)
    apple = native[index]
    label(d, (32, 20), "PAWS  /  정면 손촬영 · 실제 Gemini 검증", 32, bold=True)
    label(d, (34, 72), "01 원본 20초  →  02 Gemini 4 Hydrogen · 8 FPS 요청  →  03 기존 기준과 비교", 22, "#aabacd")
    # Resize only for presentation. The API received the unchanged480x360 MP4.
    img.paste(source.resize((864, 648), Image.Resampling.LANCZOS), (32, 125))
    d.rectangle((32, 125, 330, 161), fill="#101822")
    label(d, (42, 130), f"원본 프레임  {ms/1000:05.2f} / 20.00초", 19)
    x = 928
    label(d, (x, 128), "Gemini 실제 판정", 23, "#aabacd")
    label(d, (x, 166), KOREAN[segment["pose"]], 42, COLORS[segment["pose"]], True)
    label(d, (x, 224), f"구간 {segment['startMs']/1000:.3f}–{segment['endMs']/1000:.3f}초", 21)
    label(d, (x, 270), "API가 반환한 관측 근거", 21, bold=True)
    wrapped(d, (x, 308), segment["evidence"], 474, size=20, max_lines=6)
    label(d, (x, 505), "보이지 않는 부분 / 한계", 20, bold=True)
    wrapped(d, (x, 540), segment["visibilityLimitations"], 474, size=18, max_lines=4)
    label(d, (x, 668), f"기준 라벨   {KOREAN[ref['pose']]}", 24, COLORS[ref["pose"]], True)
    label(d, (x, 707), f"Apple + 기존 규칙   {KOREAN[apple['predicted']]}", 23, COLORS[apple["predicted"]], True)
    label(d, (x, 747), f"Apple 최근 표본 {apple['timestampMs']/1000:.3f}초 · 보간 없음", 17, "#91a4b8")
    timeline_x, timeline_w = 175, 1228
    apple_segments = [{"startMs": row["timestampMs"], "endMs": native[i+1]["timestampMs"] if i+1 < len(native) else 20000,
                       "pose": row["predicted"]} for i, row in enumerate(native)]
    for row_i, (name, segments) in enumerate([("기준 라벨", reference), ("Gemini", prediction["segments"]), ("Apple 표본*", apple_segments)]):
        y = 813 + row_i * 35
        label(d, (34, y-3), name, 19)
        for s in segments:
            left = round(timeline_x + timeline_w * s["startMs"] / 20000)
            right = round(timeline_x + timeline_w * s["endMs"] / 20000)
            d.rectangle((left, y, right, y+21), fill=COLORS[s["pose"]])
    cursor = round(timeline_x + timeline_w * ms / 20000)
    d.line((cursor, 805, cursor, 908), fill="white", width=2)
    for sec in [0, 5, 10, 15, 20]:
        label(d, (timeline_x + timeline_w * sec/20-9, 779), f"{sec}s", 16, "#91a4b8")
    label(d, (34, 925), "한 영상의 진단 비교 · 기준: 사전 단일 에이전트 시각 검토 · 측정 각도 아님 / 0–60° 전체 검증 아님", 18, "#aabacd")
    label(d, (34, 951), "Gemini는 관절 좌표를 반환하지 않음. *Apple 색 띠는 각 표본을 다음 시각까지 표시한 것임.", 17, "#91a4b8")
    return img


def render_timeline(prediction, reference, native):
    img = Image.new("RGB", (1440, 650), "#101822")
    d = ImageDraw.Draw(img)
    label(d, (36, 30), "정면 손촬영 20초 · 시간별 판정 비교", 34, bold=True)
    label(d, (36, 88), "실제 Gemini 응답 · 기존 Apple Vision 결과 · 실행 전 작성한 시각 기준 라벨", 23, "#aabacd")
    start, width = 210, 1185
    for sec in range(0, 21, 2):
        x = start + width*sec/20
        label(d, (x-10, 163), f"{sec}s", 18, "#aabacd")
        d.line((x, 200, x, 445), fill="#2a3746")
    apple = [{"startMs": n["timestampMs"], "endMs": native[i+1]["timestampMs"] if i+1<len(native) else 20000,
              "pose": n["predicted"]} for i,n in enumerate(native)]
    for idx, (name, rows) in enumerate([("기준 라벨", reference), ("Gemini", prediction["segments"]), ("Apple 표본*", apple)]):
        y = 210 + idx * 86
        label(d, (36,y+7), name, 27, bold=True)
        for row in rows:
            x0=start+width*row["startMs"]/20000
            x1=start+width*row["endMs"]/20000
            d.rectangle((round(x0),y,round(x1)-1,y+51), fill=COLORS[row["pose"]])
            if x1-x0>75 and row["pose"]!="unknown":
                label(d,(x0+8,y+12),KOREAN[row["pose"]],18,"#101822",True)
    for i, pose in enumerate(["stand","sit","down","unknown"]):
        x=36+i*240
        d.rectangle((x,492,x+22,514),fill=COLORS[pose])
        label(d,(x+33,486),KOREAN[pose],23)
    label(d,(36,544),"분석 1회 / 기존에 사용한 한 영상 / 기준 라벨은 인간 전문가 정답이 아님",23,"#aabacd")
    label(d,(36,585),"*Apple 표본은 다음 표본 시각까지 색으로 표시. Gemini 구간과 동일한 연속 관측을 뜻하지 않음.",19,"#91a4b8")
    img.save(OUT / "timeline.png")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--fps", type=int, default=15)
    args=parser.parse_args()
    prediction=read(OUT / "prediction.json")
    reference=read(ROOT / "scripts/hold-validation/data-handheld-front-v1/manifest.json")["cases"][0]["groundTruth"]["labels"]
    native=read(BASE / "unique-frame-diagnostics.json")["frames"]
    stamps=[n["timestampMs"] for n in native]
    render_timeline(prediction, reference, native)
    decoder=subprocess.Popen([str(FFMPEG),"-v","error","-i",str(VIDEO),"-vf",f"fps={args.fps}","-f","rawvideo","-pix_fmt","rgb24","pipe:1"],stdout=subprocess.PIPE)
    output=OUT / "comparison.mp4"
    encoder=subprocess.Popen([str(FFMPEG),"-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(args.fps),"-i","pipe:0","-an","-c:v","libx264","-preset","fast","-crf","21","-pix_fmt","yuv420p","-movflags","+faststart",str(output)],stdin=subprocess.PIPE)
    count=0
    try:
        while True:
            data=decoder.stdout.read(480*360*3)
            if not data:
                break
            if len(data)!=480*360*3:
                raise ValueError("Incomplete decoded frame")
            src=Image.frombytes("RGB",(480,360),data)
            rendered=make_canvas(src,count*1000/args.fps,prediction,reference,native,stamps)
            if count==3*args.fps:
                rendered.save(OUT / "comparison-poster.jpg",quality=94)
            encoder.stdin.write(rendered.tobytes())
            count+=1
    finally:
        decoder.stdout.close()
        encoder.stdin.close()
    assert decoder.wait()==0 and encoder.wait()==0, "ffmpeg failed"
    assert count==20*args.fps, f"Unexpected render length: {count}"
    print(json.dumps({"renderedFrames":count,"fps":args.fps,"durationSeconds":count/args.fps,"path":str(output),"bytes":output.stat().st_size}))


if __name__=="__main__":
    main()
