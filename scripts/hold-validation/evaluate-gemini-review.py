"""Compare a saved Gemini timeline with frozen handheld-video reference labels.

This is an offline diagnostic evaluator, not a production game scoring adapter.
Run: python -X utf8 scripts/hold-validation/evaluate-gemini-review.py
Self-check only: add --self-test-only. Derived outputs may be regenerated.
"""
import argparse
import copy
from datetime import datetime, timezone
import hashlib
import json
import math
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "docs/qa/gemini-handheld-front-2026-11-14"
MANIFEST = ROOT / "scripts/hold-validation/data-handheld-front-v1/manifest.json"
DIAGNOSTICS = ROOT / "docs/qa/handheld-front-2026-11-12/unique-frame-diagnostics.json"
POSES = ("sit", "down", "stand", "unknown")
CLEAR_POSES = POSES[:3]
DOG_MOTIONS = ("stationary", "moving", "transitioning", "unknown")
CAMERA_MOTIONS = ("still", "moving", "unknown")
DURATION_MS = 20000
MINIMUM_HOLD_MS = 600


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def require(condition, message):
    if not condition:
        raise ValueError(message)


def integer(value):
    return isinstance(value, int) and not isinstance(value, bool)


def validate_prediction(value):
    require(isinstance(value, dict), "Prediction must be an object")
    require(integer(value.get("boundaryUncertaintyMs")) and value["boundaryUncertaintyMs"] >= 0,
            "boundaryUncertaintyMs must be a nonnegative integer")
    require(isinstance(value.get("overallObservations"), str), "overallObservations must be a string")
    segments = value.get("segments")
    require(isinstance(segments, list) and len(segments) > 0, "segments must be a nonempty array")
    previous_end = 0
    for index, segment in enumerate(segments):
        require(isinstance(segment, dict), f"Segment {index} must be an object")
        start, end = segment.get("startMs"), segment.get("endMs")
        require(integer(start) and integer(end), f"Segment {index} boundaries must be integers")
        require(start == previous_end, f"Segment {index} is not contiguous at {previous_end} ms")
        require(0 <= start < end <= DURATION_MS, f"Segment {index} has invalid duration or bounds")
        require(segment.get("pose") in POSES, f"Segment {index} has an invalid pose")
        require(segment.get("dogMotion") in DOG_MOTIONS, f"Segment {index} has an invalid dogMotion")
        require(segment.get("cameraMotion") in CAMERA_MOTIONS, f"Segment {index} has an invalid cameraMotion")
        require(isinstance(segment.get("evidence"), str), f"Segment {index} evidence must be a string")
        require(isinstance(segment.get("visibilityLimitations"), str),
                f"Segment {index} visibilityLimitations must be a string")
        previous_end = end
    require(previous_end == DURATION_MS, "Prediction must cover the full 0..20000 ms interval")
    return segments


def validate_reference(manifest, diagnostics):
    cases = manifest["cases"]
    require(len(cases) == 2, "Expected the two target cases sharing one frozen video")
    reference = cases[0]["groundTruth"]["labels"]
    require(all(case["groundTruth"]["labels"] == reference for case in cases),
            "Cases do not share the same reference labels")
    require(len({case["sha256"] for case in cases}) == 1, "Cases do not share one input video")
    previous_end = 0
    for segment in reference:
        require(segment["startMs"] == previous_end and segment["startMs"] < segment["endMs"],
                "Reference segments must be contiguous with positive duration")
        require(segment["pose"] in POSES, "Invalid reference pose")
        previous_end = segment["endMs"]
    require(previous_end == DURATION_MS, "Unexpected reference duration")
    frames = diagnostics["frames"]
    require(len(frames) == 150, "Expected exactly 150 unique native timestamps")
    last = -1
    for frame in frames:
        time_ms = frame["timestampMs"]
        require(isinstance(time_ms, (int, float)) and not isinstance(time_ms, bool)
                and math.isfinite(time_ms) and last < time_ms < DURATION_MS,
                "Native timestamps must be finite, unique and increasing")
        _, segment = segment_at(reference, time_ms)
        require(segment["pose"] == frame["reference"], "Frozen reference/diagnostics disagree")
        require(frame["predicted"] in POSES, "Invalid Apple baseline pose")
        last = time_ms
    return reference, frames


