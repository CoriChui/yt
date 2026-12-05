# The pixel classes every trace and shot-check step uses: the character's body colour, ink, and the rest (paper).
# The body colour comes from config (trace.body: color, hueTol, minSat, minVal), never a literal here. The settings reach
# python as JSON in YT_TRACE_SETTINGS (the node side resolves them from the video's and channel's config).
import json, os
import numpy as np

DEFAULTS = {'body': {'color': None, 'hueTol': 18, 'minSat': 0.45, 'minVal': 0.55}, 'ink': {'maxLum': 120}}


def settings():
    """the resolved trace settings: YT_TRACE_SETTINGS (JSON) over the defaults"""
    raw = os.environ.get('YT_TRACE_SETTINGS')
    s = json.loads(raw) if raw else {}
    out = {**DEFAULTS, **s}
    out['body'] = {**DEFAULTS['body'], **(s.get('body') or {})}
    out['ink'] = {**DEFAULTS['ink'], **(s.get('ink') or {})}
    return out


def hex_hue(color):
    """the hue (degrees) of a #rrggbb colour"""
    c = color.lstrip('#')
    r, g, b = (int(c[i:i + 2], 16) for i in (0, 2, 4))
    return float(hsv(np.array([[[r, g, b]]], np.float32))[0][0, 0])


def hsv(a):
    """hue (degrees), saturation and value (0..1) of an RGB float array"""
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx, mn = a.max(-1), a.min(-1); d = np.maximum(mx - mn, 1e-6)
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    return h, s, mx / 255


def body_mask(a, body):
    """pixels of the body colour: hue within hueTol of the colour's, saturated and bright enough"""
    if not body.get('color'):
        raise SystemExit('no body colour: set trace.body.color in the channel or video config (a #rrggbb colour)')
    h, s, v = hsv(a)
    dh = np.abs((h - hex_hue(body['color']) + 180) % 360 - 180)
    return (dh < body['hueTol']) & (s > body['minSat']) & (v > body['minVal'])


def classes(a, st=None):
    """(ink, body, paper) masks of an RGB float array"""
    st = st or settings()
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; lum = 0.299 * r + 0.587 * g + 0.114 * b
    body = body_mask(a, st['body']); ink = (lum < st['ink']['maxLum']) & ~body
    return ink, body, ~ink & ~body
