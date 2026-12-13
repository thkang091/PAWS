"""Measure actual native replay against frozen, sparse visual references.

Lost/unobserved frames never receive zero error. Coverage is reported separately.
No interpolation of reference labels, no aggregate population accuracy claim.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import statistics

ROOT = Path(__file__).resolve().parents[3]
read = lambda path: json.loads(path.read_text(encoding='utf-8'))
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()

def polygon_area(points):
    return abs(sum(a['x']*b['y']-b['x']*a['y'] for a,b in zip(points,points[1:]+points[:1])))/2 if len(points)>2 else 0

def intersection(subject, clip):
    output=subject[:]
    def cross(a,b,p): return (b['x']-a['x'])*(p['y']-a['y'])-(b['y']-a['y'])*(p['x']-a['x'])
    for a,b in zip(clip,clip[1:]+clip[:1]):
        source,output=output,[]
        if not source: break
        previous=source[-1]
        for current in source:
            before,after=cross(a,b,previous),cross(a,b,current)
            if (before>=0)!=(after>=0):
                fraction=before/(before-after)
                output.append({'x':previous['x']+fraction*(current['x']-previous['x']), 'y':previous['y']+fraction*(current['y']-previous['y'])})
            if after>=0: output.append(current)
            previous=current
    return output

def metrics(prediction, reference, width, height):
    errors=[math.hypot((a['x']-b['x'])*width,(a['y']-b['y'])*height) for a,b in zip(prediction,reference)]
    overlap=polygon_area(intersection(prediction,reference))
    union=polygon_area(prediction)+polygon_area(reference)-overlap
    return {'meanCornerErrorPixels':statistics.mean(errors),'maximumCornerErrorPixels':max(errors),
            'meanCornerErrorDiagonalFraction':statistics.mean(errors)/math.hypot(width,height),'polygonIoU':overlap/union if union>0 else None}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('native_directory',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest.json')
    parser.add_argument('--stage-audit',type=Path,default=ROOT/'docs/qa/mat-tracking-2026-11-15/manual-probe-v1-stage-audit.json')
    args=parser.parse_args()
    manifest,run,audit=read(args.manifest),read(args.native_directory/'native-run.json'),read(args.stage_audit)
    assert run['compileStatus']=='passed' and run['trackerSha256']==audit['trackerSha256']
    assert run['harnessSha256']==next(f['sha256'] for f in audit['files'] if f['path']=='scripts/hold-validation/mat-tracking/main.swift')
    assert run['manifestSha256']==digest(args.manifest)==audit['manifestSha256']
    result={'version':1,'kind':'sparse-manual-corner-comparison','actualNativeInference':True,'actualIPhoneCapture':False,
        'acceptanceEstablished':False,'trackerSha256':run['trackerSha256'],'manifestSha256':run['manifestSha256'],
        'limitations':manifest['limitations']+['Seed frame excluded. Lost frames excluded from geometric error and retained in coverage. Sparse references are not interpolated.'], 'cases':[]}
    for case in manifest['cases']:
        provenance=next(row for row in run['cases'] if row['id']==case['id'])
        assert provenance['status']=='replayed' and provenance['videoSha256']==case['sha256']
        analysis=read(args.native_directory/provenance['analysisFile'])
        assert analysis['seed']==case['seed']
        frames=analysis['frames']
        assert all(a['actualVideoMs']<b['actualVideoMs'] for a,b in zip(frames,frames[1:]))
        rows=[]
        for annotation in case['groundTruth']['frames']:
            time=annotation['timestampMs']
            if time<=case['seed']['timestampMs']: continue
            predicted=min(frames,key=lambda frame:abs(frame['actualVideoMs']-time))
            matched=abs(predicted['actualVideoMs']-time)<=60
            tracked=matched and predicted['phase']=='tracking' and isinstance(predicted.get('corners'),list) and len(predicted['corners'])==4
            visible=annotation['visibility']=='visible'
            rows.append({'timestampMs':time,'referenceVisibility':annotation['visibility'],'referenceReason':annotation['reason'],
                'nativeTimestampMs':predicted['actualVideoMs'] if matched else None,'nativePhase':predicted['phase'] if matched else 'missing',
                'trackingAvailable':tracked,'confidence':predicted['confidence'] if matched else None,
                'trackerError':metrics(predicted['corners'],annotation['corners'],case['width'],case['height']) if tracked and visible else None,
                'staticScreenBaselineError':metrics(case['seed']['corners'],annotation['corners'],case['width'],case['height']) if visible else None})
        visible=[row for row in rows if row['referenceVisibility']=='visible']
        scored=[row for row in visible if row['trackerError'] is not None]
        active=[frame for frame in frames if frame['actualVideoMs']>case['seed']['timestampMs']]
        summarize=lambda key,source: statistics.mean(row[key]['meanCornerErrorPixels'] for row in source) if source else None
        result['cases'].append({'id':case['id'],'evaluationTier':case['evaluationTier'],'sourceGroup':case['sourceGroup'],
            'seedExcluded':True,'referenceUncertaintyPixels':case['groundTruth']['cornerUncertaintyPixels'],
            'visibleReferenceCount':len(visible),'trackedVisibleReferenceCount':len(scored),'visibleReferenceCoverage':len(scored)/len(visible) if visible else None,
            'nativeFramesAfterSeed':len(active),'nativeTrackingFrames':sum(frame['phase']=='tracking' for frame in active),
            'meanCornerErrorPixelsOnTrackedReferences':summarize('trackerError',scored),
            'staticBaselineMeanErrorPixelsOnAllVisibleReferences':summarize('staticScreenBaselineError',visible),
            'staticBaselineMeanErrorPixelsOnSameTrackedReferences':summarize('staticScreenBaselineError',scored),
            'meanPolygonIoUOnTrackedReferences':statistics.mean(row['trackerError']['polygonIoU'] for row in scored) if scored else None,
            'medianProcessingMsOnMacOS':statistics.median(frame['processingMs'] for frame in active) if active else None,
            'firstLostVideoMs':next((frame['actualVideoMs'] for frame in active if frame['phase']=='lost'),None),'references':rows})
    args.output.parent.mkdir(parents=True,exist_ok=True)
    with args.output.open('x',encoding='utf-8') as destination: json.dump(result,destination,indent=2)
    print(json.dumps({'output':str(args.output),'cases':len(result['cases']),'acceptanceEstablished':False}))

if __name__=='__main__': main()
