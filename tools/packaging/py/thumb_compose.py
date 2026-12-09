"""Composites the real logo and the real brand marks onto a thumbnail made by the image tool.

Run by yt packaging compose (tools/packaging/packaging.mjs) as: python3 -I -B thumb_compose.py <spec.json>
The spec's paths are absolute (the node side resolves them). Prints one JSON line: what was placed where.

Built from the two scripts of 2026-12-09 (docs/how-to/make-the-thumbnail.md): a logo cut out of its white background,
an optional crop to drop a line of it, scaled, placed and given a soft shadow; and round mark badges, each mark on an
app-icon disc inside a side-colour ring and a black edge, with a glow in the side's colour and a drop shadow.
"""
import json
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter


def rgb(v, default=(0, 0, 0)):
    if v is None:
        return default
    if isinstance(v, (list, tuple)):
        return tuple(int(x) for x in v[:3])
    s = str(v).lstrip('#')
    if len(s) == 3:
        s = ''.join(c * 2 for c in s)
    return tuple(int(s[i:i + 2], 16) for i in (0, 2, 4))


def min_channel(img):
    r, g, b = img.split()
    return ImageChops.darker(ImageChops.darker(r, g), b)


def cut_white(img, cutoff=240, feather=30):
    """Pixels near white become clear: the darkest channel decides, so only a pixel high in all three is white. The edge
    fades over `feather` levels so the cut has no hard white fringe. An image with its own alpha is left as it is."""
    img = img.convert('RGBA')
    if img.getextrema()[3][0] < 255:
        return img
    lo = max(0, cutoff - feather)

    def alpha(v):
        if v >= cutoff:
            return 0
        if v <= lo:
            return 255
        return int(255 * (cutoff - v) / max(1, cutoff - lo))
    img.putalpha(min_channel(img.convert('RGB')).point(alpha))
    return img


def shadow(img, blur=10, alpha=0.85):
    a = img.split()[3]
    pad = blur * 3
    s = Image.new('RGBA', (img.width + 2 * pad, img.height + 2 * pad), (0, 0, 0, 0))
    s.paste(Image.merge('RGBA', (a.point(lambda v: 0),) * 3 + (a.point(lambda v: int(v * alpha)),)), (pad, pad))
    return s.filter(ImageFilter.GaussianBlur(blur)), pad


def recolour(mark, colour):
    """The mark's shape in one flat colour, its alpha kept (a black mark made white for a dark disc)."""
    a = mark.split()[3]
    c = rgb(colour)
    return Image.merge('RGBA', tuple(a.point(lambda v, x=x: x) for x in c) + (a,))


