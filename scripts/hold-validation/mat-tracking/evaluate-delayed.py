"""Measure real delayed scan output only against exact frozen later-frame labels."""
import argparse,hashlib,json
from pathlib import Path
import importlib.util
ROOT=Path(__file__).resolve().parents[3]
spec=importlib.util.spec_from_file_location('auto_metrics',Path(__file__).with_name('evaluate-auto.py'));auto=importlib.util.module_from_spec(spec);spec.loader.exec_module(auto)
read=lambda path:json.loads(path.read_text(encoding='utf8'))
sha=lambda path:hashlib.sha256(path.read_bytes()).hexdigest()

def selected(output):
 if not isinstance(output,dict):return None
 index=output.get('selectedIndex');candidates=output.get('candidates',[])
 return candidates[index] if isinstance(index,int) and not isinstance(index,bool) and 0<=index<len(candidates) else None

def main():
 parser=argparse.ArgumentParser();parser.add_argument('native_directory',type=Path);parser.add_argument('output',type=Path);parser.add_argument('--stage-audit',type=Path,required=True)
 parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json');parser.add_argument('--query-set',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/delayed-taps-v1.json')
 args=parser.parse_args();run=read(args.native_directory/'native-run.json');audit=read(args.stage_audit);query_set=read(args.query_set);manifest=read(args.manifest)
 assert run['compileStatus']=='passed' and run['queryMode']=='delayed-taps'
 assert run['trackerSha256']==audit['trackerSha256'] and run['baselineSourceSha256']==audit['baselineSourceSha256']
 assert run['harnessSha256']==next(f['sha256'] for f in audit['files'] if f['path']=='scripts/hold-validation/mat-tracking/auto-main.swift')
 assert run['manifestSha256']==sha(args.manifest)==audit['manifestSha256']
 assert run['querySetSha256']==sha(args.query_set)==audit['delayedQuerySetSha256']
 rows=[]
 for group in query_set['cases']:
  case=next(c for c in manifest['cases'] if c['id']==group['id']);source=next(c for c in run['cases'] if c['id']==group['id']);assert source['status']=='scanned' and source['videoSha256']==group['videoSha256']
  replay=read(args.native_directory/source['analysisFile'])
  for expected in group['queries']:
   actual=next(q for q in replay['queries'] if q['id']==expected['id']);reference=expected['outputReference']
   assert actual['tap']==expected['tap'] and actual['referenceTimestampMs']==expected['timestampMs'] and actual['requestedDelayMs']==expected['delayMs']
   assert actual['manualSeedSupplied'] is False and actual['latestFrameId']>actual['frameId']
   assert abs(actual['actualVideoMs']-expected['timestampMs'])<=60 and abs(actual['latestVideoMs']-reference['timestampMs'])<=60
   assert all(frame['actualVideoMs']<=reference['timestampMs']+.1 for frame in actual['warmFrames'])
   live=actual.get('live');candidate=selected(live);baseline=selected(actual.get('baseline'));diagnostic=actual.get('liveDiagnostic') or {}
   matched=bool(live) and live.get('frameId')==actual['latestFrameId'] and abs(live.get('timestampMs',-1)-actual['latestVideoMs'])<=.1
   transported=diagnostic.get('transported') is True
   exact_reference_time=abs(actual['latestVideoMs']-reference['timestampMs'])<1
   scored=bool(candidate) and matched and exact_reference_time and reference['visibility']=='visible' and auto.valid_quad(candidate.get('corners'))
   error=auto.cyclic_metrics(candidate['corners'],reference['corners'],case['width'],case['height']) if scored else None
   static_error=auto.cyclic_metrics(baseline['corners'],reference['corners'],case['width'],case['height']) if baseline and exact_reference_time and reference['visibility']=='visible' and auto.valid_quad(baseline.get('corners')) else None
   rows.append({'id':expected['id'],'caseId':case['id'],'tapTimestampMs':expected['timestampMs'],'requestedDelayMs':expected['delayMs'],
    'actualTapVideoMs':actual['actualVideoMs'],'actualLatestVideoMs':actual['latestVideoMs'],'tapFrameId':actual['frameId'],'latestFrameId':actual['latestFrameId'],
    'tap':expected['tap'],'outputReference':reference,'outputReferenceExactTimestampMatched':exact_reference_time,'liveError':actual.get('liveError'),'returnedFrameId':live.get('frameId') if live else None,
    'returnedTimestampMs':live.get('timestampMs') if live else None,'returnedLatestFrame':matched,'selectedCandidate':candidate,
    'tapFrameBaselineCandidate':baseline,'nativeTransportDiagnostic':diagnostic,'nativeTransportRecorded':transported,
    'selectedBoundaryAtWrongFrameOrWithoutTransport':bool(candidate) and (not matched or not transported),
    'selectedErrorOnExactVisibleOutputReference':error,'staticTapFrameBaselineErrorOnOutputReference':static_error,'processingMs':actual['liveProcessingMs']})
 summary={'queryCount':len(rows),'selectedCount':sum(r['selectedCandidate'] is not None for r in rows),
  'nativeErrors':sum(r['liveError'] is not None for r in rows),'correctLatestFrameResponses':sum(r['returnedLatestFrame'] for r in rows),
  'recordedTransportSelections':sum(r['selectedCandidate'] is not None and r['nativeTransportRecorded'] for r in rows),
  'wrongFrameOrUntransportedSelections':sum(r['selectedBoundaryAtWrongFrameOrWithoutTransport'] for r in rows),
  'geometricallyScoredSelections':sum(r['selectedErrorOnExactVisibleOutputReference'] is not None for r in rows)}
 summary['byRequestedDelayMs']={str(delay):{'queryCount':sum(r['requestedDelayMs']==delay for r in rows),
  'selectedCount':sum(r['requestedDelayMs']==delay and r['selectedCandidate'] is not None for r in rows),
  'nativeErrors':sum(r['requestedDelayMs']==delay and r['liveError'] is not None for r in rows),
  'wrongFrameOrUntransportedSelections':sum(r['requestedDelayMs']==delay and r['selectedBoundaryAtWrongFrameOrWithoutTransport'] for r in rows),
  'geometricallyScoredSelections':sum(r['requestedDelayMs']==delay and r['selectedErrorOnExactVisibleOutputReference'] is not None for r in rows)} for delay in sorted(set(r['requestedDelayMs'] for r in rows))}
 result={'version':1,'kind':'actual-delayed-mat-scan-transport','trackerSha256':run['trackerSha256'],'querySetSha256':run['querySetSha256'],'actualNativeInference':True,'actualIPhoneCapture':False,'acceptanceEstablished':False,'limitations':query_set['limits'],'summary':summary,'queries':rows}
 with args.output.open('x',encoding='utf8') as file:json.dump(result,file,indent=2)
 print(json.dumps({'output':str(args.output),'summary':summary}))

if __name__=='__main__':main()
