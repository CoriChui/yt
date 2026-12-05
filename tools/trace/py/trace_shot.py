# trace-shot: trace the rig onto a pose sheet, by overlay score. Run through `yt trace run` (docs/how-to/trace-a-pose-sheet.md).
#   python3 trace_shot.py <shot.trace.json> [steps] [--keys=1,6]
#     steps: any of split,register,body,fit,polish,hands,score (default: all but split, in order)
# The character's colours, the glove library and the traced-hands file come from YT_TRACE_SETTINGS (colour.py), which
# yt trace fills from the video's and channel's config. The shot config names the sheet, its grid, the mirror, the registration (sheet px ->
# design px: a scale and one anchor point, every panel aligned on its body blob), the camera scale (for the 1080p joint
# score), and per key the limbs: hint points in SHEET px (S shoulder, optional E elbow, W wrist, G glove centre) and the
# library gloves to try. Out (cfg.out): reg-<key>.png (the registered drawing, design px), body.json (the traced body: outline,
# collar, eye, brow, pupils), fit.json (stage 1), fit2.json (stage 2, the one the shot renders), score.json, overlay.png.
# Drawing-side joints: S = the hint snapped to the line, W = where the line meets the glove, E = the line's point farthest from
# the S-W chord (if it bends more than 4 px; else 'straight'), G = the glove blob's centre. The rig side is measured the same way.
import json, math, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd, optimize as op
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra
from geom import arm_points, line_mask_fast, poly_mask, wrist_dir, elbow_apex
import colour
SET = colour.settings()

DW, DH = 1920, 1080
def load_gloves(cache):
    """the glove library (trace.gloves, a module exporting GLOVES) as JSON: { '<name>.r': {d, at, crease, ownBean}, ... }"""
    gj = os.path.join(cache, 'gloves.json')
    if not SET.get('gloves'): raise SystemExit('no glove library: set trace.gloves in video.json (a module that exports GLOVES)')
    subprocess.run(['node', os.path.join(HERE, '..', 'lib', 'gloves-json.mjs'), SET['gloves'], gj, *([SET['hands']] if SET.get('hands') else [])], check=True, capture_output=True)
    return json.load(open(gj))
def disk(r): y, x = np.mgrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r
def classes(a): return colour.classes(a, SET)
def iou(a, b):
    u = (a | b).sum(); return float((a & b).sum() / u) if u else 1.0
def biggest(m):
    lab, n = nd.label(m)
    return lab == 1 + int(np.argmax(nd.sum(m, lab, range(1, n + 1)))) if n else m
def hull(mask):
    from scipy.spatial import ConvexHull
    ys, xs = np.nonzero(mask); pts = np.c_[xs, ys]; h = ConvexHull(pts)
    return poly_mask(mask.shape, [tuple(map(float, pts[i])) for i in h.vertices])

class Win:
    """a window of the design canvas: masks are drawn in it, points stay in design px"""
    def __init__(self, x0, y0, x1, y1):
        self.x0, self.y0 = int(max(0, x0)), int(max(0, y0)); self.x1, self.y1 = int(min(DW, x1)), int(min(DH, y1)); self.shape = (self.y1 - self.y0, self.x1 - self.x0)
    def cut(self, m): return m[self.y0:self.y1, self.x0:self.x1]
    def loc(self, pts): return [(x - self.x0, y - self.y0) for x, y in pts]
    def line(self, pts, w): return line_mask_fast(self.shape, self.loc(pts), w)
    def poly(self, pts): return poly_mask(self.shape, self.loc(pts))
    def com(self, m):
        if not m.any(): return None
        y, x = nd.center_of_mass(m); return (x + self.x0, y + self.y0)

