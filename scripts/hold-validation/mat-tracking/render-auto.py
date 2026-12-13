"""Render selected real Auto candidates beside the old heuristic, never fill misses."""
import argparse
import io
import json
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'.expo/pose-visual-tools'))
from PIL import Image,ImageDraw,ImageFont

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('metrics',type=Path)
    parser.add_argument('output_directory',type=Path)
    parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest-expanded-v3.json')
    args=parser.parse_args()
    report=json.loads(args.metrics.read_text(encoding='utf8'))
    manifest=json.loads(args.manifest.read_text(encoding='utf8'))
    ffmpeg=ROOT/'.expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe'
    font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',18)
    title=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',21)
    args.output_directory.mkdir(parents=True,exist_ok=True)
    for case_result in report['cases']:
        case=next(c for c in manifest['cases'] if c['id']==case_result['id'])
        source=(args.manifest.parent/case['videoPath']).resolve()
        panel_width=max(420,case['width']+30)
        for query in case_result['queries']:
            output=args.output_directory/(query['id']+'.png')
            if output.exists():raise RuntimeError('Choose a fresh render directory.')
            decoded=subprocess.run([str(ffmpeg),'-hide_banner','-loglevel','error','-ss',str(query['timestampMs']/1000),'-i',str(source),'-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True)
            original=Image.open(io.BytesIO(decoded.stdout)).convert('RGB')
            canvas=Image.new('RGB',(panel_width*2,case['height']+220),'#12221a');draw=ImageDraw.Draw(canvas)
            draw.text((15,14),f"{query['id']} / actual native Auto comparison",font=title,fill='white')
            reference=next(f for f in case['groundTruth']['frames'] if f['timestampMs']==query['timestampMs'])
            for index,method in enumerate(('live','baseline')):
                x=index*panel_width+15;y=95
                canvas.paste(original,(x,y))
                data=query[method];color='#4ee4b4' if method=='live' else '#efa075'
                label='New live Auto' if method=='live' else 'Old single-frame heuristic'
                draw.text((x,48),label,font=title,fill=color)
                draw.text((x,74),f"Candidates: {data['candidateCount']} / selected: {data['selectedIndex']}",font=font,fill='white')
                def polygon(points,shade,width):
                    points=[(x+p['x']*case['width'],y+p['y']*case['height']) for p in points]
                    draw.line(points+[points[0]],fill=shade,width=width)
                if data['selectedCandidate'] and data['referenceFrameMatched']:
                    polygon(data['selectedCandidate']['corners'],color,4)
                polygon(reference['corners'],'#f5d36c',2)
                tap=(x+query['tap']['x']*case['width'],y+query['tap']['y']*case['height'])
                draw.ellipse((tap[0]-4,tap[1]-4,tap[0]+4,tap[1]+4),fill='white')
                measured=data['selectedError']
                text=f"Selected IoU: {measured['polygonIoU']:.3f}" if measured else 'No scored selected boundary'
                draw.text((x,y+case['height']+10),text,font=font,fill=color)
            draw.text((15,case['height']+160),'Gold: independent visible corners / white point: annotation-centroid tap',font=font,fill='#f5d36c')
            draw.text((15,case['height']+188),'Stored real video, macOS Vision execution; no iPhone or user tap validation.',font=font,fill='#bdcbbf')
            canvas.save(output)
            print(output)

if __name__=='__main__':main()
