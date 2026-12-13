"""Display actual scan responses at independently labelled non-mat taps."""
import argparse,io,json,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'.expo/pose-visual-tools'))
from PIL import Image,ImageDraw,ImageFont

def main():
 parser=argparse.ArgumentParser();parser.add_argument('metrics',type=Path);parser.add_argument('output_directory',type=Path)
 parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json')
 args=parser.parse_args();report=json.loads(args.metrics.read_text());manifest=json.loads(args.manifest.read_text());args.output_directory.mkdir(parents=True,exist_ok=True)
 ff=ROOT/'.expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe';font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',18);title=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',20)
 for query in report['queries']:
  case=next(c for c in manifest['cases'] if c['id']==query['caseId']);source=(args.manifest.parent/case['videoPath']).resolve();target=args.output_directory/(query['id']+'.png')
  if target.exists():raise RuntimeError('Use a fresh output directory.')
  decoded=subprocess.run([str(ff),'-hide_banner','-loglevel','error','-ss',str(query['timestampMs']/1000),'-i',str(source),'-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True)
  picture=Image.open(io.BytesIO(decoded.stdout)).convert('RGB');panel=max(420,case['width']+30);canvas=Image.new('RGB',(panel*2,case['height']+210),'#12221a');draw=ImageDraw.Draw(canvas)
  draw.text((15,12),query['id']+' / real non-mat tap',font=title,fill='white')
  for index,method in enumerate(('live','baseline')):
   x=index*panel+15;y=90;data=query[method];canvas.paste(picture,(x,y));draw.text((x,45),'New Auto' if method=='live' else 'Old rectangle heuristic',font=title,fill='white')
   if data['selectedCandidate'] and data['referenceFrameMatched']:
    points=[(x+p['x']*case['width'],y+p['y']*case['height']) for p in data['selectedCandidate']['corners']];draw.line(points+[points[0]],fill='#ef8b8b',width=4)
   px=x+query['tap']['x']*case['width'];py=y+query['tap']['y']*case['height'];draw.ellipse((px-6,py-6,px+6,py+6),fill='white',outline='black',width=2)
   label='FALSE selection at non-mat tap' if data['falseSelectionAtNonMatTap'] else 'No mat selected' if data['correctNoSelection'] else 'Unscored native error / frame mismatch'
   draw.text((x,y+case['height']+12),label,font=font,fill='#ef8b8b' if data['falseSelectionAtNonMatTap'] else '#4ee4b4')
  draw.text((15,case['height']+155),'White point: frozen non-mat tap. Other mats may be visible elsewhere.',font=font,fill='white')
  draw.text((15,case['height']+181),'Stored real frames; macOS native output; no device or population accuracy claim.',font=font,fill='#bdcbbf');canvas.save(target);print(target)

if __name__=='__main__':main()
