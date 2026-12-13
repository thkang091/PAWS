"""Freeze exact future-frame visual references before lean Auto replay output."""
from datetime import datetime,timezone
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];folder=ROOT/'scripts/hold-validation/mat-tracking'
manifest=json.loads((folder/'manifest-expanded-v3.json').read_text());now=datetime.now(timezone.utc).isoformat()
labels={
 'front-outdoor-retreat':[(1000,[(87,258),(253,270),(244,344),(35,323)],'All four top-surface platform corners visible at exact 1.2s.')],
 'front-indoor-occlusion':[(4000,None,'Hand/forearm obscures the front-right corner at exact 4.2s; no geometric error may be assigned.'),(12000,[(166,296),(270,307),(257,480),(111,449)],'All four top-surface/frame corners visible at exact 12.2s.')],
 'front-flat-towel':[(1000,[(184,158),(352,94),(427,130),(287,233)],'Four outer cloth corner locations visible at exact 1.2s, retaining rounded/folded corner uncertainty.')],
}
cases=[]
for case in manifest['cases']:
 queries=[]
 for time,points,reason in labels[case['id']]:
  old=next(frame for frame in case['groundTruth']['frames'] if frame['timestampMs']==time)
  reference={'timestampMs':time+200,'visibility':'visible' if points else 'partial','corners':[{'x':x/case['width'],'y':y/case['height']} for x,y in points] if points else None,'reason':reason,'cornerUncertaintyPixels':case['groundTruth']['cornerUncertaintyPixels']}
  queries.append({'id':f"{case['id']}-delayed-{time}",'timestampMs':time,'delayMs':200,'tap':{key:sum(p[key] for p in old['corners'])/4 for key in ('x','y')},'outputReference':reference})
 cases.append({'id':case['id'],'videoSha256':case['sha256'],'queries':queries})
result={'version':1,'kind':'frozen-real-frame-delayed-mat-taps','frozenAt':now,'reviewedBeforeLeanAutoOutput':True,'reviewerKind':'agent','cases':cases,
 'limits':['Same existing development videos, not a new-source holdout.','Four exact output frames visually inspected independently of the lean Auto result. No corner interpolation.','One hand-occluded output reference is partial and must remain geometrically unscored.','Two future real frames are buffered before scan; detection still receives the original tap frame and tap.']}
p=folder/'delayed-taps-v1.json'
with p.open('x',encoding='utf8') as file:json.dump(result,file,indent=2)
print(json.dumps({'path':str(p),'sha256':hashlib.sha256(p.read_bytes()).hexdigest(),'queries':4}))
