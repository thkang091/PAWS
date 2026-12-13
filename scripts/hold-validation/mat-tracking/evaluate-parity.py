"""Compare actual zero-delay live results to the preserved original CGImage baseline."""
import argparse,json,importlib.util
from pathlib import Path
spec=importlib.util.spec_from_file_location('auto_metrics',Path(__file__).with_name('evaluate-auto.py'));auto=importlib.util.module_from_spec(spec);spec.loader.exec_module(auto)

def chosen(response):
 if not isinstance(response,dict):return None
 i=response.get('selectedIndex');items=response.get('candidates',[])
 return items[i] if isinstance(i,int) and not isinstance(i,bool) and 0<=i<len(items) else None

def main():
 p=argparse.ArgumentParser();p.add_argument('native_directory',type=Path);p.add_argument('output',type=Path);a=p.parse_args();rows=[]
 for mode in ('auto','auto-negative'):
  run=json.loads((a.native_directory/mode/'native-run.json').read_text());assert run['compileStatus']=='passed'
  for source in run['cases']:
   replay=json.loads((a.native_directory/mode/source['analysisFile']).read_text())
   for q in replay['queries']:
    assert q.get('requestedDelayMs',0)==0
    live=q.get('live');old=q.get('baseline');lc,oc=chosen(live),chosen(old)
    no_errors=not q.get('liveError') and not q.get('baselineError')
    same_presence=no_errors and bool(lc)==bool(oc)
    exact_selected=same_presence and lc==oc
    exact_all=no_errors and live.get('candidates')==old.get('candidates') and live.get('selectedIndex')==old.get('selectedIndex')
    geometric=auto.cyclic_metrics(lc['corners'],oc['corners'],q['frameWidth'],q['frameHeight']) if lc and oc and auto.valid_quad(lc.get('corners')) and auto.valid_quad(oc.get('corners')) else None
    rows.append({'id':q['id'],'mode':mode,'liveError':q.get('liveError'),'baselineError':q.get('baselineError'),
      'liveCandidateCount':len(live.get('candidates',[])) if live else None,'baselineCandidateCount':len(old.get('candidates',[])) if old else None,
      'liveSelectedIndex':live.get('selectedIndex') if live else None,'baselineSelectedIndex':old.get('selectedIndex') if old else None,
      'selectionPresenceAgrees':same_presence,'selectedCandidateExactlyEqual':exact_selected,'allCandidatesAndSelectionExactlyEqual':exact_all,
      'selectedBoundaryDifference':geometric})
 summary={'queryCount':len(rows),'selectionPresenceAgreement':sum(r['selectionPresenceAgrees'] for r in rows),
  'exactSelectedCandidateAgreementIncludingBothEmpty':sum(r['selectedCandidateExactlyEqual'] for r in rows),
  'exactAllCandidateAndSelectionAgreement':sum(r['allCandidatesAndSelectionExactlyEqual'] for r in rows)}
 result={'version':1,'kind':'empirical-zero-lag-baseline-parity','summary':summary,'queries':rows,
  'limitation':'Live input is the copied max640 buffer converted to CGImage; legacy frame decoding permits max1920. These clips are no larger than640, but buffer/color conversion may still affect Vision output. Equality is measured, not assumed from copied heuristic settings.'}
 with a.output.open('x',encoding='utf8') as f:json.dump(result,f,indent=2)
 print(json.dumps({'output':str(a.output),'summary':summary}))

if __name__=='__main__':main()
