"""One frozen, auditable external-video experiment; never used for game scoring.

Prepare without network: python -X utf8 scripts/hold-validation/gemini-video-review.py
Execute once: add --execute (reads GEMINI_API_KEY or GOOGLE_API_KEY).
No reference labels, native results, API keys, or audio are sent in the request.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import time
from datetime import datetime, timezone
import urllib.request
import urllib.error

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "docs/qa/gemini-handheld-front-2026-11-14"
VIDEO = ROOT / ".hold-validation-media/handheld-front-v1/front-iphone-round.mp4"
EXPECTED_SHA = "ca9ebf724c0691e876ea47b30f70cc1311a4f192839680e1b3518b93cf78565a"
ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions"
PROMPT = """Analyze only the visible dog in this silent, continuous 20-second video.
Return a chronological posture timeline over the full interval 00:00.000 to 00:20.000.
Use these operational definitions:
- sit: hindquarters resting on the ground, front legs supporting an upright chest.
- down: chest/torso lowered to rest on the ground with forelegs extended or folded.
- stand: torso supported above the ground on legs; include walking in this posture class.
- unknown: transition between postures, occlusion, insufficient visible evidence, no dog,
  or ambiguity between the definitions. Do not guess the hidden hind legs from the head alone.
Use temporal visual evidence and body-ground relations. Distinguish camera motion from
dog motion using the background. Do not interpret a change in image position alone as
the dog walking. A turned head alone does not change body posture.
For each segment give startMs/endMs in integer milliseconds relative to this clip,
pose, dogMotion (stationary/moving/transitioning/unknown),
cameraMotion (still/moving/unknown), a short visible-evidence description, and
any visibility limitation. Use English for evidence text.
Segments must be sorted, contiguous, non-overlapping, start at 0 and end at 20000.
Do not smooth across an ambiguous transition. Use unknown intervals explicitly.
Estimate boundaries only as precisely as the imagery supports; report overall
boundaryUncertaintyMs. Sampling is requested at 8 FPS, but this does not establish
125 ms timing accuracy. Do not invent joint coordinates or occluded body parts.
Do not award game scores or infer emotion. No reference timeline is supplied.
"""


def obj(properties):
    return {"type": "object", "properties": properties, "required": list(properties)}


def enum(values):
    return {"type": "string", "enum": values}


SCHEMA = obj({
    "segments": {"type": "array", "items": obj({
        "startMs": {"type": "integer"}, "endMs": {"type": "integer"},
        "pose": enum(["sit", "down", "stand", "unknown"]),
        "dogMotion": enum(["stationary", "moving", "transitioning", "unknown"]),
        "cameraMotion": enum(["still", "moving", "unknown"]),
        "evidence": {"type": "string"}, "visibilityLimitations": {"type": "string"},
    })},
    "boundaryUncertaintyMs": {"type": "integer"},
    "overallObservations": {"type": "string"},
})


def now():
    return datetime.now(timezone.utc).isoformat()


def digest(value):
    return hashlib.sha256(value).hexdigest()


def save(path, value):
    with path.open("x", encoding="utf-8") as f:
        json.dump(value, f, indent=2, ensure_ascii=False)
        f.write("\n")


def extract_text(response):
    # Only final model text; never expose internal thought steps.
    if isinstance(response.get("output_text"), str):
        return response["output_text"]
    parts = []
    for step in response.get("steps", []):
        if step.get("type") == "model_output":
            parts += [c["text"] for c in step.get("content", [])
                      if c.get("type") == "text" and isinstance(c.get("text"), str)]
    if not parts:
        parts = [c["text"] for c in response.get("outputs", [])
                 if c.get("type") == "text" and isinstance(c.get("text"), str)]
    return "".join(parts)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    video = VIDEO.read_bytes()
    assert digest(video) == EXPECTED_SHA, "Video differs from the frozen clip"
    if not args.execute:
        request = {
            "model": "gemini-4-hydrogen", "store": False,
            "input": [
                {"type": "video", "data": "<BASE64_FROM_FROZEN_VIDEO>",
                 "mime_type": "video/mp4", "processing": {"type": "static", "fps": 8}},
                {"type": "text", "text": PROMPT},
            ],
            "response_format": {"type": "text", "mime_type": "application/json", "schema": SCHEMA},
            "generation_config": {"max_output_tokens": 12000, "thinking_level": "high", "thinking_summaries": "none"},
        }
        save(out / "request.json", request)
        (out / "prompt.txt").write_text(PROMPT, encoding="utf-8")
        save(out / "preflight.json", {
            "preparedAt": now(), "endpoint": ENDPOINT, "apiRevision": "2026-05-20", "videoRelativePath": str(VIDEO.relative_to(ROOT)),
            "videoSha256": EXPECTED_SHA, "videoBytes": len(video), "durationMs": 20000,
            "requestedFps": 8, "plannedGenerations": 1, "noAutomaticRetries": True,
            "referenceLabelsSent": False, "nativeResultsSent": False, "audioPresent": False,
            "evaluation": "Existing consumed diagnostic video, one source, no independent acceptance claim",
            "requestTemplateSha256": digest((out / "request.json").read_bytes()),
            "runnerSha256": digest(Path(__file__).read_bytes()),
            "manifestSha256": digest((ROOT / "scripts/hold-validation/data-handheld-front-v1/manifest.json").read_bytes()),
            "metricPlan": "Compare half-open predicted intervals at the same150 native timestamps; include unknown as non-correct on122 clear reference frames. Report28 ambiguous reference frames separately. Also duration-weighted intersections and first>=600ms sit/down intervals; no game score.",
        })
        print(json.dumps({"state": "prepared", "out": str(out), "videoBytes": len(video)}))
        return
    key = os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY")
    if not key:
        raise SystemExit("Missing GEMINI_API_KEY/GOOGLE_API_KEY; no request sent.")
    preflight = json.loads((out / "preflight.json").read_text(encoding="utf-8"))
    request_bytes = (out / "request.json").read_bytes()
    assert digest(request_bytes) == preflight["requestTemplateSha256"], "Frozen request changed"
    request = json.loads(request_bytes)
    request["input"][0]["data"] = base64.b64encode(video).decode("ascii")
    payload = json.dumps(request, ensure_ascii=False).encode("utf-8")
    save(out / "attempt-started.json", {"startedAt": now(), "requestPayloadSha256": digest(payload),
                                        "requestBytes": len(payload), "endpoint": ENDPOINT})
    print("Sending one frozen20-second MP4 to Gemini; no reference labels included.", flush=True)
    started = time.perf_counter()
    req = urllib.request.Request(ENDPOINT, data=payload, method="POST",
                                 headers={"Content-Type": "application/json", "x-goog-api-key": key,
                                          "Api-Revision": preflight["apiRevision"]})
    try:
        with urllib.request.urlopen(req, timeout=240) as r:
            raw = r.read()
            status = r.status
    except urllib.error.HTTPError as e:
        raw = e.read()
        status = e.code
    except Exception as e:
        save(out / "transport-failure.json", {"endedAt": now(), "latencySeconds": time.perf_counter()-started,
                                               "errorType": type(e).__name__, "message": str(e).replace(key, "[REDACTED]")})
        raise SystemExit("Transport failed; inspect transport-failure.json. No automatic retry.")
    latency = time.perf_counter() - started
    # The auth header was never part of the saved request or response.
    text = raw.decode("utf-8").replace(key, "[REDACTED]")
    with (out / "response.raw.json").open("x", encoding="utf-8") as f:
        f.write(text)
    response = json.loads(text)
    save(out / "execution.json", {"endedAt": now(), "httpStatus": status, "latencySeconds": latency,
                                  "requestedModel": request["model"], "returnedModel": response.get("model"),
                                  "status": response.get("status"), "id": response.get("id"),
                                  "usage": response.get("usage"), "responseSha256": digest(raw)})
    if status != 200:
        print(json.dumps({"httpStatus": status, "error": response.get("error"), "latencySeconds": latency}))
        raise SystemExit(1)
    final = extract_text(response)
    if not final:
        raise SystemExit("No final text extracted; raw response retained. Do not rerun the API.")
    save(out / "prediction.json", json.loads(final))
    print(json.dumps({"state": "completed", "latencySeconds": latency, "usage": response.get("usage"),
                      "segments": len(json.loads(final).get("segments", []))}))


if __name__ == "__main__":
    main()
