# The shot checks behind yt motion cause, proportion and continuity (docs/how-to/check-a-shots-motion.md).
#   cause <mp4> <out.png> <from> <to> <step> [x:y:w:h]   a tiled strip of the moment, each tile timed, cropped to the action
#   proportion <mp4|png> [t ...]                         leg length against body height per sampled frame (JSON on stdout)
#   continuity <a> <b> <out.png>                         a's last frame against b's first (JSON on stdout)
# The body colour and the thresholds come from YT_TRACE_SETTINGS (tools/trace/py/colour.py), filled by the node side.
import io, json, math, os, re, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', '..', 'trace', 'py'))
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage as nd
import colour

SET = colour.settings()
try: FONT = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 18)
except Exception: FONT = ImageFont.load_default()


def disk(r):
    r = max(1, int(round(r))); y, x = np.mgrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r


def probe(mp4):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', mp4], capture_output=True, text=True, check=True)
    j = json.loads(r.stdout); s = j['streams'][0]; n, d = s['r_frame_rate'].split('/')
    return int(s['width']), int(s['height']), float(n) / float(d), float(j['format']['duration'])


def frames(mp4, start, dur):
    """[(time, rgb uint8 array)] of every frame from start for dur seconds, times from the decoder (showinfo)"""
    W, H, fps, _ = probe(mp4)
    r = subprocess.run(['ffmpeg', '-v', 'info', '-nostats', '-threads', '8', '-ss', f'{max(0, start):.4f}', '-t', f'{dur:.4f}', '-copyts', '-i', mp4, '-vf', 'showinfo', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True)
    ts = [float(m) for m in re.findall(r'pts_time:\s*([-\d.]+)', r.stderr.decode(errors='replace'))]
    n = len(r.stdout) // (W * H * 3); a = np.frombuffer(r.stdout[:n * W * H * 3], np.uint8).reshape(n, H, W, 3)
    ts = (ts + [ts[-1] + (i + 1) / fps for i in range(n - len(ts))] if ts else [start + i / fps for i in range(n)])[:n]
    return list(zip(ts, a))


def frame_at(src, t=None, last=False):
    """one frame as an RGB uint8 array: a png as it is, else the mp4's frame at t (its last with last=True)"""
    if src.lower().endswith('.png'): return np.asarray(Image.open(src).convert('RGB'))
    W, H, fps, dur = probe(src)
    if last:
        got = frames(src, max(0, dur - 0.5), 1.0)
        if not got: raise SystemExit(f'no frames in {src}')
        return got[-1][1]
    p = subprocess.run(['ffmpeg', '-v', 'error', '-ss', f'{t:.4f}', '-i', src, '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', '-'], capture_output=True, check=True).stdout
    if not p: raise SystemExit(f'no frame at {t} s in {src}')
    return np.asarray(Image.open(io.BytesIO(p)).convert('RGB'))


def label(im, text):
    d = ImageDraw.Draw(im); b = d.textbbox((6, 4), text, font=FONT); d.rectangle((b[0] - 3, b[1] - 2, b[2] + 3, b[3] + 2), fill=(0, 0, 0)); d.text((6, 4), text, fill=(255, 220, 0), font=FONT)


# ---- cause
def action_box(arrs, W, H, delta=24):
    """the box of every pixel that changes over the frames (padded), or the whole frame when nothing moves"""
    # line boil moves every line a few px each drawing: an opening wider than that keeps only real motion (a limb, a prop)
    ref = arrs[0].astype(np.int16); moved = np.zeros((H, W), bool); r = max(2, W / 400)
    for a in arrs[1:]: moved |= nd.binary_opening(np.abs(a.astype(np.int16) - ref).max(-1) > delta, structure=disk(r))
    if not moved.any(): return 0, 0, W, H
    ys, xs = np.nonzero(moved); pad = max(40, int(0.15 * max(xs.max() - xs.min(), ys.max() - ys.min())))
    x0, y0 = max(0, xs.min() - pad), max(0, ys.min() - pad); x1, y1 = min(W, xs.max() + pad + 1), min(H, ys.max() + pad + 1)
    return int(x0), int(y0), int(x1 - x0), int(y1 - y0)


def cause(mp4, out, t0, t1, step, crop=None, cols=6):
    W, H, fps, dur = probe(mp4)
    if t1 <= t0: raise SystemExit('--to must be after --from')
    got = frames(mp4, t0 - 1 / fps, t1 - t0 + 2 / fps)
    if not got: raise SystemExit(f'no frames between {t0} and {t1} s in {mp4}')
    want = [t0 + i * step for i in range(int(math.floor((t1 - t0) / step + 1e-6)) + 1)]
    pick = [min(got, key=lambda g: abs(g[0] - t)) for t in want]
    x, y, w, h = crop or action_box([p[1] for p in pick], W, H)
    tiles = []
    for (ft, a), t in zip(pick, want):
        im = Image.fromarray(a).crop((x, y, x + w, y + h)); label(im, f'{ft:.3f}s'); tiles.append(im)
    cols = max(1, min(cols, len(tiles))); rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGB', (w * cols + 4 * (cols - 1), h * rows + 4 * (rows - 1)), (40, 40, 40))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % cols) * (w + 4), (i // cols) * (h + 4)))
    sheet.save(out)
    print(json.dumps({'out': out, 'tiles': len(tiles), 'crop': [x, y, w, h], 'times': [round(p[0], 3) for p in pick]}))


# ---- the body and its legs
def body_of(a):
    """the filled body blob (largest body-colour piece, holes filled), or None"""
    m = colour.body_mask(a.astype(np.float32), SET['body'])
    lab, n = nd.label(m)
    if not n: return None
    sizes = nd.sum(m, lab, range(1, n + 1)); big = lab == 1 + int(np.argmax(sizes))
    if big.sum() < 200: return None
    return nd.binary_fill_holes(nd.binary_closing(big, structure=disk(5)))


def legs(a, body):
    """the legs under the body: thin dark limbs reaching below it. Returns a dict with the measurements and a status."""
    H, W = body.shape; ys, xs = np.nonzero(body); y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max(); h = y1 - y0 + 1; w = x1 - x0 + 1
    out = {'body': {'top': int(y0), 'bottom': int(y1), 'left': int(x0), 'right': int(x1), 'height': int(h)}}
    if y1 >= H - 3:
        return {**out, 'status': 'cropped', 'why': 'the body runs out of the bottom of the frame'}
    # everything below works in the window under the body (a fixed size, whatever the frame)
    sx0, sx1, wy0 = max(0, int(x0 - 0.25 * w)), min(W, int(x1 + 0.25 * w) + 1), max(0, int(y1 - 0.12 * h))
    sub = a[wy0:, sx0:sx1].astype(np.float32); bsub = body[wy0:, sx0:sx1]; by1 = int(y1) - wy0
    ink, _, _ = colour.classes(sub, SET)
    ink &= ~nd.binary_dilation(bsub, structure=disk(0.07 * h + 2))
    # long flat lines (a floor, a sill edge) are not legs
    flat = nd.binary_opening(ink, structure=np.ones((1, max(15, int(0.6 * w))), bool))
    ink &= ~nd.binary_dilation(flat, structure=disk(2))
    dark = ink[by1:]
    if dark.size and dark.mean() > 0.5:
        room = (H - 1 - y1) / h; canon = (SET.get('proportion') or {}).get('canonLegRatio', 1.0)
        if room < canon: return {**out, 'status': 'cropped', 'room': round(room, 3), 'why': f'the frame ends {room:.2f} body heights under the body: legs of canon length run out of frame'}
        return {**out, 'status': 'unclear', 'why': 'the ground under the body is mostly dark: legs cannot be told from it'}
    ink[:max(0, by1 - int(0.05 * h))] = False
    thin = ink & ~nd.binary_opening(ink, structure=disk(0.035 * h))
    lab, n = nd.label(ink)
    if not n: return {**out, 'status': 'no legs', 'why': 'no thin dark limb reaches down from the body'}
    idx = range(1, n + 1); band0, band1 = max(0, by1 - int(0.05 * h)), by1 + int(0.12 * h) + 1
    in_band = nd.maximum(np.isin(np.arange(ink.shape[0])[:, None], range(band0, band1)) & ink, lab, idx)
    thin_n = nd.sum(thin, lab, idx); found = []
    for i in idx:
        if not in_band[i - 1] or thin_n[i - 1] < 0.1 * h: continue
        my, mx = np.nonzero(lab == i); low = int(my.max()) + wy0
        # a leg hangs down: it reaches a tenth of the body height below the body, it is taller than wide above its foot,
        # and most of it is thin line (a glove, a prop or a shadow is not)
        tall, wide = my.max() - my.min() + 1, mx.max() - mx.min() + 1
        if low - y1 < 0.1 * h or thin_n[i - 1] < 0.3 * len(my) or wide > max(tall, 0.5 * w): continue
        found.append({'x': int(round(mx.mean())) + sx0, 'low': low, 'length': int(low - y1), 'cropped': bool(low >= H - 2)})
    found.sort(key=lambda l: l['x'])
    if not found: return {**out, 'status': 'no legs', 'why': 'no thin dark limb reaches down from the body'}
    out['legs'] = found
    if any(l['cropped'] for l in found):
        return {**out, 'status': 'cropped', 'why': 'a leg runs out of the bottom of the frame: its length is not known'}
    longest = max(l['length'] for l in found); out['ratio'] = round(longest / h, 3); out['status'] = 'ok'
    return out


def proportion(src, times):
    P = {'canonLegRatio': 1.0, 'tolerance': 0.08, 'stretch': 0.15, **(SET.get('proportion') or {})}
    if src.lower().endswith('.png'): samples = [(None, frame_at(src))]
    else:
        _, _, _, dur = probe(src); ts = times or [round(dur * (i + 0.5) / 5, 3) for i in range(5)]
        samples = [(t, frame_at(src, t)) for t in ts]
    res = []
    for t, a in samples:
        b = body_of(a)
        r = {'status': 'no body', 'why': 'no piece of the body colour in the frame'} if b is None else legs(a, b)
        res.append({'t': t, **r})
    limit = P['canonLegRatio'] * (1 + P['tolerance'])
    ratios = [r['ratio'] for r in res if r.get('ratio') is not None]; med = float(np.median(ratios)) if ratios else None
    for r in res:
        if r.get('ratio') is None: continue
        if r['ratio'] > limit: r['status'] = 'FLAG'; r['why'] = f"legs {r['ratio']} of the body height, over the canon {P['canonLegRatio']} (+{int(P['tolerance'] * 100)} %): stilts. Fix the framing or the placement, not the limb"
        elif len(ratios) >= 3 and r['ratio'] > med * (1 + P['stretch']) and r['ratio'] - med > 0.05: r['status'] = 'FLAG'; r['why'] = f"legs {r['ratio']} against the shot's median {med:.2f}: stretched to reach"
    print(json.dumps({'source': src, 'canon': P['canonLegRatio'], 'limit': round(limit, 3), 'median': None if med is None else round(med, 3), 'frames': res}))


# ---- continuity
def blob_stats(a):
    b = body_of(a); H = a.shape[0]
    if b is None: return None
    ys, xs = np.nonzero(b)
    return {'cx': round(float(xs.mean()), 1), 'cy': round(float(ys.mean()), 1), 'area': int(b.sum()), 'box': [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())], 'scale1080': 1080 / H}


