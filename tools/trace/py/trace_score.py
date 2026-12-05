# trace-shot step `score`: every key's limbs against the drawing (IoU of the ink-and-glove masks, both cut by the same body /
# eye / collar exclusion; joints in px at 1080p), -> <out>/score.json and <out>/overlay.png: black = both, blue = drawing only,
# red = rig only, grey = the rest of the drawing; green rings = the drawing's joints, magenta crosses = the rig's.
import json, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

def run(sh, lw, fit_name='fit2.json', sheet_name='overlay.png'):
    from trace_shot import measure
    fit = json.load(open(os.path.join(sh.out, fit_name))); score = {}; tiles = []
    try: font = ImageFont.truetype('/System/Library/Fonts/Menlo.ttc', 15)
    except Exception: font = ImageFont.load_default()
    for k in sh.keys:
        if k not in fit['keys']: continue
        K = sh.body_masks(k); score[k] = {}; rows = []
        T_all = {n: sh.target(k, n) for n in fit['keys'][k]['limbs']}
        x0 = min(T.get('win').x0 for T in T_all.values()); y0 = min(T['win'].y0 for T in T_all.values())
        x1 = max(T['win'].x1 for T in T_all.values()); y1 = max(T['win'].y1 for T in T_all.values())
        img = np.full((y1 - y0, x1 - x0, 3), 255, np.uint8); img[K['ink'][y0:y1, x0:x1]] = (200, 200, 200)
        img[K['body'][y0:y1, x0:x1]] = (250, 225, 210)
        marks = []
        for n, F in fit['keys'][k]['limbs'].items():
            T = T_all[n]; m, am, gm = measure(sh, k, T, F['arm'], F['glove'], lw); score[k][n] = {**m, 'glove': F['glove']['key'] + ('~' if F['glove'].get('flip') else ''), 'armSolved': bool(F.get('ik'))}
            w = T['win']; ox, oy = w.x0 - x0, w.y0 - y0; R = am | gm; D = T['all'] | (T['glove'] if F.get('ik') else False)
            sub = img[oy:oy + w.shape[0], ox:ox + w.shape[1]]
            sub[D & ~R] = (40, 90, 255); sub[R & ~D] = (240, 40, 40); sub[R & D] = (0, 0, 0)
            for q, p in m['drawn'].items(): marks.append(('d', p[0] - x0, p[1] - y0))
            for q, p in m['rig'].items(): marks.append(('r', p[0] - x0, p[1] - y0))
            e = m['px1080']; rows.append(f"{n}: IoU {m['iou']:.3f} glove {m['gloveIoU']:.2f} {score[k][n]['glove']}{' (arm IK)' if F.get('ik') else ''}  " + ' '.join(f'{q} {v}' for q, v in e.items()))
        im = Image.fromarray(img); d = ImageDraw.Draw(im)
        for t, x, y in marks:
            if t == 'd': d.ellipse((x - 6, y - 6, x + 6, y + 6), outline=(0, 170, 60), width=2)
            else: d.line((x - 5, y - 5, x + 5, y + 5), fill=(220, 0, 220), width=2); d.line((x - 5, y + 5, x + 5, y - 5), fill=(220, 0, 220), width=2)
        cap = Image.new('RGB', (max(im.width, 560), im.height + 22 * (len(rows) + 1) + 6), 'white'); cap.paste(im, (0, 0)); d = ImageDraw.Draw(cap)
        d.text((6, im.height + 4), f'key {k}', fill=(0, 0, 0), font=font)
        for i, r in enumerate(rows): d.text((6, im.height + 26 + 22 * i), r, fill=(0, 0, 0), font=font)
        tiles.append(cap)
    cols = 3; W = max(t.width for t in tiles); H = max(t.height for t in tiles); rows_n = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGB', (W * cols, H * rows_n), 'white')
    for i, t in enumerate(tiles): sheet.paste(t, ((i % cols) * W, (i // cols) * H))
    sheet.save(os.path.join(sh.out, sheet_name)); json.dump(score, open(os.path.join(sh.out, 'score.json'), 'w'), indent=1)
    for k, v in score.items(): print(k, {n: (s['iou'], s['px1080']) for n, s in v.items()})
    # the targets (pose-tracer method step 2): limb IoU >= 0.8, every joint within 6 px at 1080p
    tg = sh.cfg.get('targets', {}); ti, tp = tg.get('iou', 0.8), tg.get('px', 6); short = []
    for k, v in score.items():
        for n, s in v.items():
            bad = [f'{q} {e} px' for q, e in s['px1080'].items() if isinstance(e, (int, float)) and e > tp]
            if s['iou'] < ti: bad.insert(0, f"IoU {s['iou']}")
            if bad: short.append(f'key {k} {n}: ' + ', '.join(bad))
    n = sum(len(v) for v in score.values())
    print(f'{n - len(short)} of {n} limbs meet IoU >= {ti} and joints <= {tp} px')
    for x in short: print('  under target:', x)
