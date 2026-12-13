"""Freeze visible non-mat taps before inspecting the new contour Auto output."""
from datetime import datetime,timezone
import hashlib,json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
folder=ROOT/'scripts/hold-validation/mat-tracking'
manifest=json.loads((folder/'manifest-expanded-v3.json').read_text())
labels={
 'front-outdoor-retreat':[(500,300,500,'Visible grass/dirt below and right of the platform; no mat at this point.')],
 'front-indoor-occlusion':[(4000,50,275,'Visible bare indoor floor left and above the foreground platform; not the distant green platform.')],
 'front-flat-towel':[(1000,100,280,'Visible wood floor below-left of the towel.'),(1000,550,130,'Visible bare wooden floor to the right of the towel, away from the radiator.')],
}
now=datetime.now(timezone.utc).isoformat()
cases=[]
for case in manifest['cases']:
 queries=[]
 for index,(time,x,y,reason) in enumerate(labels[case['id']]):
  queries.append({'id':f"{case['id']}-negative-{index+1}",'timestampMs':time,'tap':{'x':x/case['width'],'y':y/case['height']},'expectedSelection':'none','reason':reason})
 cases.append({'id':case['id'],'videoSha256':case['sha256'],'queries':queries})
result={'version':1,'kind':'frozen-real-frame-negative-mat-taps','frozenAt':now,'reviewerKind':'agent','reviewedBeforeContourAutoOutput':True,
 'limits':['Four manually chosen negative taps on three existing real frames; two source videos, not an independent population benchmark.','Existing positive ten queries and corner labels are untouched.','Expected no mat selection at the tap; other mats may be visible elsewhere in the image.'],'cases':cases}
target=folder/'negative-taps-v1.json'
with target.open('x',encoding='utf8') as file:json.dump(result,file,indent=2)
print(json.dumps({'file':str(target),'sha256':hashlib.sha256(target.read_bytes()).hexdigest(),'negativeQueries':4}))
