# trace-shot step `body`: the rear / three-quarter body traced off the anchor key into vector parts (design px), for the rig:
# outline (the stroke's centre line, closed), collar (paper, closed), eye white (closed), brow (filled ink), the pupil per key,
# and the legs (straight lines fitted to the drawn ones). -> <out>/body.json
import json, math, os
import numpy as np
from scipy import ndimage as nd, optimize as op

N8 = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
def boundary(mk, step=3):
    ys, xs = np.nonzero(mk); i = np.lexsort((xs, ys))[0]; start = (int(xs[i]), int(ys[i]))
    inside = lambda p: 0 <= p[1] < mk.shape[0] and 0 <= p[0] < mk.shape[1] and mk[p[1], p[0]]
    B = [start]; p = start; d = 6
    for _ in range(200000):
        for k in range(8):
            dd = (d + k) % 8; q = (p[0] + N8[dd][0], p[1] + N8[dd][1])
            if inside(q): B.append(q); p = q; d = (dd + 5) % 8; break
        if p == start and len(B) > 3: break
    B = np.array(B[:-1], float) + 0.5; k = 3
    B = np.array([B[(np.arange(len(B)) + j) % len(B)] for j in range(-k, k + 1)]).mean(0)
    return [[round(x, 1), round(y, 1)] for x, y in B[::step]]

def disk(r): y, x = np.mgrid[-r:r + 1, -r:r + 1]; return x * x + y * y <= r * r

def run(sh):
    from trace_shot import biggest
    c = sh.cfg; k0 = sh.ak; K = sh.body_masks(k0); wo = c.get('lw_outline', 11)
    body = nd.binary_fill_holes(nd.binary_closing(K['body'] | K['eyew'] | K['brow'], structure=disk(9)))
    # the outline's centre: the body's edge pushed out by half the outline width
    out = {'lw_outline': wo, 'outline': boundary(nd.binary_dilation(body, structure=disk(int(round(wo / 2)))), 4)}
    out['eye'] = boundary(K['eyew'], 2)
    out['brow'] = boundary(K['brow'], 2) if K['brow'].any() else []
    out['collar'] = boundary(K['collar'], 2) if K['collar'].any() else []
    out['pupils'] = {}
    for k in sh.keys:
        Kk = sh.body_masks(k); near = nd.binary_dilation(Kk['eyew'], structure=disk(14)) & Kk['ink']
        thick = nd.binary_opening(near, structure=disk(int(wo * 0.62))); lab, n = nd.label(thick)
        if n:
            m = biggest(thick); y, x = nd.center_of_mass(m); r = math.sqrt(m.sum() / math.pi)
            out['pupils'][k] = [round(x, 1), round(y, 1), round(r, 1)]
    # legs: straight lines fitted to the ink near each hint segment (sheet px top, bottom)
    out['legs'] = {}
    for name, L in c.get('legs', {}).items():
        a, b = sh.d(k0, L['top']), sh.d(k0, L['bottom']); ink = K['ink']
        yy, xx = np.nonzero(ink); P = np.c_[xx, yy].astype(float)
        v = np.array(b) - np.array(a); n2 = np.hypot(*v); t = ((P - a) @ v) / n2 ** 2; dd = np.abs((P[:, 0] - a[0]) * v[1] - (P[:, 1] - a[1]) * v[0]) / n2
        sel = P[(t > 0) & (t < 1) & (dd < 14)]
        # least squares x = m*y + q (the legs are near vertical)
        A = np.c_[sel[:, 1], np.ones(len(sel))]; m, q = np.linalg.lstsq(A, sel[:, 0], rcond=None)[0]
        y0, y1 = sel[:, 1].min(), sel[:, 1].max(); out['legs'][name] = {'top': [round(m * y0 + q, 1), round(y0, 1)], 'bottom': [round(m * y1 + q, 1), round(y1, 1)], 'n': int(len(sel))}
    json.dump(out, open(os.path.join(sh.out, 'body.json'), 'w'), indent=1); print('body', {k: len(v) for k, v in out.items() if isinstance(v, list)}, 'pupils', out['pupils'], 'legs', out['legs'])