def shares(a):
    ink, body, paper = colour.classes(a.astype(np.float32), SET); n = ink.size
    return {'body': round(body.sum() / n, 4), 'ink': round(ink.sum() / n, 4), 'rest': round(paper.sum() / n, 4)}


def continuity(sa, sb, out):
    C = {'maxChanged': 0.06, 'maxShiftPx': 12, 'maxSizeChange': 0.1, 'pixelDelta': 24, **(SET.get('continuity') or {})}
    A = frame_at(sa, last=True); B = frame_at(sb, 0.0)
    if B.shape != A.shape: B = np.asarray(Image.fromarray(B).resize((A.shape[1], A.shape[0]), Image.BICUBIC))
    diff = np.abs(A.astype(np.int16) - B.astype(np.int16)).max(-1) > C['pixelDelta']; changed = float(diff.mean())
    ba, bb = blob_stats(A), blob_stats(B); flags = []
    res = {'a': sa, 'b': sb, 'out': out, 'changed': round(changed, 4), 'shares': {'a': shares(A), 'b': shares(B)}, 'body': {'a': ba, 'b': bb}}
    if changed > C['maxChanged']: flags.append(f"{changed * 100:.1f} % of the pixels change across the cut (limit {C['maxChanged'] * 100:.0f} %)")
    if (ba is None) != (bb is None): flags.append('the body is in one frame only')
    if ba and bb:
        s = ba['scale1080']; shift = math.hypot(bb['cx'] - ba['cx'], bb['cy'] - ba['cy']) * s; size = bb['area'] / ba['area'] - 1
        res['shiftPx1080'] = round(shift, 1); res['sizeChange'] = round(size, 3)
        if shift > C['maxShiftPx']: flags.append(f"the body jumps {shift:.0f} px at 1080p (limit {C['maxShiftPx']})")
        if abs(size) > C['maxSizeChange']: flags.append(f"the body changes size by {size * 100:+.0f} % (limit {C['maxSizeChange'] * 100:.0f} %)")
    res['flags'] = flags
    H, W = A.shape[:2]; vis = (A.astype(np.float32) * 0.35 + 150).astype(np.uint8); vis[diff] = (230, 30, 30)
    sheet = Image.new('RGB', (W * 3 + 8, H), (40, 40, 40))
    for i, (im, t) in enumerate([(A, 'a: last frame'), (B, 'b: first frame'), (vis, f'changed {changed * 100:.1f} %')]):
        p = Image.fromarray(im); label(p, t); sheet.paste(p, (i * (W + 4), 0))
    if W > 1280: sheet = sheet.resize((sheet.width // 2, sheet.height // 2), Image.LANCZOS)
    sheet.save(out); print(json.dumps(res))


if __name__ == '__main__':
    cmd, args = sys.argv[1], sys.argv[2:]
    if cmd == 'cause':
        crop = [int(v) for v in args[5].split(':')] if len(args) > 5 and args[5] else None
        cause(args[0], args[1], float(args[2]), float(args[3]), float(args[4]), crop, int(args[6]) if len(args) > 6 else 6)
    elif cmd == 'proportion': proportion(args[0], [float(t) for t in args[1:]])
    elif cmd == 'continuity': continuity(args[0], args[1], args[2])
    else: raise SystemExit(f'unknown check {cmd}')
