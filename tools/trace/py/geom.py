# The python twin of limb.mjs (same numbers), for the fitter. Keep the two in step.
import math
import numpy as np
from PIL import Image, ImageDraw

def lerp(a, b, u): return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
def qat(q, t): return lerp(lerp(q[0], q[1], t), lerp(q[1], q[2], t), t)
def qtan(q, t):
    a = (q[1][0] - q[0][0], q[1][1] - q[0][1]); b = (q[2][0] - q[1][0], q[2][1] - q[1][1])
    return (a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t)
def bone(A, B, bow):
    d = (B[0] - A[0], B[1] - A[1]); L = math.hypot(*d) or 1; m = lerp(A, B, 0.5)
    return [A, (m[0] + d[1] / L * bow * L, m[1] - d[0] / L * bow * L), B]

def arm_curves(S, E, W, r=0, bu=0, bf=0):
    q1, q2 = bone(S, E, bu), bone(E, W, bf); L1 = math.dist(S, E) or 1; L2 = math.dist(E, W) or 1
    a = max(0, min(0.98, r)) * min(L1, L2)
    if a < 0.5: return [q1, [E, E, E], q2]
    t1, t2 = 1 - a / L1, a / L2; P1, P2 = qat(q1, t1), qat(q2, t2); d1, d2 = qtan(q1, t1), qtan(q2, t2)
    den = d1[0] * d2[1] - d1[1] * d2[0]; K = E
    if abs(den) > 1e-6:
        w = (P2[0] - P1[0], P2[1] - P1[1]); s = (w[0] * d2[1] - w[1] * d2[0]) / den; u = (w[0] * d1[1] - w[1] * d1[0]) / den
        if s > 0 and u < 0: K = (P1[0] + d1[0] * s, P1[1] + d1[1] * s)
    return [[S, lerp(q1[0], q1[1], t1), P1], [P1, K, P2], [P2, lerp(q2[1], q2[2], t2), W]]

def arm_points(S, E, W, r=0, bu=0, bf=0, n=24):
    return [qat(q, i / n) for q in arm_curves(S, E, W, r, bu, bf) for i in range(n + 1)]
def elbow_apex(*a): return qat(arm_curves(*a)[1], 0.5)
def wrist_dir(*a): c = arm_curves(*a)[2]; d = qtan(c, 1); return math.atan2(d[1], d[0])

def sole_points(c, a1, a2, b, n, rot, N=64):
    k, s = math.cos(math.radians(rot)), math.sin(math.radians(rot)); out = []
    for i in range(N):
        th = i / N * 2 * math.pi; ct, st = math.cos(th), math.sin(th)
        y = b * math.copysign(abs(st) ** (2 / n), st); a = a1 + (a2 - a1) * (y / b + 1) / 2
        x = a * math.copysign(abs(ct) ** (2 / n), ct); out.append((c[0] + x * k - y * s, c[1] + x * s + y * k))
    return out

def line_mask(shape, pts, w, box=None):
    """a round-capped, round-joined line of width w along the polyline pts (exact: distance to the segments)"""
    H, Wd = shape; P = np.asarray(pts, np.float32)
    x0, y0 = int(max(0, P[:, 0].min() - w)), int(max(0, P[:, 1].min() - w)); x1, y1 = int(min(Wd, P[:, 0].max() + w + 1)), int(min(H, P[:, 1].max() + w + 1))
    yy, xx = np.mgrid[y0:y1, x0:x1].astype(np.float32) + 0.5; best = np.full(xx.shape, 1e9, np.float32)
    for (ax, ay), (bx, by) in zip(P[:-1], P[1:]):
        vx, vy = bx - ax, by - ay; L = vx * vx + vy * vy or 1e-6
        t = np.clip(((xx - ax) * vx + (yy - ay) * vy) / L, 0, 1); best = np.minimum(best, np.hypot(xx - ax - t * vx, yy - ay - t * vy))
    m = np.zeros(shape, bool); m[y0:y1, x0:x1] = best <= w / 2; return m

def poly_mask(shape, pts):
    im = Image.new('L', (shape[1] * 2, shape[0] * 2), 0); ImageDraw.Draw(im).polygon([(x * 2, y * 2) for x, y in pts], fill=255)
    return np.asarray(im.resize((shape[1], shape[0]), Image.BOX)) > 127

def line_mask_fast(shape, pts, w, ss=4):
    """the same round-capped line, drawn by PIL at ss x and brought down (for the polish loop; ~50x faster)"""
    P = np.asarray(pts, np.float32); H, Wd = shape
    x0, y0 = int(max(0, P[:, 0].min() - w)), int(max(0, P[:, 1].min() - w)); x1, y1 = int(min(Wd, P[:, 0].max() + w + 1)), int(min(H, P[:, 1].max() + w + 1))
    if x1 <= x0 or y1 <= y0: return np.zeros(shape, bool)
    im = Image.new('L', ((x1 - x0) * ss, (y1 - y0) * ss), 0); d = ImageDraw.Draw(im)
    q = [((x - x0) * ss - 0.5, (y - y0) * ss - 0.5) for x, y in P]; R = w * ss / 2
    d.line(q, fill=255, width=int(round(w * ss)), joint='curve')
    for x, y in (q[0], q[-1]): d.ellipse((x - R, y - R, x + R, y + R), fill=255)
    m = np.zeros(shape, bool); m[y0:y1, x0:x1] = np.asarray(im.resize((x1 - x0, y1 - y0), Image.BOX)) > 127; return m
