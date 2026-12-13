"""Overlay native outputs on decoded source pixels, with no invented trajectories."""
import argparse
import bisect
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
    parser.add_argument('native_directory',type=Path)
    parser.add_argument('output_directory',type=Path)
    parser.add_argument('--manifest',type=Path,default=ROOT/'scripts/hold-validation/mat-tracking/manifest.json')
    args=parser.parse_args()
    manifest=json.loads(args.manifest.read_text(encoding='utf-8'))
    ffmpeg=ROOT/'.expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe'
    regular=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',19)
    small=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',15)
    title=ImageFont.truetype('C:/Windows/Fonts/arialbd.ttf',22)
    args.output_directory.mkdir(parents=True,exist_ok=True)
    for case in manifest['cases']:
        source=(args.manifest.parent/case['videoPath']).resolve()
        evidence=json.loads((args.native_directory/(case['id']+'.analysis.json')).read_text(encoding='utf-8'))
        frames=evidence['frames']; times=[frame['actualVideoMs'] for frame in frames]
        output=args.output_directory/(case['id']+'-annotated.mp4')
        if output.exists(): raise RuntimeError('Preserve previous render; choose a fresh output directory.')
        panel_x=max(410,case['width']+50)
        canvas_width=panel_x+490
        canvas_height=max(730,case['height']+90)
        canvas_width+=canvas_width%2
        canvas_height+=canvas_height%2
        encoder=subprocess.Popen([str(ffmpeg),'-hide_banner','-loglevel','error','-nostdin','-n','-f','rawvideo','-pix_fmt','rgb24','-s',f'{canvas_width}x{canvas_height}','-r','10','-i','-','-an','-c:v','libx264','-crf','20','-pix_fmt','yuv420p','-movflags','+faststart',str(output)],stdin=subprocess.PIPE)
        saved_tracking_frame=False
        try:
            for index in range(round(evidence['durationMs']/100)):
                ms=index*100
                decoded=subprocess.run([str(ffmpeg),'-hide_banner','-loglevel','error','-nostdin','-ss',str(ms/1000),'-i',str(source),'-frames:v','1','-f','image2pipe','-vcodec','png','-'],capture_output=True,check=True)
                video=Image.open(io.BytesIO(decoded.stdout)).convert('RGB')
                canvas=Image.new('RGB',(canvas_width,canvas_height),'#11221a'); canvas.paste(video,(20,65)); draw=ImageDraw.Draw(canvas)
                draw.text((20,18),'PAWS / actual Apple Vision mat tracking replay',font=title,fill='white')
                at=bisect.bisect_right(times,ms)-1
                native=frames[at] if at>=0 and ms-times[at]<=150 else None
                if ms<=case['seed']['timestampMs']: native=None
                def polygon(points,color,width):
                    pixels=[(20+point['x']*case['width'],65+point['y']*case['height']) for point in points]
                    draw.line(pixels+[pixels[0]],fill=color,width=width)
                if ms>=case['seed']['timestampMs']: polygon(case['seed']['corners'],'#ef8b8b',2)
                if native and native['phase']=='tracking' and native.get('corners'): polygon(native['corners'],'#4ee4b4',4)
                reference=next((frame for frame in case['groundTruth']['frames'] if abs(frame['timestampMs']-ms)<40),None)
                if reference and reference['visibility']=='visible': polygon(reference['corners'],'#f5d36c',2)
                x=panel_x
                lines=[(case['id'],title,'white'),(f'Video time {ms/1000:.1f}s',regular,'white'),
                    ('Native: '+(native['phase'] if native else 'seed / waiting'),title,'#4ee4b4'),
                    (f"Confidence: {native['confidence']:.3f}" if native else 'No prediction on the seed frame',regular,'white'),
                    ('Green = actual native corners',regular,'#4ee4b4'),('Red = old screen-fixed seed',regular,'#ef8b8b'),
                    ('Gold = sparse manual reference',regular,'#f5d36c'),('',small,'white'),
                    ('No rectangle is drawn when tracking is lost.',small,'white'),
                    ('References are not interpolated.',small,'white'),('',small,'white'),
                    ('Real public creator video; private evaluation.',small,'#bdcbbf'),
                    ('One clip / visually estimated camera angle.',small,'#bdcbbf'),
                    ('Flat towel; rounded/folded corner uncertainty.' if case['targetKind']=='flat-fabric-towel' else 'Training platform; not a flat fabric mat.',small,'#bdcbbf'),
                    ('macOS replay; no iPhone capture validation.',small,'#bdcbbf')]
                y=75
                for message,font,color in lines: draw.text((x,y),message,font=font,fill=color); y+=35
                if reference:
                    draw.text((panel_x,650),'Reference: '+reference['visibility'],font=regular,fill='#f5d36c')
                if index==0: canvas.save(args.output_directory/(case['id']+'-poster.jpg'),quality=90)
                if not saved_tracking_frame and native and native['phase']=='tracking' and ms>case['seed']['timestampMs']+500:
                    canvas.save(args.output_directory/(case['id']+'-tracking-frame.png'))
                    saved_tracking_frame=True
                encoder.stdin.write(canvas.tobytes())
            encoder.stdin.close()
            if encoder.wait()!=0: raise RuntimeError('Video encoder failed')
        except BaseException:
            encoder.kill();encoder.wait();raise
        print(output)

if __name__=='__main__':main()