def segment_at(segments, time_ms):
    for index, segment in enumerate(segments):
        if segment["startMs"] <= time_ms < segment["endMs"]:
            return index, segment
    raise ValueError(f"No segment covers {time_ms} ms")


def confusion_zero():
    return {reference: {predicted: 0 for predicted in POSES} for reference in POSES}


def summarize_confusion(confusion, unit):
    support = sum(sum(confusion[pose].values()) for pose in CLEAR_POSES)
    correct = sum(confusion[pose][pose] for pose in CLEAR_POSES)
    abstained = sum(confusion[pose]["unknown"] for pose in CLEAR_POSES)
    wrong = support - correct - abstained
    classified = support - abstained
    ambiguous = sum(confusion["unknown"].values())
    ambiguous_classified = ambiguous - confusion["unknown"]["unknown"]
    return {
        "unit": unit,
        "clearReference": {
            "support": support, "correct": correct, "incorrect": wrong, "unknown": abstained,
            "correctRateIncludingAbstentions": correct / support if support else None,
            "classificationCoverage": classified / support if support else None,
            "accuracyAmongClassifiedOnly": correct / classified if classified else None,
        },
        "ambiguousReference": {
            "support": ambiguous, "modelClassified": ambiguous_classified,
            "modelUnknown": confusion["unknown"]["unknown"],
            "assertionRate": ambiguous_classified / ambiguous if ambiguous else None,
            "interpretation": "Assertions on an ambiguous reference are not counted as proven errors.",
        },
        "byPose": {
            pose: {
                "support": sum(confusion[pose].values()), "correct": confusion[pose][pose],
                "unknown": confusion[pose]["unknown"],
                "incorrect": sum(confusion[pose].values()) - confusion[pose][pose] - confusion[pose]["unknown"],
                "recallIncludingAbstentions": confusion[pose][pose] / sum(confusion[pose].values())
                if sum(confusion[pose].values()) else None,
            } for pose in CLEAR_POSES
        },
        "confusionMatrix": {"rows": "reference", "columns": "prediction", "values": confusion},
    }


def frame_metrics(frames, segments):
    gemini_confusion, apple_confusion = confusion_zero(), confusion_zero()
    comparison = []
    for frame in frames:
        index, segment = segment_at(segments, frame["timestampMs"])
        reference = frame["reference"]
        predicted = segment["pose"]
        gemini_confusion[reference][predicted] += 1
        apple_confusion[reference][frame["predicted"]] += 1
        comparison.append({
            "timestampMs": frame["timestampMs"], "reference": reference,
            "applePose": frame["predicted"], "appleNativeState": frame["nativeState"],
            "appleReasonCode": frame["diagnostic"].get("reasonCode"),
            "geminiPose": predicted, "geminiSegmentIndex": index,
            "geminiEvidence": segment["evidence"],
            "geminiVisibilityLimitations": segment["visibilityLimitations"],
            "dogMotion": segment["dogMotion"], "cameraMotion": segment["cameraMotion"],
            "clearReference": reference != "unknown",
            "geminiCorrect": predicted == reference if reference != "unknown" else None,
            "appleCorrect": frame["predicted"] == reference if reference != "unknown" else None,
        })
    return summarize_confusion(gemini_confusion, "frames"), summarize_confusion(apple_confusion, "frames"), comparison


def duration_metrics(reference, predicted):
    confusion = confusion_zero()
    intersections = []
    for expected in reference:
        for index, actual in enumerate(predicted):
            start = max(expected["startMs"], actual["startMs"])
            end = min(expected["endMs"], actual["endMs"])
            if start < end:
                confusion[expected["pose"]][actual["pose"]] += end - start
                intersections.append({"startMs": start, "endMs": end, "durationMs": end-start,
                                      "reference": expected["pose"], "geminiPose": actual["pose"],
                                      "geminiSegmentIndex": index})
    require(sum(sum(row.values()) for row in confusion.values()) == DURATION_MS,
            "Duration intersections do not cover exactly 20 seconds")
    return summarize_confusion(confusion, "milliseconds"), intersections


