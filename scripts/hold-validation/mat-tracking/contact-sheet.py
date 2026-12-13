"""Decode unmodified source frames for manual screening; no model is invoked."""
import argparse
import io
import math
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / '.expo/pose-visual-tools'))
from PIL import Image, ImageDraw, ImageFont

parser = argparse.ArgumentParser()
parser.add_argument('video', type=Path)
parser.add_argument('output', type=Path)
parser.add_argument('--start', type=float, default=0)
parser.add_argument('--end', type=float, required=True)
parser.add_argument('--step', type=float, default=3)
args = parser.parse_args()
if args.step <= 0 or args.end <= args.start or args.start < 0:
    parser.error('Use a positive step and a valid source time range.')
ffmpeg = ROOT / '.expo/media-tools/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe'
times = [args.start + i * args.step for i in range(math.ceil((args.end - args.start) / args.step))]
if len(times) > 100:
    parser.error('Limit each contact sheet to 100 frames.')
frames = []
for seconds in times:
    result = subprocess.run([str(ffmpeg), '-hide_banner', '-loglevel', 'error', '-nostdin', '-ss', str(seconds),
        '-i', str(args.video), '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True, check=True)
    frame = Image.open(io.BytesIO(result.stdout)).convert('RGB')
    frame.thumbnail((320, 280))
    frames.append((seconds, frame))
cell_w, cell_h, columns = 340, 310, 4
sheet = Image.new('RGB', (cell_w * columns, cell_h * math.ceil(len(frames) / columns)), '#15221c')
draw = ImageDraw.Draw(sheet)
font = ImageFont.truetype('C:/Windows/Fonts/arial.ttf', 17)
for index, (seconds, frame) in enumerate(frames):
    x, y = (index % columns) * cell_w, (index // columns) * cell_h
    draw.text((x + 8, y + 5), f'{args.video.stem}  {seconds:.3f}s', font=font, fill='white')
    sheet.paste(frame, (x + (cell_w-frame.width)//2, y + 28))
args.output.parent.mkdir(parents=True, exist_ok=True)
sheet.save(args.output, quality=92)
print(args.output)
