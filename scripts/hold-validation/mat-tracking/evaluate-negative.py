"""Score separately frozen non-mat taps; misses and native errors stay distinct."""
import argparse,hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
read=lambda path:json.loads(path.read_text(encoding='utf8'))
sha=lambda path:hashlib.sha256(path.read_bytes()).hexdigest()

def main():
 parser=argparse.ArgumentParser()
 parser.add_argument('native_directory',type=Path)
 parser.add_argument('output',type=Path)
 parser.add_argument('--stage-audit',type=Path,required=True)
 parser.add_argument('--query-set',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/negative-taps-v1.json')
 parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json')
 args=parser.parse_args();run=read(args.native_directory/'native-run.json');audit=read(args.stage_audit);query_set=read(args.query_set)
 assert run['compileStatus']=='passed' and run['queryMode']=='negative-taps'
 assert run['trackerSha256']==audit['trackerSha256'] and run['baselineSourceSha256']==audit['baselineSourceSha256']
 assert run['harnessSha256']==next(f['sha256'] for f in audit['files'] if f['path']=='scripts/hold-validation/mat-tracking/auto-main.swift')
 assert run['manifestSha256']==sha(args.manifest)==audit['manifestSha256']
 assert run['querySetSha256']==sha(args.query_set)==audit['negativeQuerySetSha256']
 rows=[]
 for group in query_set['cases']:
  source=next(c for c in run['cases'] if c['id']==group['id']);assert source['status']=='scanned' and source['videoSha256']==group['videoSha256']
  replay=read(args.native_directory/source['analysisFile'])
  for expected in group['queries']:
   actual=next(q for q in replay['queries'] if q['id']==expected['id'])
   assert actual['tap']==expected['tap'] and actual['referenceTimestampMs']==expected['timestampMs'] and actual['manualSeedSupplied'] is False
   assert len(actual['warmFrames'])>=3 and all(f['actualVideoMs']<=expected['timestampMs']+.1 for f in actual['warmFrames'])
   row={'id':expected['id'],'caseId':group['id'],'timestampMs':expected['timestampMs'],'tap':expected['tap'],'reason':expected['reason']}
   for method in ('live','baseline'):
    output=actual.get(method);index=output.get('selectedIndex') if output else None;candidates=output.get('candidates',[]) if output else []
    selected=isinstance(index,int) and not isinstance(index,bool) and 0<=index<len(candidates)
    error=actual.get(method+'Error')
    matched=bool(output) and isinstance(output.get('timestampMs'),(int,float)) and abs(output['timestampMs']-expected['timestampMs'])<=60
    if method=='live':matched=matched and output.get('frameId')==actual['frameId']
    row[method]={'selectedIndex':index,'candidateCount':len(candidates),'selectedCandidate':candidates[index] if selected else None,
     'nativeError':error,'referenceFrameMatched':matched,'falseSelectionAtNonMatTap':selected if matched else None,
     'correctNoSelection':not selected and not error and matched,'processingMs':actual[method+'ProcessingMs']}
   rows.append(row)
 summary={method:{'queryCount':len(rows),'falseSelections':sum(r[method]['falseSelectionAtNonMatTap'] is True for r in rows),
  'correctNoSelectionCount':sum(r[method]['correctNoSelection'] for r in rows),'nativeErrors':sum(r[method]['nativeError'] is not None for r in rows),
  'unmatchedFrames':sum(not r[method]['referenceFrameMatched'] for r in rows)} for method in ('live','baseline')}
 result={'version':1,'kind':'actual-native-negative-mat-tap-comparison','trackerSha256':run['trackerSha256'],'querySetSha256':run['querySetSha256'],
  'actualNativeInference':True,'actualIPhoneCapture':False,'generalAccuracyEstablished':False,'limitations':query_set['limits'],'summary':summary,'queries':rows}
 with args.output.open('x',encoding='utf8') as file:json.dump(result,file,indent=2)
 print(json.dumps({'output':str(args.output),'summary':summary}))

if __name__=='__main__':main()
