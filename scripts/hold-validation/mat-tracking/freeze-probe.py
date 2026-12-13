"""Freeze manual visual annotations before native tracker results exist.

Coordinates were inspected at original 360x640 resolution. These are one-agent
visual labels with 5px uncertainty, not human-adjudicated ground truth.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DIRECTORY = ROOT / 'scripts/hold-validation/mat-tracking'
MEDIA = ROOT / '.hold-validation-media/mat-handheld-v1'
SOURCE = MEDIA / 'source-downloads/RXq7Mt3pJlM.mp4'
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
quad = lambda coordinates: [{'x': x/360, 'y': y/640} for x, y in coordinates]
def frame(time, points=None, reason=None):
    return {'timestampMs': time, 'visibility': 'visible' if points else 'partial',
            'corners': quad(points) if points else None, 'reason': reason or 'Four outer top-surface/frame corner locations visually reviewed.'}

outdoor = [
    frame(0, [(80,279),(274,293),(267,399),(15,372)]),
    frame(500, [(90,267),(261,282),(246,357),(33,337)]),
    frame(1000, [(92,260),(252,275),(242,343),(40,324)]),
    frame(1500, [(79,255),(250,263),(238,339),(26,323)]),
]
indoor = [
    frame(4000, [(177,309),(289,339),(265,549),(104,490)]),
    frame(5000, reason='Right target edge leaves the image; hand and dog occlude target.'),
    frame(6000, reason='Rear-left corner obscured by the dog; do not extrapolate hidden corners.'),
    frame(8000, reason='Rear-left corner partly obscured by the dog; insufficient independent four-corner reference.'),
    frame(10000, reason='Hand covers the front target boundary; corner reference withheld.'),
    frame(12000, [(177,296),(280,309),(270,478),(123,443)]),
    frame(14000, reason='Dog ear overlaps rear-left corner; four-corner reference withheld.'),
    frame(16000, reason='Right target corners leave the image; do not extrapolate.'),
    frame(18000, [(155,281),(257,287),(256,442),(117,424)]),
    frame(19000, [(159,288),(255,297),(256,452),(117,434)]),
]
now = datetime.now(timezone.utc).isoformat()
def case(identifier, filename, source_range, annotations, tier):
    video = MEDIA / filename
    return {'id': identifier, 'dataKind': 'real-video', 'split': 'exploratory-first-probe', 'evaluationTier': tier,
        'videoPath': '../../../.hold-validation-media/mat-handheld-v1/' + filename, 'sha256': digest(video),
        'sourceGroup': 'youtube-RXq7Mt3pJlM', 'targetFps': 10, 'width': 360, 'height': 640,
        'targetKind': 'low-training-platform', 'targetDefinition': 'Outer top-surface/frame quadrilateral, excluding legs. Not a flat fabric blanket.',
        'provenance': {'sourceUrl': 'https://www.youtube.com/watch?v=RXq7Mt3pJlM',
            'title': 'Teach Your Dog to Station on a Mat', 'creator': 'Sarah Certified - Dog Training',
            'publishedDate': '2022-12-20', 'originalSha256': digest(SOURCE), 'sourceRangeSeconds': source_range,
            'transformation': 'Continuous time trim only; audio removed; H.264 CRF18, original360x640 and30fps. No spatial crop, stabilization, interpolation, synthetic frames or speed change.',
            'license': 'No redistribution license established. User-authorized private evaluation only; no public redistribution or model training.'},
        'capture': {'view': 'front_oblique', 'cameraHandling': 'handheld_observed', 'reviewedBeforeInference': True,
            'reviewer': 'Codex validation agent', 'reviewerKind': 'agent', 'reviewedAt': now,
            'device': 'Unconfirmed camera model; phone-like portrait video and visible natural camera movement. No sensor metadata.',
            'pitchDegrees': {'min': 30 if tier == 'frontal-handheld-exploratory' else 35,
                'max': 60 if tier == 'frontal-handheld-exploratory' else 75, 'method': 'visual_estimate'},
            'cameraMotion': 'Retreat/translation with roll and scale change' if tier == 'frontal-handheld-exploratory' else 'Approach/retreat/roll, hand occlusion and partial target exit',
            'scopeNote': 'Exploratory, no calibrated angle claim.' if tier == 'frontal-handheld-exploratory' else 'Stress case includes close downward views possibly beyond60degrees; not counted as0-60degree acceptance evidence.'},
        'seed': {'timestampMs': annotations[0]['timestampMs'], 'corners': annotations[0]['corners']},
        'groundTruth': {'method': 'Manual original-resolution visual corner annotation before tracker output',
            'reviewerKind': 'agent', 'independentOfTracker': True, 'frozenAt': now, 'cornerUncertaintyPixels': 5,
            'coordinateSpace': 'upright-video-top-left-normalized', 'frames': annotations,
            'samplingNote': 'Sparse reviewed timestamps only; do not interpolate unobserved corner labels or treat unlabelled frames as correct.'}}

manifest = {'version': 1, 'captureProtocol': 'mat-handheld-front-v1', 'createdAt': now,
    'independentSourceVideos': 1, 'independentDogsVerified': False, 'accuracyEstablished': False,
    'limitations': ['One creator/source and one visually apparent dog; not a general accuracy benchmark.',
        'Training platforms rather than flat fabric mats. The clean frontal retreat probe is only2seconds.',
        'Single-agent visual annotation, no human adjudication or calibrated camera angles.',
        'Indoor stress case includes partial visibility and possible beyond60degree views.',
        'Native replay does not exercise iPhone live callbacks, manual selection timing, app flow or thermal performance.'],
    'cases': [case('front-outdoor-retreat', 'front-outdoor-retreat.mp4', [11.5,13.5], outdoor, 'frontal-handheld-exploratory'),
              case('front-indoor-occlusion', 'front-indoor-platform.mp4', [21,41], indoor, 'occlusion-and-steep-angle-challenge')]}
with (DIRECTORY / 'manifest.json').open('x', encoding='utf-8') as output:
    json.dump(manifest, output, indent=2, ensure_ascii=False)
    output.write('\n')
print(json.dumps({'manifest': str(DIRECTORY / 'manifest.json'), 'caseCount': 2, 'nativeInferenceInspected': False}))
