"""Freeze new-source flat-towel labels before any native output on this source.

The previous two cases are copied unchanged into a separate expanded manifest.
The four original-resolution frames were visually inspected; no detector output
or interpolation was used. Rounded/folded cloth edges have 8px uncertainty.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
DIRECTORY = ROOT / 'scripts/hold-validation/mat-tracking'
MEDIA = ROOT / '.hold-validation-media/mat-handheld-v1'
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
now = datetime.now(timezone.utc).isoformat()
coordinates = [
    (0, [(209,154),(373,94),(449,132),(307,232)]),
    (1000, [(184,161),(350,96),(426,132),(286,235)]),
    (2000, [(193,153),(359,91),(435,128),(293,230)]),
    (3000, [(192,164),(359,103),(433,138),(293,241)]),
]
frames = [{'timestampMs': time, 'visibility': 'visible',
    'corners': [{'x': x/640, 'y': y/360} for x,y in points],
    'reason': 'Four cloth boundary corner locations visible; left corner is rounded and upper corner slightly folded. Approximate quadrilateral, not a perfect rigid rectangle.'}
    for time, points in coordinates]
case = {'id': 'front-flat-towel', 'dataKind': 'real-video',
    'split': 'new-source-first-fallback-probe', 'evaluationTier': 'frontal-handheld-flat-towel-exploratory',
    'videoPath': '../../../.hold-validation-media/mat-handheld-v1/front-flat-towel.mp4',
    'sha256': digest(MEDIA/'front-flat-towel.mp4'), 'sourceGroup': 'youtube-oiAZx27Tveg',
    'targetFps': 10, 'width': 640, 'height': 360, 'targetKind': 'flat-fabric-towel',
    'targetDefinition': 'Four visible outer cloth corners in clockwise order, with rounded/folded-edge uncertainty. A quadrilateral approximation to a non-rigid towel outline.',
    'provenance': {'sourceUrl': 'https://www.youtube.com/watch?v=oiAZx27Tveg',
        'title': 'Boston Terrier Puppy - On Your Mat!', 'creator': 'Poppy the Boston Terrier',
        'publishedDate': '2022-09-18', 'originalSha256': digest(MEDIA/'source-downloads/oiAZx27Tveg.mp4'),
        'sourceRangeSeconds': [3,7],
        'transformation': 'Continuous time trim only; audio removed; H.264 CRF18, original 640x360 and 30fps. No spatial crop, stabilization, interpolation, synthetic frames or speed change.',
        'license': 'No redistribution license established. User-authorized private evaluation only; no public redistribution or model training.'},
    'capture': {'view': 'frontal', 'cameraHandling': 'handheld_observed', 'reviewedBeforeInference': True,
        'reviewer': 'Codex validation agent', 'reviewerKind': 'agent', 'reviewedAt': now,
        'device': 'Unconfirmed device model; landscape video with natural camera movement, no sensor metadata.',
        'pitchDegrees': {'min': 40, 'max': 60, 'method': 'visual_estimate'},
        'cameraMotion': 'Small natural lateral translation and tilt; about 20px cloth displacement in the first second. No artificial motion.',
        'scopeNote': 'Four-second exploratory new-source check only; not a 20-second acceptance case or calibrated-angle claim.'},
    'seed': {'timestampMs': 0, 'corners': frames[0]['corners']},
    'groundTruth': {'method': 'Manual original-resolution visual corner annotation before any tracker output on this source',
        'reviewerKind': 'agent', 'independentOfTracker': True, 'frozenAt': now,
        'cornerUncertaintyPixels': 8, 'coordinateSpace': 'upright-video-top-left-normalized',
        'frames': frames, 'samplingNote': 'Sparse reviewed timestamps only. No interpolation or inference of hidden corners.'}}
manifest = json.loads((DIRECTORY/'manifest.json').read_text(encoding='utf8'))
manifest['createdAt'] = now
manifest['extendsManifestSha256'] = digest(DIRECTORY/'manifest.json')
manifest['independentSourceVideos'] = 2
manifest['limitations'] = [
    'Two creator/source videos and two visually distinct dogs, without identity adjudication; not a general accuracy benchmark.',
    'Existing platform cases are debugging/regression cases after earlier output inspection. Only the new flat-towel source has not been run through the tracker at label freeze.',
    'Clean frontal platform probe is 2 seconds and flat-towel probe is 4 seconds, both shorter than a 20-second round.',
    'Single-agent visual annotation, no human adjudication or calibrated camera angles. Rounded/folded towel corners have 8px uncertainty.',
    'Indoor platform stress case includes partial visibility and possible beyond-60-degree views.',
    'Native replay does not exercise iPhone live callbacks, manual selection timing, app flow or thermal performance.']
manifest['cases'].append(case)
target = DIRECTORY/'manifest-expanded-v3.json'
with target.open('x',encoding='utf8') as output:
    json.dump(manifest,output,indent=2,ensure_ascii=False)
    output.write('\n')
print(json.dumps({'manifest':str(target),'sha256':digest(target),'newSourceNativeInferenceInspected':False,'caseCount':len(manifest['cases'])}))