def merged_posture_intervals(segments):
    merged = []
    for index, segment in enumerate(segments):
        if merged and merged[-1]["pose"] == segment["pose"] and merged[-1]["endMs"] == segment["startMs"]:
            merged[-1]["endMs"] = segment["endMs"]
            merged[-1]["sourceSegmentIndices"].append(index)
        else:
            merged.append({"startMs": segment["startMs"], "endMs": segment["endMs"],
                           "pose": segment["pose"], "sourceSegmentIndices": [index]})
    return merged


def hold_metrics(cases, segments):
    merged = merged_posture_intervals(segments)
    result = {}
    for case in cases:
        target = case["stance"]
        expected = case["groundTruth"]["expectedHold"]
        actual = next((segment for segment in merged if segment["pose"] == target
                       and segment["endMs"] - segment["startMs"] >= MINIMUM_HOLD_MS), None)
        expected_duration = expected["endMs"] - expected["startMs"]
        value = {"reference": {**expected, "durationMs": expected_duration}, "predicted": actual,
                 "signedErrorsMs": None, "overlapMs": 0, "intersectionOverUnion": 0,
                 "overlapsFirstReferenceHold": False}
        if actual:
            actual_duration = actual["endMs"] - actual["startMs"]
            overlap = max(0, min(actual["endMs"], expected["endMs"]) - max(actual["startMs"], expected["startMs"]))
            value["predicted"] = {**actual, "durationMs": actual_duration}
            value["signedErrorsMs"] = {
                "start": actual["startMs"] - expected["startMs"],
                "end": actual["endMs"] - expected["endMs"],
                "duration": actual_duration - expected_duration,
            }
            value["overlapMs"] = overlap
            value["intersectionOverUnion"] = overlap / (actual_duration + expected_duration - overlap)
            value["overlapsFirstReferenceHold"] = overlap > 0
        result[target] = value
    return {
        "diagnosticOnly": True, "minimumPredictedDurationMs": MINIMUM_HOLD_MS,
        "selection": "First contiguous interval of the target pose lasting at least 600 ms. Adjacent same-pose segments merge; unknown segments always break continuity.",
        "errorSign": "Prediction minus reference; negative means earlier/shorter.",
        "interpretation": "This interval comparison does not execute production hold verification or award/save any game score. If no overlap exists, signed errors describe a mismatched interval rather than matched boundary accuracy.",
        "targets": result,
    }


