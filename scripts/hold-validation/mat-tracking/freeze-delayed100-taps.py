"""Append separately viewed 100ms references, preserving all frozen 200ms queries."""
from datetime import datetime,timezone
import copy,hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];folder=ROOT/'scripts/hold-validation/mat-tracking';original=folder/'delayed-taps-v1.json'
data=json.loads(original.read_text());manifest=json.loads((folder/'manifest-expanded-v3.json').read_text());now=datetime.now(timezone.utc).isoformat()
points={
 'front-outdoor-retreat':{1000:[(88,260),(254,272),(244,345),(37,325)]},
 'front-indoor-occlusion':{4000:None,12000:[(171,295),(275,307),(264,476),(116,445)]},
 'front-flat-towel':{1000:[(184,159),(351,95),(426,131),(287,234)]},
}
for group in data['cases']:
 case=next(c for c in manifest['cases'] if c['id']==group['id']);extra=[]
 for previous in group['queries']:
  query=copy.deepcopy(previous);query['id']=f"{case['id']}-delayed100-{query['timestampMs']}";query['delayMs']=100
  coords=points[case['id']][query['timestampMs']]
  query['outputReference']={'timestampMs':query['timestampMs']+100,'visibility':'visible' if coords else 'partial',
   'corners':[{'x':x/case['width'],'y':y/case['height']} for x,y in coords] if coords else None,
   'reason':'Actual 100ms-later source frame visually inspected; all four boundary corner locations visible.' if coords else 'Actual 4.1s source frame: hand/forearm hides the front-right corner. No inferred corner or geometric error.',
   'cornerUncertaintyPixels':case['groundTruth']['cornerUncertaintyPixels'],'frozenAt':now}
  extra.append(query)
 group['queries'].extend(extra)
data['frozenAt']=now;data['extendsQuerySetSha256']=hashlib.sha256(original.read_bytes()).hexdigest()
data['limits']=['Same development videos, not a new-source holdout.','Original four 200ms query objects are unchanged; four independently inspected 100ms queries are appended.','No interpolation. The hand-occluded indoor4.1s and4.2s references remain unscored.','Requested delay is100/200ms; actual decoded timestamps are recorded and may differ by a video frame.']
target=folder/'delayed-taps-v2.json'
with target.open('x',encoding='utf8') as file:json.dump(data,file,indent=2)
print(json.dumps({'file':str(target),'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'queries':8}))
