# Follow one object through a clip (docs/how-to/track-an-object.md). Run by tools/motion/track.mjs with the venv Python
# (opencv-contrib-python-headless, see tools/motion/lib/track-env.mjs).
#   track.py <media> <from> <to> <x> <y> <w> <h> <out.json> <sheet.png> [--id name] [--smooth k] [--work-width 1920]
#            [--max-jump 1.5] [--min-score 0.25] [--sheet-tiles 8]
# Boxes are in the media's own pixels (x, y = top left). Times in the file are seconds from the range start.
# CSRT follows the box (opencv's discriminative correlation filter tracker with channel and spatial reliability: the most
# accurate of the classic OpenCV trackers on small objects that turn and change size; ~25 fps at 1080p). Two checks decide the
# track is lost: the tracker says so, the box jumps further in one frame than --max-jump times its longer side, or the picture
# under the box no longer looks like the object (--min-score, normalised correlation with the seed patch, which follows slow change).
# On a loss the file is still written, with the good frames and "lost": {t, frame, reason}, and the exit status is 3.
import json, os, subprocess, sys
import cv2, numpy as np

FONT = cv2.FONT_HERSHEY_SIMPLEX


def probe(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:format=duration', '-of', 'json', path], capture_output=True, text=True)
    if r.returncode != 0 or not r.stdout.strip():
        raise SystemExit(f'cannot read {path}: {(r.stderr or "not a video").strip().splitlines()[-1] if r.stderr.strip() else "not a video"}')
    j = json.loads(r.stdout)
    if not j.get('streams'): raise SystemExit(f'{path} has no video stream')
    s = j['streams'][0]; n, d = s['r_frame_rate'].split('/')
    return int(s['width']), int(s['height']), float(n) / float(d), float(j['format'].get('duration') or 0)


def read_frames(path, start, dur, w, h):
    """yield BGR frames (h, w, 3) from start for dur seconds, scaled to w x h"""
    cmd = ['ffmpeg', '-nostdin', '-v', 'error', '-threads', '8', '-ss', f'{start:.3f}', '-i', path, '-t', f'{dur:.3f}',
           '-vf', f'scale={w}:{h}:flags=area', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-']
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL)
    try:
        while True:
            b = p.stdout.read(w * h * 3)
            if len(b) < w * h * 3: break
            yield np.frombuffer(b, np.uint8).reshape(h, w, 3)
    finally:
        p.stdout.close(); p.kill(); p.wait()


def patch(frame, box):
    x, y, w, h = (int(round(v)) for v in box)
    H, W = frame.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(W, x + w), min(H, y + h)
    if x1 - x0 < 4 or y1 - y0 < 4: return None
    return frame[y0:y1, x0:x1]


def score(tmpl, frame, box):
    p = patch(frame, box)
    if p is None: return 0.0
    p = cv2.resize(p, (tmpl.shape[1], tmpl.shape[0]), interpolation=cv2.INTER_AREA)
    return float(cv2.matchTemplate(p, tmpl, cv2.TM_CCOEFF_NORMED)[0][0])


def smooth(a, k):
    a = np.asarray(a, float)
    if k <= 0 or len(a) < 3: return a
    out = a.copy(); w = np.ones(2 * k + 1) / (2 * k + 1)
    for j in range(a.shape[1]):
        out[:, j] = np.convolve(np.pad(a[:, j], k, mode='reflect', reflect_type='odd'), w, mode='valid')
    return out


def tile(frame, box, label, scale, ok=True):
    x, y, w, h = [v * scale for v in box]
    cx, cy = x + w / 2, y + h / 2
    cw = max(w * 5, 320); cw = min(cw, frame.shape[1]); ch = min(cw * 9 / 16, frame.shape[0]); cw = ch * 16 / 9
    x0 = int(min(max(cx - cw / 2, 0), frame.shape[1] - cw)); y0 = int(min(max(cy - ch / 2, 0), frame.shape[0] - ch))
    img = frame.copy()
    cv2.rectangle(img, (int(x), int(y)), (int(x + w), int(y + h)), (0, 255, 255) if ok else (0, 0, 255), max(2, int(cw / 160)))
    c = cv2.resize(img[y0:y0 + int(ch), x0:x0 + int(cw)], (320, 180), interpolation=cv2.INTER_AREA)
    for col, th in (((0, 0, 0), 3), ((255, 255, 255), 1)): cv2.putText(c, label, (4, 172), FONT, 0.45, col, th)
    return c


def main(argv):
    pos, opt, i = [], {}, 0
    while i < len(argv):
        if argv[i].startswith('--'): opt[argv[i][2:]] = argv[i + 1]; i += 2
        else: pos.append(argv[i]); i += 1
    media, t0, t1 = pos[0], float(pos[1]), float(pos[2])
    seed = [float(v) for v in pos[3:7]]; out_json, out_png = pos[7], pos[8]
    tid = opt.get('id', os.path.splitext(os.path.basename(media))[0])
    k = int(opt.get('smooth', 2)); work = int(opt.get('work-width', 1920)); max_jump = float(opt.get('max-jump', 1.5))
    min_score = float(opt.get('min-score', 0.25)); n_tiles = int(opt.get('sheet-tiles', 8))
    W, H, fps, dur = probe(media)
    if t1 <= t0: raise SystemExit('--to must be after --from')
    if dur and t0 >= dur: raise SystemExit(f'--from {t0} is past the end of the clip ({dur:.2f} s)')
    t1 = min(t1, dur) if dur else t1
    x, y, w, h = seed
    if w < 8 or h < 8: raise SystemExit('the seed box is smaller than 8 px; give the object\'s box in the media\'s pixels')
    if x < 0 or y < 0 or x + w > W or y + h > H: raise SystemExit(f'the seed box {seed} is outside the {W}x{H} picture')
    sc = min(1.0, work / W); ww, wh = int(round(W * sc)) // 2 * 2, int(round(H * sc)) // 2 * 2; sc = ww / W
    total = max(1, int(round((t1 - t0) * fps)))
    picks = sorted(set(int(round(j * (total - 1) / max(1, n_tiles - 1))) for j in range(n_tiles)))
    rows, keep, lost, tracker, tmpl, prev, last_ok = [], {}, None, None, None, None, None
    for n, f in enumerate(read_frames(media, t0, t1 - t0, ww, wh)):
        if n == 0:
            b = tuple(int(round(v * sc)) for v in seed)
            tracker = cv2.TrackerCSRT_create(); tracker.init(f, b)
            tmpl = patch(f, b).copy(); box = [v * sc for v in seed]; s = 1.0
        else:
            ok, bb = tracker.update(f); box = list(bb); reason = None
            if not ok: reason = 'the tracker lost the object'
            elif np.hypot(box[0] - prev[0], box[1] - prev[1]) > max_jump * max(prev[2], prev[3]): reason = f'the box jumped {np.hypot(box[0] - prev[0], box[1] - prev[1]) / sc:.0f} px in one frame'
            else:
                s = score(tmpl, f, box)
                if s < min_score: reason = f'the picture under the box stopped looking like the object (score {s:.2f}, floor {min_score})'
                else:
                    p = patch(f, box); tmpl = cv2.addWeighted(tmpl, 0.9, cv2.resize(p, (tmpl.shape[1], tmpl.shape[0]), interpolation=cv2.INTER_AREA), 0.1, 0)
            if reason:
                lost = {'t': round(n / fps, 3), 'frame': n, 'reason': reason}
                keep['lost'] = (f, prev); break
        prev = box; rows.append([v / sc for v in box] + [s]); keep_n = n
        if n in picks: keep[n] = f.copy()
    if not rows: raise SystemExit('no frames could be read in that range')
    sm = smooth([r[:4] for r in rows], k)
    # tiles: the picked frames with the smoothed box; on a loss the last good frame and the frame it failed on
    tiles = []
    for n in picks:
        if n in keep and n < len(sm): tiles.append(tile(keep[n], sm[n], f'{tid} {n / fps:.2f}s', sc))
    if lost:
        f, pb = keep['lost']
        tiles.append(tile(f, [v / sc for v in pb], f'LOST {lost["t"]:.2f}s', sc, ok=False))
    while len(tiles) % 4: tiles.append(np.zeros((180, 320, 3), np.uint8))
    sheet = np.vstack([np.hstack(tiles[r:r + 4]) for r in range(0, len(tiles), 4)])
    cv2.imwrite(out_png, sheet)
    doc = {'version': 1, 'id': tid, 'src': os.path.abspath(media), 'width': W, 'height': H, 'fps': round(fps, 4), 'from': t0, 'to': t1,
           'tracker': 'CSRT', 'smooth': k, 'seed': {'t': 0, 'box': seed},
           'ok': lost is None, 'lost': lost,
           'frames': [[round(j / fps, 4)] + [round(float(v), 1) for v in sm[j]] + [round(rows[j][4], 2)] for j in range(len(sm))]}
    # the same boxes in the shape yt cut qa reads (tracks[].frames[].box, with fps, width and height above)
    doc['tracks'] = [{'id': tid, 'label': tid, 'frames': [{'t': f[0], 'box': f[1:5]} for f in doc['frames']]}]
    json.dump(doc, open(out_json, 'w'), separators=(',', ':'))
    print(json.dumps({'file': out_json, 'sheet': out_png, 'frames': len(sm), 'ok': lost is None, 'lost': lost}))
    return 0 if lost is None else 3


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