def self_check(manifest, diagnostics):
    reference, frames = validate_reference(manifest, diagnostics)
    golden = {
        "segments": [{**segment, "dogMotion": "unknown", "cameraMotion": "unknown",
                      "evidence": "Self-check reference fixture", "visibilityLimitations": ""}
                     for segment in reference],
        "boundaryUncertaintyMs": 125, "overallObservations": "Self-check only; not an API response",
    }
    segments = validate_prediction(golden)
    gemini, apple, _ = frame_metrics(frames, segments)
    duration, _ = duration_metrics(reference, segments)
    require(gemini["clearReference"]["support"] == 122, "Self-check: clear support differs")
    require(gemini["clearReference"]["correct"] == 122 and gemini["clearReference"]["unknown"] == 0,
            "Self-check: exact reference did not yield 122/122")
    require(apple["clearReference"]["correct"] == 4 and apple["clearReference"]["unknown"] == 118,
            "Self-check: frozen Apple baseline differs")
    require(duration["clearReference"]["correct"] == 16375, "Self-check: clear duration differs")
    require(all(value["signedErrorsMs"] == {"start": 0, "end": 0, "duration": 0}
                for value in hold_metrics(manifest["cases"], segments)["targets"].values()),
            "Self-check: exact hold boundaries differ")
    invalid_cases = [
        ("gap", lambda value: value["segments"][1].update(startMs=1501)),
        ("overlap", lambda value: value["segments"][1].update(startMs=1499)),
        ("zero_duration", lambda value: value["segments"][0].update(endMs=0)),
        ("out_of_bounds", lambda value: value["segments"][-1].update(endMs=20001)),
        ("invalid_pose", lambda value: value["segments"][0].update(pose="running")),
        ("invalid_motion", lambda value: value["segments"][0].update(dogMotion="calm")),
        ("invalid_camera", lambda value: value["segments"][0].update(cameraMotion="walking")),
        ("noninteger_boundary", lambda value: value["segments"][0].update(startMs=False)),
    ]
    for name, mutate in invalid_cases:
        candidate = copy.deepcopy(golden)
        mutate(candidate)
        try:
            validate_prediction(candidate)
        except ValueError:
            continue
        raise ValueError(f"Self-check accepted invalid case: {name}")
    return {"passed": True, "exactReferenceCorrectFrames": 122,
            "invalidTimelineCasesRejected": [name for name, _ in invalid_cases]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--self-test-only", action="store_true")
    args = parser.parse_args()
    manifest, diagnostics = read_json(MANIFEST), read_json(DIAGNOSTICS)
    checks = self_check(manifest, diagnostics)
    if args.self_test_only:
        print(json.dumps(checks))
        return
    out = args.out.resolve()
    prediction_path = out / "prediction.json"
    prediction = read_json(prediction_path)
    segments = validate_prediction(prediction)
    reference, frames = validate_reference(manifest, diagnostics)
    gemini, apple, comparison = frame_metrics(frames, segments)
    duration, intersections = duration_metrics(reference, segments)
    inputs = [prediction_path, MANIFEST, DIAGNOSTICS, Path(__file__)]
    inputs += [out / name for name in ("preflight.json", "request.json", "response.raw.json", "execution.json")
               if (out / name).is_file()]
    input_hashes = [{"path": path.resolve().relative_to(ROOT).as_posix()
                     if path.resolve().is_relative_to(ROOT) else str(path.resolve()), "sha256": sha256(path)}
                    for path in inputs]
    metrics = {
        "createdAt": datetime.now(timezone.utc).isoformat(), "diagnosticOnly": True,
        "independentSourceVideos": 1, "durationMs": DURATION_MS, "frameCount": len(frames),
        "reference": {
            "kind": "Single-agent visual reference frozen before first native inference; not human/expert adjudicated",
            "reviewer": manifest["cases"][0]["groundTruth"]["reviewer"],
            "boundaryUncertaintyMs": manifest["cases"][0]["groundTruth"]["boundaryUncertaintyMs"],
            "evaluationStatus": "Previously consumed exploratory diagnostic clip; not a new independent holdout",
            "capturePitchDegrees": manifest["cases"][0]["capture"]["pitchDegrees"],
            "cameraHandling": manifest["cases"][0]["capture"]["cameraHandling"],
        },
        "comparisonPolicy": {
            "intervals": "Half-open [startMs, endMs); no smoothing or filling of unknown intervals",
            "frameSampling": "Exactly the existing 150 Apple timestamps; approximately 7.5 FPS",
            "lastTimestampMs": frames[-1]["timestampMs"],
            "finalReferenceDownIntervalAbsentFromFrameSamples": {"startMs": 19875, "endMs": 20000},
            "durationMetric": "Exact intersections of the two supplied timelines; not additional model observations",
        },
        "geminiBoundaryUncertaintyMsSelfReported": prediction["boundaryUncertaintyMs"],
        "geminiFrames": gemini, "appleFrames": apple, "geminiDuration": duration,
        "firstHoldIntervals": hold_metrics(manifest["cases"], segments),
        "selfCheck": checks, "inputHashes": input_hashes,
        "limitations": [
            "One distant, low-resolution frontal handheld source; no proof for the full 0–60 degree capture range.",
            "Model-reported timing uncertainty and evidence are not independently measured calibration.",
            "No dog-motion or camera-motion accuracy metric is asserted by this posture-only comparison.",
            "No game scores, production provider changes, or acceptance claims are produced.",
        ],
    }
    for name, value in (
        ("metrics.json", metrics),
        ("frame-comparison.json", {"frameCount": len(comparison), "intervalConvention": "[startMs,endMs)",
                                   "frames": comparison, "durationIntersections": intersections}),
    ):
        (out / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"state": "evaluated", "out": str(out),
                      "geminiClearFrames": gemini["clearReference"],
                      "appleClearFrames": apple["clearReference"],
                      "geminiClearDurationMs": duration["clearReference"]}))


if __name__ == "__main__":
    main()
