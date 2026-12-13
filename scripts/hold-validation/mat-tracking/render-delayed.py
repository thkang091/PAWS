"""Show the actual tap frame and the buffered later frame without invented corners."""
import argparse,io,json,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3];sys.path.insert(0,str(ROOT/'.expo/pose-visual-tools'))
from PIL import Image,ImageDraw,ImageFont

def main():
 parser=argparse.ArgumentParser();parser.add_argument('metrics',type=Path);parser.add_argument('output_directory',type=Path)
 parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json')
 args=parser.parse_args();report=json.loads(args.metrics.read_text());manifest=json.loads(args.manifest.read_text());args.output_directory.mkdir(parents=True,exist_ok=True)
 ff=ROOT/'.expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe';font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',17);title=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',20)
 for query in report['queries']:
  case=next(c for c in manifest['cases'] if c['id']==query['caseId']);source=(args.manifest.parent/case['videoPath']).resolve();target=args.output_directory/(query['id']+'.png')
  if target.exists():raise RuntimeError('Choose a fresh output directory.')
  panel=max(440,case['width']+30);canvas=Image.new('RGB',(panel*2,case['height']+245),'#12221a');draw=ImageDraw.Draw(canvas)
  draw.text((15,12),query['id']+f" / requested {query['requestedDelayMs']}ms delay",font=title,fill='white')
  for side,time in enumerate((query['actualTapVideoMs'],query['actualLatestVideoMs'])):
   decoded=subprocess.run([str(ff),'-hide_banner','-loglevel','error','-i',str(source),'-vf',f'select=gte(t\\,{max(0,time/1000-.00001)})','-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True)
   picture=Image.open(io.BytesIO(decoded.stdout)).convert('RGB');x=side*panel+15;y=95;canvas.paste(picture,(x,y))
   draw.text((x,48),f"{'Tap frame' if side==0 else 'Later buffered frame'}: {time/1000:.3f}s",font=title,fill='white')
   def polygon(points,color,width):
    pixels=[(x+p['x']*case['width'],y+p['y']*case['height']) for p in points];draw.line(pixels+[pixels[0]],fill=color,width=width)
   if query['tapFrameBaselineCandidate']:polygon(query['tapFrameBaselineCandidate']['corners'],'#ef8b8b',2)
   if side==0:
    px=x+query['tap']['x']*case['width'];py=y+query['tap']['y']*case['height'];draw.ellipse((px-5,py-5,px+5,py+5),fill='white')
   else:
    if query['selectedCandidate'] and query['returnedLatestFrame']:polygon(query['selectedCandidate']['corners'],'#4ee4b4',4)
    if query.get('outputReferenceExactTimestampMatched',True) and query['outputReference']['visibility']=='visible':polygon(query['outputReference']['corners'],'#f5d36c',2)
  error=query['selectedErrorOnExactVisibleOutputReference'];message=f"Latest boundary IoU {error['polygonIoU']:.3f}" if error else 'No geometric score: no selection, hidden corner or reference-time mismatch'
  draw.text((15,case['height']+112),message,font=font,fill='#4ee4b4')
  draw.text((15,case['height']+140),'Red: original tap-frame heuristic boundary / green: actual transported boundary',font=font,fill='white')
  draw.text((15,case['height']+168),'Gold: separately inspected later-frame reference, omitted where hidden',font=font,fill='#f5d36c')
  draw.text((15,case['height']+196),f"Returned frame {query['returnedFrameId']} / latest {query['latestFrameId']} / selected boundary: {bool(query['selectedCandidate'])}",font=font,fill='#bdcbbf')
  draw.text((15,case['height']+221),'macOS real-video replay; no iPhone capture or general accuracy claim.',font=font,fill='#bdcbbf');canvas.save(target);print(target)

if __name__=='__main__':main()
