# Review sheets for a traced shot.
#   contact: python3 sheets.py contact <shot.mp4> <out.png> <x0,y0,x1,y1 design px> <t0:t1> [step 12] [cols 6] [camera "s,cx,cy"]
#     every drawing (1/12 s) between t0 and t1, cropped to the box at the render's own size, time on each tile
#   sil:     python3 sheets.py sil <out.png> <label=still.png> ...   the silhouette stills side by side, labelled
import subprocess, sys, os
from PIL import Image, ImageDraw, ImageFont
try: FONT = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 18)
except Exception: FONT = ImageFont.load_default()

def frame(mp4, t, W):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{t:.4f}', '-i', mp4, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True, check=True).stdout
    import io; return Image.open(io.BytesIO(p)).convert('RGB')

if sys.argv[1] == 'contact':
    mp4, out, box, rng = sys.argv[2:6]; step = int(sys.argv[6]) if len(sys.argv) > 6 else 12; cols = int(sys.argv[7]) if len(sys.argv) > 7 else 6
    cam = [float(v) for v in sys.argv[8].split(',')] if len(sys.argv) > 8 else [1, 0, 0]
    x0, y0, x1, y1 = [float(v) for v in box.split(',')]; t0, t1 = [float(v) for v in rng.split(':')]
    ts = [n / step for n in range(int(round(t0 * step)), int(round(t1 * step)) + 1)]
    tiles = []
    for t in ts:
        im = frame(mp4, min(t + 0.5 / 30, float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp4], capture_output=True, text=True).stdout) - 0.04), None); k = im.width / 1920; s, cx, cy = cam
        sx = lambda x: ((x - cx) * s + cx) * k; sy = lambda y: ((y - cy) * s + cy) * k
        c = im.crop((int(sx(x0)), int(sy(y0)), int(sx(x1)), int(sy(y1)))); ImageDraw.Draw(c).text((6, 4), f'{t:.3f}s', fill=(255, 220, 0), font=FONT); tiles.append(c)
    W, H = tiles[0].size; rows = (len(tiles) + cols - 1) // cols; o = Image.new('RGB', (W * cols, H * rows), 'black')
    for i, c in enumerate(tiles): o.paste(c, ((i % cols) * W, (i // cols) * H))
    o.save(out); print(out, len(tiles), 'drawings', o.size)
elif sys.argv[1] == 'sil':
    out = sys.argv[2]; items = [a.split('=', 1) for a in sys.argv[3:]]; ims = [(l, Image.open(p).convert('L')) for l, p in items]
    # crop all to the union box of the black
    import numpy as np
    box = None
    for _, im in ims:
        a = np.asarray(im) < 128; ys, xs = np.nonzero(a); b = (xs.min(), ys.min(), xs.max(), ys.max())
        box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
    box = (box[0] - 20, box[1] - 20, box[2] + 20, box[3] + 20)
    tiles = [im.crop(box).convert('RGB') for _, im in ims]; W, H = tiles[0].size; cols = min(3, len(tiles)); rows = (len(tiles) + cols - 1) // cols
    o = Image.new('RGB', (W * cols, (H + 30) * rows), 'white'); d = ImageDraw.Draw(o)
    for i, (t, (l, _)) in enumerate(zip(tiles, ims)): x, y = (i % cols) * W, (i // cols) * (H + 30); o.paste(t, (x, y)); d.text((x + 8, y + H + 4), l, fill=(200, 0, 0), font=FONT)
    o.save(out); print(out, o.size)
