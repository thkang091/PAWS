"""Build the explicitly requested edited 20 s Sit diagnostic, without AI frames.

This repeats 2.5 seconds of source footage eight times. It is not evidence that
the dog truly held a posture continuously for 20 seconds. No API calls here.
"""
from datetime import datetime, timezone
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / ".expo/pose-visual-tools"))
from PIL import Image, ImageDraw
SOURCE = ROOT / ".hold-validation-media/handheld-front-v1/front-iphone-round.mp4"
SOURCE_SHA = "ca9ebf724c0691e876ea47b30f70cc1311a4f192839680e1b3518b93cf78565a"
MEDIA = ROOT / ".hold-validation-media/sit-montage-v1"
OUT = ROOT / "docs/qa/solo-sit-montage-2026-11-14"
FFMPEG = ROOT / ".expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe"
VIDEO = MEDIA / "sit-loop-20s.mp4"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def save(name, value):
    with (OUT / name).open("x", encoding="utf-8") as target:
        json.dump(value, target, indent=2, ensure_ascii=False)
        target.write("\n")


def main():
    assert sha(SOURCE.read_bytes()) == SOURCE_SHA, "Frozen source changed"
    assert FFMPEG.is_file(), "Existing local ffmpeg unavailable"
    MEDIA.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    assert not VIDEO.exists() and not (OUT / "fixture.json").exists(), "Refusing to overwrite a frozen montage"
    command = [str(FFMPEG), "-hide_banner", "-nostdin", "-n", "-i", str(SOURCE),
               "-an", "-vf", "trim=start=2:end=4.5,setpts=PTS-STARTPTS,loop=loop=7:size=75:start=0,setpts=N/(30*TB)",
               "-frames:v", "600", "-r", "30", "-c:v", "libx264", "-crf", "18",
               "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(VIDEO)]
    built = subprocess.run(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    (OUT / "ffmpeg-build.log").write_bytes(built.stderr)
    verified = subprocess.run([str(FFMPEG), "-hide_banner", "-nostdin", "-i", str(VIDEO),
                               "-map", "0:v:0", "-f", "null", "-"],
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
    log = verified.stderr.decode("utf-8", errors="replace")
    assert "Duration: 00:00:20.00" in log and "frame=  600" in log, log
    (OUT / "ffmpeg-decode-check.log").write_text(log, encoding="utf-8")
    transforms = ["Source frames from 2.000 to 4.500 seconds (75 frames at 30 FPS)",
                  "Repeat the same 2.5-second segment eight times; seven hard loop cuts",
                  "H.264 CRF18 re-encode; original 480x360 full frame and 30 FPS retained",
                  "No audio, crop, stabilization, synthetic frames, freeze frames, slow motion or interpolation"]
    fixture = {"version": 1, "id": "sit-loop-20s", "videoPath": VIDEO.relative_to(ROOT).as_posix(),
               "sha256": sha(VIDEO.read_bytes()), "bytes": VIDEO.stat().st_size, "durationMs": 20000,
               "provenance": {"kind": "edited-real-video-montage", "sourceVideoSha256": SOURCE_SHA,
                              "sourceRangeMs": {"start": 2000, "end": 4500}, "repeatCount": 8,
                              "transforms": transforms,
                              "note": "User-requested edited high-score diagnostic. Only 2.5 seconds of unique source footage; NOT a real uninterrupted 20-second dog hold or independent accuracy benchmark."}}
    save("fixture.json", fixture)
    save("build-audit.json", {"builtAt": datetime.now(timezone.utc).isoformat(),
                              "command": command, "sourceUrl": "https://www.youtube.com/watch?v=pdqJVH5QIds&t=133",
                              "sourceOriginalRangeSeconds": [133, 135.5],
                              "frameCount": 600, "fps": 30, "width": 480, "height": 360,
                              "cutTimesMs": list(range(2500, 20000, 2500)), "fixture": fixture,
                              "publicRedistribution": False})
    save("pre-inference-expectation.json", {
        "recordedBeforeInference": True, "gameId": "longest-sit", "stance": "sit", "cueVideoMs": 0,
        "idealVisibleEvidence": "one same dog, stationary sit throughout 0..20000; camera motion does not count as dog motion",
        "idealRuleResult": {"status": "verified", "scoreMs": 20000, "reasonCode": "cap_reached", "capped": True},
        "highScoreCriterion": {"status": "verified", "minimumScoreMs": 19000, "maximumScoreMs": 20000},
        "limitations": "Loop cuts may introduce ambiguity; preserve the actual returned result and do not change the scoring rules or prompt to obtain a high score. Positive result does not prove a genuine continuous hold."})

    render_sheet()
    print(json.dumps({"video": fixture["videoPath"], "sha256": fixture["sha256"], "bytes": fixture["bytes"],
                      "durationMs": 20000, "frames": 600, "out": str(OUT)}))


def render_sheet():
    fixture = json.loads((OUT / "fixture.json").read_text(encoding="utf-8"))
    assert sha(VIDEO.read_bytes()) == fixture["sha256"], "Montage changed"
    times = [0, 1.25, 2.433, 2.5, 4.933, 5, 10, 19.933]
    sheet = Image.new("RGB", (480 * 4, 398 * 2 + 42), "#121923")
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 12), "EDITED TEST: 2.5 seconds repeated 8 times / NOT a real continuous 20-second hold", fill="white")
    for i, timestamp in enumerate(times):
        frame = subprocess.run([str(FFMPEG), "-hide_banner", "-loglevel", "error", "-ss", str(timestamp),
                                "-i", str(VIDEO), "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "-"],
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True)
        still = Image.open(io.BytesIO(frame.stdout)).convert("RGB")
        x, y = (i % 4) * 480, 42 + (i // 4) * 398
        sheet.paste(still, (x, y))
        draw.text((x + 10, y + 370), f"{timestamp:.3f}s / source {2 + timestamp % 2.5:.3f}s", fill="white")
    sheet.save(OUT / "montage-contact-sheet.jpg", quality=92)


if __name__ == "__main__":
    if sys.argv[1:] == ["--review-only"]:
        render_sheet()
    else:
        assert not sys.argv[1:], "Usage: build-sit-montage.py [--review-only]"
        main()