class Shot:
    def __init__(self, cfg_path):
        self.cfg = c = json.load(open(cfg_path)); base = os.path.dirname(os.path.abspath(cfg_path))
        self.out = os.path.join(base, c['out']); os.makedirs(self.out, exist_ok=True)
        self.sheet = np.asarray(Image.open(c['sheet']).convert('RGB'))
        H, W = self.sheet.shape[:2]; R, C = c['grid']
        _, bodyc, _ = classes(self.sheet.astype(np.float32))
        lab, n = nd.label(bodyc); sizes = nd.sum(bodyc, lab, range(1, n + 1))
        blobs = []
        for i in np.nonzero(sizes > 0.2 * sizes.max())[0]:
            ys, xs = np.nonzero(lab == i + 1); blobs.append((xs.min(), ys.min(), xs.max(), ys.max()))
        blobs.sort(key=lambda b: (int((b[1] + b[3]) / 2 // (H / R)), b[0]))
        self.keys = c.get('names') or [str(i + 1) for i in range(len(blobs))]
        self.blob = dict(zip(self.keys, blobs)); self.cell = {}
        for k, b in self.blob.items():
            cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2; ci, ri = int(cx // (W / C)), int(cy // (H / R))
            self.cell[k] = (ci * W / C, ri * H / R, (ci + 1) * W / C, (ri + 1) * H / R)
        rg = c.get('register') or {'scale': 1, 'sheet': [0, 0], 'design': [0, 0]}; self.s = rg['scale']; self.sx = -self.s if c.get('mirror') else self.s
        self.ak = rg.get('key', self.keys[0]); self.As, self.Ad = rg['sheet'], rg['design']
        self.cam = c.get('camera', 1.0); self.K = {}
        c.setdefault('shot', os.path.basename(cfg_path).split('.')[0].upper())
        self.glcache = SET.get('cache') or os.path.join(self.out, '.trace-cache'); os.makedirs(os.path.join(self.glcache, 'hires'), exist_ok=True)
        self.GL = load_gloves(self.glcache) if SET.get('gloves') else {}; self.HI = {}

    def split(self):
        """each pose of the sheet on its own: pose-<key>.png (its grid cell) and poses.json (blob and cell boxes, sheet px)"""
        im = Image.fromarray(self.sheet); out = {}
        for k in self.keys:
            x0, y0, x1, y1 = self.cell[k]; im.crop((int(x0), int(y0), int(x1), int(y1))).save(os.path.join(self.out, f'pose-{k}.png'))
            out[k] = {'blob': [int(v) for v in self.blob[k]], 'cell': [int(v) for v in self.cell[k]]}
        json.dump(out, open(os.path.join(self.out, 'poses.json'), 'w'), indent=1)
        for k, v in out.items(): print('pose', k, 'blob', v['blob'], 'cell', v['cell'])

    # ---- registration: sheet px (any panel) -> design px
    def off(self, k):
        # a panel's offset from the anchor key's: its body blob's (default), or cfg.anchors (sheet px per key: a fixed point of the
        # set, e.g. the floor and a fridge edge, when the body itself moves between keys)
        A = self.cfg.get('anchors')
        if A: return (A[k][0] - A[self.ak][0], A[k][1] - A[self.ak][1])
        b, a = self.blob[k], self.blob[self.ak]; return (b[0] - a[0], b[1] - a[1])
    def d(self, k, p):
        o = self.off(k); qx, qy = p[0] - o[0], p[1] - o[1]
        return (self.Ad[0] + self.sx * (qx - self.As[0]), self.Ad[1] + self.s * (qy - self.As[1]))
    def register(self, k):
        o = self.off(k); x0, y0, x1, y1 = self.cell[k]
        im = Image.fromarray(self.sheet).convert('RGB'); m = Image.new('RGB', im.size, 'white'); m.paste(im.crop((int(x0), int(y0), int(x1), int(y1))), (int(x0), int(y0)))
        # inverse map: design (X, Y) -> sheet (x, y)
        ix = 1 / self.sx; iy = 1 / self.s; ox = self.As[0] + o[0] - self.Ad[0] * ix; oy = self.As[1] + o[1] - self.Ad[1] * iy
        r = m.transform((DW, DH), Image.AFFINE, (ix, 0, ox, 0, iy, oy), resample=Image.BICUBIC, fillcolor=(255, 255, 255))
        r.save(os.path.join(self.out, f'reg-{k}.png')); return r
    def load(self, k):
        if k not in self.K:
            p = os.path.join(self.out, f'reg-{k}.png'); im = Image.open(p) if os.path.exists(p) else self.register(k)
            a = np.asarray(im.convert('RGB')).astype(np.float32); ink, bodyc, paper = classes(a)
            self.K[k] = {'rgb': a, 'ink': ink, 'body': biggest(bodyc), 'paper': paper}
        return self.K[k]

    # ---- the body: hull of the body colour, the outline ring, the eye / brow / collar pieces (excluded from limbs, traced for the rig)
    def body_masks(self, k):
        K = self.load(k)
        if 'hull' in K: return K
        o = K['body']; hl = hull(o); wo = self.cfg.get('lw_outline', 11)
        ring = nd.binary_dilation(hl, structure=disk(int(wo + 4))) & ~nd.binary_erosion(hl, structure=disk(4))
        inside = hl & ~nd.binary_erosion(hl, structure=disk(3))
        # eye: paper inside the hull; brow: ink inside the hull and away from the ring
        eyew = biggest(nd.binary_opening(K['paper'] & nd.binary_erosion(hl, structure=disk(2)), structure=disk(2)))
        brow = K['ink'] & nd.binary_erosion(hl, structure=disk(int(wo))) & ~nd.binary_dilation(eyew, structure=disk(int(wo)))
        brow = biggest(brow) if brow.sum() > 30 else np.zeros_like(brow)
        # collar: an enclosed paper region just under the body
        pl, pn = nd.label(K['paper'] & ~hl); col = np.zeros_like(hl); ys, xs = np.nonzero(o); cx, yb = xs.mean(), ys.max()
        for i in range(1, pn + 1):
            m = pl == i; y, x = nd.center_of_mass(m); s = m.sum()
            if 200 < s < 0.25 * o.sum() and abs(x - cx) < 0.35 * (xs.max() - xs.min()) and yb - 10 < y < yb + 60 and not (m[0].any() or m[-1].any() or m[:, 0].any() or m[:, -1].any()):
                col |= m
        # long straight horizontal lines (a sill's or a shelf's edges): thin runs over 60 px, never the solid gloves
        hl_ = nd.binary_opening(K['ink'], structure=np.ones((1, 61), bool)) & ~nd.binary_opening(K['ink'], structure=disk(8))
        hline = nd.binary_dilation(hl_, structure=np.ones((5, 3), bool)) & ~nd.binary_dilation(nd.binary_opening(K['ink'], structure=disk(8)), structure=disk(2))
        excl = ring | hline | hl | nd.binary_dilation(eyew, structure=disk(int(wo))) | nd.binary_dilation(brow, structure=disk(4)) | nd.binary_dilation(col, structure=disk(int(wo + 2)))
        K.update(hline=hline, hull=hl, ring=ring, eyew=eyew, brow=brow, collar=col, excl=excl); return K

    # ---- gloves: the library's drawings as rasters, 12 px per glove unit, viewBox -40 -50 100 100
    def hires(self, key):
        if key not in self.GL: raise SystemExit(f'glove {key} is not in the library (trace.gloves: {SET.get("gloves")})')
        if key not in self.HI:
            f = os.path.join(self.glcache, 'hires', key)
            if not os.path.exists(f + '.png') or os.path.getmtime(f + '.png') < os.path.getmtime(os.path.join(self.glcache, 'gloves.json')):
                v = self.GL[key]; open(f + '.svg', 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="-40 -50 100 100"><path d="{v["d"]}" fill="#000"/><path d="{v["crease"]}" fill="#fff"/></svg>')
                subprocess.run(['rsvg-convert', '-b', 'white', '-o', f + '.png', f + '.svg'], check=True)
            self.HI[key] = np.asarray(Image.open(f + '.png').convert('L')).astype(np.float32) < 128
        return self.HI[key]
    def glove_mask(self, win, g):
        key, W, th, s, flip = g['key'], g['W'], g['th'], g['s'], g.get('flip', False); ys = -1 if (key.endswith('.l') != flip) else 1
        yy, xx = np.mgrid[win.y0:win.y1, win.x0:win.x1].astype(np.float32) + 0.5
        c, sn = math.cos(math.radians(th)), math.sin(math.radians(th)); dx, dy = xx - W[0], yy - W[1]
        qx = (c * dx + sn * dy) / s; qy = (-sn * dx + c * dy) / s * ys
        return nd.map_coordinates(self.hires(key).astype(np.float32), [(qy + 50) * 12, (qx + 40) * 12], order=1, cval=0) > 0.5

    # ---- a limb's target on the drawing: the glove blob + the line the geodesic path finds from S (through E) to W
    def target(self, k, name):
        K = self.body_masks(k); L = self.cfg['keys'][k]['limbs'][name]; lw = self.cfg.get('lw_arm', 10)
        hp = {q: self.d(k, L[q]) for q in ('S', 'E', 'W', 'G') if q in L}
        pts = list(hp.values()); xs, ys = [p[0] for p in pts], [p[1] for p in pts]; win = Win(min(xs) - 110, min(ys) - 110, max(xs) + 110, max(ys) + 110)
        ink = win.cut(K['ink']); ex = win.cut(K['excl'])
        for cx, cy, r in L.get('cut', []):                       # props stuck to the glove (sheet px circles)
            p = self.d(k, (cx, cy)); yy, xx = np.mgrid[0:win.shape[0], 0:win.shape[1]]; ink = ink & (np.hypot(xx + win.x0 - p[0], yy + win.y0 - p[1]) > r * self.s)
        # the glove: what survives an opening wider than the ink lines, the piece at G, grown back onto the ink
        ro = int(lw * 0.75); solid = nd.binary_opening(ink & ~win.cut(K['hline'] if 'hline' in K else np.zeros(K['ink'].shape, bool)), structure=disk(ro))
        lab, n = nd.label(solid); gx, gy = int(hp['G'][0] - win.x0), int(hp['G'][1] - win.y0)
        if lab[gy, gx]: gi = lab[gy, gx]
        else:
            dt, ind = nd.distance_transform_edt(lab == 0, return_indices=True); gi = lab[ind[0][gy, gx], ind[1][gy, gx]]
        glove = nd.binary_dilation(lab == gi, structure=disk(ro + 1)) & ink
        out = {'win': win, 'glove': glove & ~ex, 'glove_raw': glove, 'hint': hp}
        if L.get('ik'):                                          # the drawing's arm is unusable: only the glove is traced
            out.update(line=np.zeros_like(glove), all=glove & ~ex, S=None, E=None, W=None); out['G'] = win.com(out['glove']); return out
        # geodesic path on the ink (off-ink steps cost 40: bridges a gap, never cuts a corner)
        cost = np.where(ink & ~nd.binary_erosion(glove, structure=disk(2)), 1.0, 40.0); H, Wd = cost.shape; idx = np.arange(H * Wd).reshape(H, Wd); rows, cols, vals = [], [], []
        for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
            a = idx[0:H - dy, max(0, -dx):Wd - max(0, dx)]; b = idx[dy:H, max(0, dx):Wd - max(0, -dx)]
            w = (cost.ravel()[a.ravel()] + cost.ravel()[b.ravel()]) / 2 * math.hypot(dx, dy)
            rows += [a.ravel(), b.ravel()]; cols += [b.ravel(), a.ravel()]; vals += [w, w]
        G = csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(H * Wd, H * Wd))
        def snap(p):
            q = (int(round(p[1] - win.y0)), int(round(p[0] - win.x0)))
            onl = ink & ~nd.binary_dilation(glove, structure=disk(1))
            dt, ind = nd.distance_transform_edt(~onl, return_indices=True); return ind[0][q], ind[1][q]
        way = [snap(hp['S'])] + ([snap(hp['E'])] if 'E' in hp else []) + [snap(hp['W'])]
        path = []
        for a, b in zip(way[:-1], way[1:]):
            src = idx[a]; dist, pred = dijkstra(G, indices=src, return_predecessors=True, limit=4000)
            v = idx[b]; seg = []
            while v != src and v >= 0: seg.append(v); v = pred[v]
            seg.append(src); path += seg[::-1][(1 if path else 0):]
        P = np.array([(v % Wd + win.x0, v // Wd + win.y0) for v in path], float)
        near = np.zeros(win.shape, bool); near[(P[:, 1] - win.y0).astype(int), (P[:, 0] - win.x0).astype(int)] = True
        line = ink & nd.binary_dilation(near, structure=disk(int(lw * 0.5 + 3))) & ~nd.binary_dilation(glove, structure=disk(1))
        # the wrist: the first path point (from S) touching the glove
        gd = nd.binary_dilation(glove, structure=disk(3)); hit = [i for i, (x, y) in enumerate(P) if gd[int(y - win.y0), int(x - win.x0)]]
        if hit: P = P[:hit[0] + 1]
        S, Wp = tuple(P[0]), tuple(P[-1])
        ch = np.array(Wp) - np.array(S); n2 = np.hypot(*ch) or 1; dev = np.abs((P[:, 0] - S[0]) * ch[1] - (P[:, 1] - S[1]) * ch[0]) / n2
        E = tuple(P[int(np.argmax(dev))]) if dev.max() > 4 else None
        out.update(line=line & ~ex, all=(line | glove) & ~ex, S=S, E=E, W=Wp, path=P.tolist(), bend=float(dev.max()))
        out['G'] = win.com(out['glove']); return out

    # ---- the rig's limb mask (the same cut as the drawing's)
    def rig_mask(self, k, win, arm, glove, lw):
        K = self.body_masks(k); ex = win.cut(K['excl'])
        a = win.line(arm_points(arm['S'], arm['E'], arm['W'], arm.get('r', 0), arm.get('bu', 0), arm.get('bf', 0), 16), lw) if arm else np.zeros(win.shape, bool)
        g = self.glove_mask(win, glove) if glove else np.zeros(win.shape, bool)
        return a & ~ex, g & ~ex

def fit_glove(sh, k, T, names, srange):
    win, tgt = T['win'], T['glove']; ty, tx = nd.center_of_mass(tgt); tx += win.x0; ty += win.y0; cand = []
    for key in names:
        for fl in (False, True):
            for s in np.linspace(srange[0], srange[1], 5):
                for th in range(-180, 180, 12):
                    g = {'key': key, 'flip': fl, 'W': [tx, ty], 'th': th, 's': s}; m = sh.glove_mask(win, g)
                    if not m.any(): continue
                    my, mx = nd.center_of_mass(m); g['W'] = [tx + tx - (mx + win.x0), ty + ty - (my + win.y0)]
                    cand.append((iou(sh.glove_mask(win, g) & ~win.cut(sh.body_masks(k)['excl']), tgt), g))
    cand.sort(key=lambda c: -c[0]); best = None; ex = win.cut(sh.body_masks(k)['excl'])
    for sc, g in cand[:5]:
        f = lambda p: -iou(sh.glove_mask(win, {**g, 'W': [p[0], p[1]], 'th': p[2], 's': p[3]}) & ~ex, tgt)
        x0 = [g['W'][0], g['W'][1], g['th'], g['s']]
        r = op.minimize(f, x0, method='Nelder-Mead', options={'xatol': 0.2, 'fatol': 1e-4, 'initial_simplex': [x0, [x0[0] + 5, x0[1], x0[2], x0[3]], [x0[0], x0[1] + 5, x0[2], x0[3]], [x0[0], x0[1], x0[2] + 8, x0[3]], [x0[0], x0[1], x0[2], x0[3] + 0.1]]})
        if best is None or -r.fun > best[0]: best = (-r.fun, {**g, 'W': [float(r.x[0]), float(r.x[1])], 'th': float(r.x[2]), 's': float(r.x[3])})
    return best[1], best[0], [(c[1]['key'], c[1]['flip'], round(c[0], 3)) for c in cand[:5]]

def nm(f, x0, steps, iters=2000):
    sim = [list(x0)] + [[x0[j] + (steps[j] if i == j else 0) for j in range(len(x0))] for i in range(len(x0))]
    return op.minimize(f, x0, method='Nelder-Mead', options={'initial_simplex': sim, 'maxiter': iters, 'xatol': 0.02, 'fatol': 1e-5})

def polish(sh, k, T, arm, glove, lw, pulls=True):
    win = T['win']; tgt = T['all']
    def unpack(p):
        return ({'S': [p[0], p[1]], 'E': [p[2], p[3]], 'W': [p[4], p[5]], 'r': p[8], 'bu': p[9], 'bf': p[10]}, {**glove, 'W': [p[4], p[5]], 'th': p[6], 's': p[7]})
    def f(p):
        if not (0.8 < p[7] < 3.2): return 1
        a, g = unpack(p); am, gm = sh.rig_mask(k, win, a, g, lw); v = -iou(am | gm, tgt)
        v += 2 * max(0, abs(p[9]) - 0.15) + 2 * max(0, abs(p[10]) - 0.15) + 2 * max(0, -p[8]) + 2 * max(0, p[8] - 1)
        wr = (p[6] - math.degrees(wrist_dir(a['S'], a['E'], a['W'], p[8], p[9], p[10])) + 540) % 360 - 180; v += 0.0002 * max(0, abs(wr) - 35) ** 2
        if pulls:
            ap = elbow_apex(a['S'], a['E'], a['W'], p[8], p[9], p[10])
            for q, v2 in (('S', a['S']), ('E', ap), ('W', a['W'])):
                if T.get(q) is not None: v += 0.003 * max(0, math.dist(T[q], v2) * sh.cam - 4) ** 2
            if T.get('G') is not None:
                c = win.com(gm)
                if c: v += 0.003 * max(0, math.dist(T['G'], c) * sh.cam - 3) ** 2
        return v
    x0 = [arm['S'][0], arm['S'][1], arm['E'][0], arm['E'][1], glove['W'][0], glove['W'][1], glove['th'], glove['s'], arm.get('r', 0.2), arm.get('bu', 0), arm.get('bf', 0)]
    best = None
    for st in (x0, [x0[0], x0[1], x0[2], x0[3]] + x0[4:8] + [0.7, 0, 0]):
        r = nm(f, st, [3, 3, 4, 4, 3, 3, 6, 0.08, 0.25, 0.04, 0.04]); r = nm(f, list(r.x), [1.5, 1.5, 2, 2, 1.5, 1.5, 3, 0.04, 0.1, 0.02, 0.02])
        if best is None or r.fun < best.fun: best = r
    a, g = unpack(best.x); return a, g

def fit_line_arm(T, W, S0, E0):
    """stage 1 arm: a two-segment arm through the drawn path (least squares to the path's points), the wrist fixed at W"""
    P = np.array(T['path']);
    def cost(p):
        Q = np.array(arm_points((p[0], p[1]), (p[2], p[3]), W, p[4], 0, 0, 20))
        d1 = np.min(np.hypot(P[:, None, 0] - Q[None, :, 0], P[:, None, 1] - Q[None, :, 1]), 1).mean()
        d2 = np.min(np.hypot(Q[:, None, 0] - P[None, :, 0], Q[:, None, 1] - P[None, :, 1]), 1).mean()
        return d1 + d2 + 3 * max(0, -p[4]) + 3 * max(0, p[4] - 1)
    best = None
    for r0 in (0.05, 0.5, 0.9):
        r = op.minimize(cost, [S0[0], S0[1], E0[0], E0[1], r0], method='Nelder-Mead', options={'maxiter': 1500, 'xatol': 0.05, 'fatol': 1e-4})
        if best is None or r.fun < best.fun: best = r
    p = best.x; return {'S': [p[0], p[1]], 'E': [p[2], p[3]], 'W': list(W), 'r': float(p[4]), 'bu': 0.0, 'bf': 0.0}

def measure(sh, k, T, arm, glove, lw):
    """the rig's joints by the drawing's procedure, IoUs, and the 1080p errors"""
    win = T['win']; am, gm = sh.rig_mask(k, win, arm, glove, lw)
    res = {'iou': round(iou(am | gm, T['all']), 3), 'gloveIoU': round(iou(gm, T['glove']), 3)}
    rj = {'G': win.com(gm)}
    if arm and T.get('S') is not None:
        rj.update(S=tuple(arm['S']), W=tuple(arm['W']), E=tuple(elbow_apex(arm['S'], arm['E'], arm['W'], arm.get('r', 0), arm.get('bu', 0), arm.get('bf', 0))))
    err = {}
    for q in ('S', 'E', 'W', 'G'):
        if T.get(q) is not None and rj.get(q) is not None: err[q] = round(math.dist(T[q], rj[q]) * sh.cam, 1)
        elif q == 'E' and T.get('S') is not None and T.get('E') is None: err[q] = 'straight'
    res['px1080'] = err; res['rig'] = {q: [round(v, 1) for v in p] for q, p in rj.items() if p}; res['drawn'] = {q: [round(v, 1) for v in T[q]] for q in ('S', 'E', 'W', 'G') if T.get(q) is not None}
    return res, am, gm

def solved_arm(ref, W, side=None):
    """an arm the drawing can't give (ik): the reference key's shoulder and bone lengths, two-bone IK to the traced wrist"""
    S, E0, W0 = ref['S'], ref['E'], ref['W']; U = math.dist(S, E0); F = math.dist(E0, W0)
    d0 = (W[0] - S[0], W[1] - S[1]); D = math.hypot(*d0) or 1; d = max(abs(U - F) + 0.5, min(U + F - 0.5, D))
    sd = side if side is not None else (1 if ((W0[0] - S[0]) * (E0[1] - S[1]) - (W0[1] - S[1]) * (E0[0] - S[0])) < 0 else -1)
    a = (U * U - F * F + d * d) / (2 * d); h = math.sqrt(max(0, U * U - a * a)); ux, uy = d0[0] / D, d0[1] / D
    return {'S': list(S), 'E': [S[0] + a * ux + sd * h * uy, S[1] + a * uy - sd * h * ux], 'W': list(W), 'r': ref.get('r', 0.3), 'bu': 0.0, 'bf': 0.0, 'solved': True}

def trace_hand(sh, k, name, T, arm, S0, glove_W=None, glove_th=None):
    """the drawn hand as a glove shape: wrist at the arm's W, +x along the forearm there, S0 design px per glove unit"""
    from trace_body import boundary
    win = T['win']; W = glove_W or arm['W']
    th = glove_th if glove_th is not None else math.degrees(wrist_dir(arm['S'], arm['E'], arm['W'], arm.get('r', 0), arm.get('bu', 0), arm.get('bf', 0)))
    hand = biggest(T['glove_raw']); filled = nd.binary_fill_holes(hand); holes = filled & ~hand
    c, s = math.cos(math.radians(th)), math.sin(math.radians(th))
    def tf(P, my=1):
        q = np.array(P) + [win.x0, win.y0] - np.array(W); x = (q[:, 0] * c + q[:, 1] * s) / S0; y = my * (-q[:, 0] * s + q[:, 1] * c) / S0
        return 'M' + 'L'.join(f'{a:.2f} {b:.2f}' for a, b in zip(x, y)) + 'Z'
    B = boundary(filled, 1); hl, hn = nd.label(holes); H = [boundary(hl == i, 1) for i in range(1, hn + 1) if (hl == i).sum() >= 8]
    cy, cx = nd.center_of_mass(filled); q = (cx + win.x0 - W[0], cy + win.y0 - W[1]); at = [(q[0] * c + q[1] * s) / S0, (-q[0] * s + q[1] * c) / S0]
    src = f"{sh.cfg['shot']} key {k} {name} hand"
    return {'r': {'at': [round(v, 2) for v in at], 'd': tf(B), 'crease': ''.join(tf(h) for h in H), 'ownBean': False, 'traced': src},
            'l': {'at': [round(at[0], 2), round(-at[1], 2)], 'd': tf(B, -1), 'crease': ''.join(tf(h, -1) for h in H), 'ownBean': False, 'traced': 'mirror'},
            'note': f"traced off {src} ({os.path.basename(sh.cfg['sheet'])})"}, {'key': None, 'flip': False, 'W': list(W), 'th': th, 's': S0}

if __name__ == '__main__':
    sh = Shot(sys.argv[1]); steps = sys.argv[2].split(',') if len(sys.argv) > 2 and not sys.argv[2].startswith('--') else ['register', 'body', 'fit', 'polish', 'hands', 'score']
    only = next((a.split('=')[1].split(',') for a in sys.argv if a.startswith('--keys=')), sh.keys)
    import trace_body, trace_score
    lw = sh.cfg.get('lw_arm', 10)
    if 'split' in steps:
        sh.split()
    if 'register' in steps:
        for k in sh.keys: sh.register(k)
        print('registered', sh.keys)
    if 'body' in steps: trace_body.run(sh)
    if 'fit' in steps:
        fp = os.path.join(sh.out, 'fit.json'); fit = json.load(open(fp)) if os.path.exists(fp) else {'keys': {}}
        fit['lw'] = lw
        for k in only:
            fit['keys'].setdefault(k, {'limbs': {}})
            for name, L in sh.cfg['keys'][k]['limbs'].items():
                T = sh.target(k, name); sr = L.get('scale', sh.cfg.get('glove_scale', [1.2, 1.9]))
                g, gi, coarse = fit_glove(sh, k, T, L['gloves'], sr)
                if L.get('ik'):
                    fit['keys'][k]['limbs'][name] = {'glove': g, 'arm': None, 'ik': L['ik']}; print(k, name, 'glove', g['key'], g['flip'], round(gi, 3), 'ik from', L['ik'], flush=True); continue
                a = fit_line_arm(T, g['W'], T['S'], T['E'] or ((T['S'][0] + g['W'][0]) / 2, (T['S'][1] + g['W'][1]) / 2))
                fit['keys'][k]['limbs'][name] = {'glove': g, 'arm': a}
                print(k, name, 'glove', g['key'], g['flip'], round(gi, 3), 'coarse', coarse[:3], 'r', round(a['r'], 2), flush=True)
        json.dump(fit, open(fp, 'w'), indent=1)
    if 'polish' in steps:
        fit = json.load(open(os.path.join(sh.out, 'fit.json'))); p2 = os.path.join(sh.out, 'fit2.json')
        out = json.load(open(p2)) if os.path.exists(p2) else {'lw': lw, 'keys': {}}
        for k in only:
            out['keys'][k] = {'limbs': {}}
            for name, F in fit['keys'][k]['limbs'].items():
                T = sh.target(k, name)
                if F.get('ik'):
                    out['keys'][k]['limbs'][name] = F; continue
                a, g = polish(sh, k, T, F['arm'], F['glove'], lw)
                out['keys'][k]['limbs'][name] = {'arm': a, 'glove': g}
                m, _, _ = measure(sh, k, T, a, g, lw); print(k, name, m['iou'], m['px1080'], flush=True)
        # ik limbs: solve them now from their reference key's polished arm
        for k in out['keys']:
            for name, F in out['keys'][k]['limbs'].items():
                if F.get('ik'):
                    rk = F['ik']; ref = out['keys'][rk]['limbs'][name]['arm']; F['arm'] = solved_arm(ref, F['glove']['W'])
        json.dump(out, open(p2, 'w'), indent=1)
    if 'hands' in steps:
        # every hand the library can't match (glove IoU under cfg.hand_min, 0.8) is traced off its key into the traced-hands file (trace.hands),
        # then that limb is polished again with its own hand
        p2 = os.path.join(sh.out, 'fit2.json'); out = json.load(open(p2)); hmin = sh.cfg.get('hand_min', 0.8)
        S0 = float(np.median([F['glove']['s'] for k in out['keys'] for F in out['keys'][k]['limbs'].values()])); add = {}; redo = []
        tag = sh.cfg['shot'].lower().replace('-', '')
        for k in only:
            for name, F in out['keys'][k]['limbs'].items():
                T = sh.target(k, name); m, _, _ = measure(sh, k, T, F['arm'], F['glove'], lw)
                if m['gloveIoU'] >= hmin and not sh.cfg['keys'][k]['limbs'][name].get('trace_hand'): continue
                hn = f'{tag}k{k}{name}'
                if F.get('ik'): h, g = trace_hand(sh, k, name, T, F['arm'], S0, F['glove']['W'], F['glove']['th'])
                else: h, g = trace_hand(sh, k, name, T, F['arm'], S0)
                add[hn] = h; g['key'] = hn + '.r'; F['glove'] = g; redo.append((k, name)); print('traced hand', hn, 'library glove IoU was', m['gloveIoU'], flush=True)
        if add:
            json.dump(add, open(os.path.join(sh.out, 'hands.json'), 'w'))
            if not SET.get('hands'): raise SystemExit('no traced-hands file: set trace.hands in video.json')
            subprocess.run(['node', os.path.join(HERE, '..', 'lib', 'hands-write.mjs'), SET['hands'], os.path.join(sh.out, 'hands.json')], check=True)
            sh.GL = load_gloves(sh.glcache); sh.HI = {}
            for k, name in redo:
                F = out['keys'][k]['limbs'][name]
                if F.get('ik'): continue
                T = sh.target(k, name); a, g = polish(sh, k, T, F['arm'], F['glove'], lw); F['arm'], F['glove'] = a, g
                m, _, _ = measure(sh, k, T, a, g, lw); print(k, name, 'own hand', m['iou'], m['px1080'], flush=True)
            for k in out['keys']:
                for name, F in out['keys'][k]['limbs'].items():
                    if F.get('ik'): F['arm'] = solved_arm(out['keys'][F['ik']]['limbs'][name]['arm'], F['glove']['W'])
            json.dump(out, open(p2, 'w'), indent=1)
    if 'score' in steps: trace_score.run(sh, lw)