def badge(mark, d, disc, ring, edge, ringed=True, scale=None):
    big = d * 4  # draw big, then shrink for clean edges
    b = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(b)
    if ringed:
        draw.ellipse((0, 0, big - 1, big - 1), fill=edge + (255,))
        e = int(big * 0.035)
        draw.ellipse((e, e, big - 1 - e, big - 1 - e), fill=ring + (255,))
        e2 = int(big * 0.11)
        draw.ellipse((e2, e2, big - 1 - e2, big - 1 - e2), fill=disc + (255,))
    else:
        draw.ellipse((0, 0, big - 1, big - 1), fill=disc + (255,))
    share = scale if scale else (0.56 if ringed else 0.6)
    side = int(big * share)
    m = mark.copy()
    m.thumbnail((side, side), Image.LANCZOS)
    b.alpha_composite(m, ((big - m.width) // 2, (big - m.height) // 2))
    return b.resize((d, d), Image.LANCZOS)


def place_logo(bg, spec):
    logo = Image.open(spec['file']).convert('RGBA')
    crop = spec.get('crop')
    if crop:
        logo = logo.crop(tuple(int(v) for v in crop))
    if spec.get('cutWhite', True):
        logo = cut_white(logo, int(spec.get('cutoff', 240)), int(spec.get('feather', 30)))
    box = logo.getbbox()
    if box:
        logo = logo.crop(box)
    w = int(spec.get('width', bg.width * 0.6))
    h_max = spec.get('maxHeight')
    s = w / logo.width
    if h_max:
        s = min(s, int(h_max) / logo.height)
    logo = logo.resize((max(1, round(logo.width * s)), max(1, round(logo.height * s))), Image.LANCZOS)
    at = spec.get('at', 'top')
    margin = int(spec.get('margin', 8))
    if at == 'top':
        x, y = (bg.width - logo.width) // 2, margin
    elif at == 'bottom':
        x, y = (bg.width - logo.width) // 2, bg.height - logo.height - margin
    elif at == 'center':
        x, y = (bg.width - logo.width) // 2, (bg.height - logo.height) // 2
    else:
        x, y = int(at[0]), int(at[1])
        if spec.get('anchor') == 'center':
            x -= logo.width // 2
    if spec.get('shadow', True):
        s_img, pad = shadow(logo, int(spec.get('shadowBlur', 12)), float(spec.get('shadowAlpha', 0.9)))
        bg.alpha_composite(s_img, (x - pad + 3, y - pad + 7))
    bg.alpha_composite(logo, (x, y))
    return {'x': x, 'y': y, 'width': logo.width, 'height': logo.height}


def place_marks(bg, marks, size):
    placed = []
    for k, m in enumerate(marks):
        at = m.get('at')
        if at is None and m.get('mirror') is not None:
            other = placed[int(m['mirror'])]
            at = [bg.width - other['x'], other['y']]
        if at is None:
            raise SystemExit(f'mark {k + 1} has no "at" and no "mirror"')
        cx, cy = int(at[0]), int(at[1])
        d = int(m.get('diameter', size))
        mark = Image.open(m['file']).convert('RGBA')
        if m.get('colour'):
            mark = recolour(mark, m['colour'])
        ringed = m.get('ring') is not False
        side = rgb(m.get('ring') if isinstance(m.get('ring'), (str, list)) else m.get('side'), (255, 255, 255))
        b = badge(mark, d, rgb(m.get('disc'), (245, 240, 230)), side, rgb(m.get('edge'), (10, 10, 10)), ringed, m.get('markScale'))
        if ringed and m.get('glow', True):
            g = Image.new('RGBA', (d + 80, d + 80), (0, 0, 0, 0))
            ImageDraw.Draw(g).ellipse((30, 30, d + 50, d + 50), fill=side + (int(m.get('glowAlpha', 150)),))
            g = g.filter(ImageFilter.GaussianBlur(int(m.get('glowBlur', 14))))
            bg.alpha_composite(g, (cx - d // 2 - 40, cy - d // 2 - 40))
        s_img, pad = shadow(b, 8, 0.7)
        bg.alpha_composite(s_img, (cx - d // 2 - pad + 3, cy - d // 2 - pad + 6))
        bg.alpha_composite(b, (cx - d // 2, cy - d // 2))
        placed.append({'x': cx, 'y': cy, 'diameter': d})
    return placed


def main():
    spec = json.load(open(sys.argv[1]))
    bg = Image.open(spec['base']).convert('RGBA')
    if spec.get('size'):
        w, h = (int(v) for v in spec['size'])
        if bg.size != (w, h):
            bg = bg.resize((w, h), Image.LANCZOS)
    out = {'base': spec['base'], 'size': list(bg.size)}
    # the marks go on first and the logo last, so the logo is never covered
    if spec.get('marks'):
        out['marks'] = place_marks(bg, spec['marks'], int(spec.get('badge', 170)))
    if spec.get('logo'):
        out['logo'] = place_logo(bg, spec['logo'])
    bg.convert('RGB').save(spec['out'])
    out['out'] = spec['out']
    print(json.dumps(out))


if __name__ == '__main__':
    main()
