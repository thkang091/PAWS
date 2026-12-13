"""Evaluate actual Auto output without treating misses as zero geometric error."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import statistics

from evaluate import metrics

ROOT=Path(__file__).resolve().parents[3]
read=lambda p:json.loads(p.read_text(encoding='utf8'))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()

def valid_quad(points):
    if not isinstance(points,list) or len(points)!=4:return False
    if any(not isinstance(p,dict) or any(not isinstance(p.get(k),(int,float)) or not math.isfinite(p[k]) or not 0<=p[k]<=1 for k in ('x','y')) for p in points):return False
    turns=[]
    for i,a in enumerate(points):
        b,c=points[(i+1)%4],points[(i+2)%4]
        turns.append((b['x']-a['x'])*(c['y']-b['y'])-(b['y']-a['y'])*(c['x']-b['x']))
    return all(v>0 for v in turns)

def cyclic_metrics(prediction,reference,width,height):
    assert valid_quad(prediction) and valid_quad(reference)
    # Preserve winding. Starting corner name is not physical correspondence in Auto.
    candidates=[]
    for offset in range(4):
        measured=metrics(prediction[offset:]+prediction[:offset],reference,width,height)
        candidates.append(dict(measured,clockwiseCyclicOffset=offset))
    return min(candidates,key=lambda row:row['meanCornerErrorPixels'])

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('native_directory',type=Path)
    parser.add_argument('output',type=Path)
    parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json')
    parser.add_argument('--stage-audit',type=Path,required=True)
    args=parser.parse_args()
    manifest,run,audit=read(args.manifest),read(args.native_directory/'native-run.json'),read(args.stage_audit)
    assert run['kind']=='production-live-mat-scan-native-replay' and run['compileStatus']=='passed'
    assert run['trackerSha256']==audit['trackerSha256']
    assert run['harnessSha256']==next(f['sha256'] for f in audit['files'] if f['path']=='scripts/hold-validation/mat-tracking/auto-main.swift')
    assert run['baselineSourceSha256']==audit['baselineSourceSha256']
    assert run['manifestSha256']==digest(args.manifest)==audit['manifestSha256']
    result={'version':1,'kind':'actual-live-auto-comparison','actualNativeInference':True,'actualIPhoneCapture':False,
        'acceptanceEstablished':False,'annotationAssistedTaps':True,'trackerSha256':run['trackerSha256'],
        'manifestSha256':run['manifestSha256'],'cornerMatching':'Best of four clockwise cyclic rotations; no reversed or arbitrary point matching. Manual tracking metrics retain fixed seed correspondence.',
        'limitations':manifest['limitations']+['Centroid taps derived from references. No end-to-end user tap, device latency or mat semantic recognition claim.'], 'cases':[]}
    for case in manifest['cases']:
        provenance=next(row for row in run['cases'] if row['id']==case['id'])
        assert provenance['status']=='scanned' and provenance['videoSha256']==case['sha256']
        replay=read(args.native_directory/provenance['analysisFile'])
        assert replay['kind']=='production-live-mat-scan-replay'
        rows=[]
        for query in replay['queries']:
            reference=next(f for f in case['groundTruth']['frames'] if f['timestampMs']==query['referenceTimestampMs'])
            assert reference['visibility']=='visible' and query['manualSeedSupplied'] is False
            assert len(query['warmFrames'])>=3 and all(f['actualVideoMs']<=reference['timestampMs']+.1 for f in query['warmFrames'])
            expected_tap={key:sum(p[key] for p in reference['corners'])/4 for key in ('x','y')}
            assert all(abs(query['tap'][key]-expected_tap[key])<1e-12 for key in ('x','y'))
            row={'id':query['id'],'timestampMs':reference['timestampMs'],'tap':query['tap'],'warmFrameCount':len(query['warmFrames'])}
            for method in ('live','baseline'):
                output=query.get(method)
                candidates=output.get('candidates',[]) if output else []
                selected=output.get('selectedIndex') if output else None
                selected_valid=isinstance(selected,int) and not isinstance(selected,bool) and 0<=selected<len(candidates)
                time=output.get('timestampMs') if output else None
                matched=isinstance(time,(int,float)) and abs(time-reference['timestampMs'])<=60
                if method=='live':matched=matched and output.get('frameId')==query['frameId']
                candidate_metrics=[cyclic_metrics(c['corners'],reference['corners'],case['width'],case['height']) if matched and valid_quad(c.get('corners')) else None for c in candidates]
                selected_error=candidate_metrics[selected] if selected_valid else None
                row[method]={'error':query.get(method+'Error'),'candidateCount':len(candidates),'selectedIndex':selected,
                    'selectedCandidate':candidates[selected] if selected_valid else None,'nativeTimestampMs':time,'referenceFrameMatched':matched,
                    'selectedError':selected_error,'bestCandidateIoU':max((m['polygonIoU'] for m in candidate_metrics if m),default=None),
                    'processingMs':query[method+'ProcessingMs']}
            rows.append(row)
        summary={}
        for method in ('live','baseline'):
            values=[row[method] for row in rows]
            scored=[v['selectedError'] for v in values if v['selectedError']]
            summary[method]={'queryCount':len(values),'errorCount':sum(v['error'] is not None for v in values),
                'selectedCount':sum(v['selectedCandidate'] is not None for v in values),
                'scoredSelectionCount':len(scored),'noSelectionCount':sum(v['selectedCandidate'] is None for v in values),
                'meanSelectedCornerErrorPixels':statistics.mean(m['meanCornerErrorPixels'] for m in scored) if scored else None,
                'meanSelectedPolygonIoU':statistics.mean(m['polygonIoU'] for m in scored) if scored else None,
                'medianMacOSProcessingMs':statistics.median(v['processingMs'] for v in values)}
        result['cases'].append({'id':case['id'],'sourceGroup':case['sourceGroup'],'referenceUncertaintyPixels':case['groundTruth']['cornerUncertaintyPixels'],'summary':summary,'queries':rows})
    with args.output.open('x',encoding='utf8') as file:json.dump(result,file,indent=2)
    print(json.dumps({'output':str(args.output),'caseCount':len(result['cases']),'acceptanceEstablished':False}))

if __name__=='__main__':main()
