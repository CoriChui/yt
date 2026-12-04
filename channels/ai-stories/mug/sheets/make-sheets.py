"""Builds the Mug's expressions and moves sheets from mug-canonical.svg (owner-approved 2026-12-03).

Every panel is the canonical drawing with only the parts its pose needs swapped or moved, so the sheets stay on-model.
Run: python3 -I make-sheets.py   (writes expressions.svg and moves.svg next to this file; render with rsvg-convert)
"""
import math
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = (HERE.parent / 'mug-canonical.svg').read_text()

INK, PAPER, GREY, MUG, COFFEE, SUIT, SHOE, SKIN = '#212121', '#FAF3EA', '#A7A198', '#F7E1C7', '#3E332A', '#525B65', '#3A393A', '#F4D0AE'
FILTER = re.search(r'<defs>.*?</defs>', SRC, re.S).group(0)


def group(gid):
    m = re.search(rf'  <g id="{gid}".*?\n  </g>|  <g id="{gid}"[^\n]*</g>', SRC, re.S)
    return m.group(0)


G = {g: group(g) for g in ['legs', 'shoes', 'torso', 'arm-l', 'arm-r', 'head', 'hair', 'eye-l', 'eye-r', 'pupil-l', 'pupil-r',
                           'brow-l', 'brow-r', 'mug-up', 'hand-l', 'hand-r', 'steam-1']}
# the canonical mouth is part of the head group; panels draw their own
G['head'] = G['head'].replace('    <path d="M209 374 L245 374" fill="none"/>\n', '')

# eyes: circle centre and radius of the canonical half-moons (lid at 280, chord 151..217)
EYE = {'l': (184, 271.8), 'r': (266, 271.8)}
R = 34


def eye(side, lid, pupil, pr=7):
    cx, cy = EYE[side]
    if lid is None:  # wide open: a full circle
        return (f'<g><circle cx="{cx}" cy="{cy + 6}" r="30" fill="{PAPER}"/>'
                f'<circle cx="{cx + pupil[0]}" cy="{cy + 6 + pupil[1]}" r="{pr}" fill="{INK}"/></g>')
    if lid == 'closed':
        return f'<path d="M{cx - 30} {cy + 16} Q{cx} {cy + 32} {cx + 30} {cy + 16}" fill="none"/>'
    dy = lid - cy
    dx = math.sqrt(max(0, R * R - dy * dy))
    big = 1 if lid < cy else 0
    px, py = cx + pupil[0], max(lid + pr + 1, cy + 18 + pupil[1])
    return (f'<g><path d="M{cx - dx:.1f} {lid} A{R} {R} 0 {big} 0 {cx + dx:.1f} {lid} Z" fill="{PAPER}"/>'
            f'<circle cx="{px}" cy="{py}" r="{pr}" fill="{INK}"/><path d="M{cx - dx:.1f} {lid} L{cx + dx:.1f} {lid}"/></g>')


def brows(l, r):
    return f'<path d="{l}" stroke-width="12" fill="none"/><path d="{r}" stroke-width="12" fill="none"/>'


# the six expressions: lids, pupils (offset from the default under the lid), brows, the mouth for when the face shows, marks
EXPR = {
    'deadpan': dict(lid=(280, 280), pupil=((6, 0), (6, 0)), brows=('M150 252 Q182 244 214 250', 'M238 250 Q272 244 304 248'),
                    mouth='<path d="M209 374 L245 374" fill="none"/>', marks=''),
    'sceptical': dict(lid=(286, 274), pupil=((14, 0), (14, 0)), brows=('M150 260 Q182 256 214 260', 'M238 240 Q270 220 304 234'),
                      mouth='<path d="M212 377 Q232 374 248 366" fill="none"/>', marks=''),
    'worried': dict(lid=(276, 276), pupil=((0, -2), (0, -2)), brows=('M150 256 Q180 248 212 238', 'M240 238 Q272 248 304 256'),
                    mouth='<path d="M210 377 Q218 369 227 376 Q236 383 244 374" fill="none"/>',
                    marks=f'<path d="M306 258 Q318 276 312 286 Q302 290 300 280 Q299 272 306 258 Z" fill="{PAPER}" stroke-width="4"/>'),
    'shocked': dict(lid=(None, None), pupil=((0, 0), (0, 0)), pr=4, brows=('M152 222 Q182 206 212 220', 'M240 220 Q270 206 300 222'),
                    mouth=f'<ellipse cx="227" cy="380" rx="9" ry="12" fill="{INK}"/>',
                    marks='<path d="M352 118 L366 98 M372 136 L392 124 M380 162 L402 160" fill="none" stroke-width="6"/>', mugDrop=26),
    'smug': dict(lid=(287, 287), pupil=((8, 0), (8, 0)), brows=('M150 254 Q182 248 214 252', 'M238 246 Q272 234 304 240'),
                 mouth='<path d="M208 370 Q230 384 250 366" fill="none"/>', marks=''),
    'exhausted': dict(lid=(293, 293), pupil=((2, 4), (2, 4)), brows=('M148 262 Q178 248 212 250', 'M240 250 Q274 248 306 262'),
                      mouth=f'<path d="M212 372 Q227 365 242 372 Q227 388 212 372 Z" fill="{INK}"/>',
                      marks=f'<path d="M160 312 Q184 322 208 312 M242 312 Q266 322 290 312" fill="none" stroke="{GREY}" stroke-width="6"/>'),
}

PUFF = (f'<path d="M398 350 q-4 -20 16 -22 q6 -16 24 -8 q18 -6 22 12 q16 6 6 22 q-6 14 -24 8 q-14 10 -28 0 q-20 2 -16 -12 Z" '
        f'fill="{PAPER}" stroke-width="5"/>')


def mug_lowered(dy=0):
    """The mug at chest height, seen slightly from above so the coffee shows (expressions sheet, lower row)."""
    t = 470 + dy
    return (f'<g id="mug-lowered" fill="{MUG}">'
            f'<path d="M336 {t + 30} C392 {t + 26} 394 {t + 130} 326 {t + 134} L328 {t + 110} C366 {t + 106} 366 {t + 54} 334 {t + 52} Z"/>'
            f'<path d="M115 {t} A112 22 0 0 0 339 {t} L326 {t + 160} Q324 {t + 180} 302 {t + 180} L152 {t + 180} Q130 {t + 180} 128 {t + 160} Z"/>'
            f'<ellipse cx="227" cy="{t}" rx="112" ry="22"/>'
            f'<ellipse cx="227" cy="{t + 3}" rx="96" ry="14" fill="{COFFEE}"/></g>')


def shift(svg, dx, dy):
    return f'<g transform="translate({dx} {dy})">{svg}</g>'


def arm(side, shoulder, elbow, hand):
    d = f'M{shoulder[0]} {shoulder[1]} Q{elbow[0]} {elbow[1]} {hand[0]} {hand[1]}'
    return (f'<g fill="none"><path d="{d}" stroke="{INK}" stroke-width="56"/>'
            f'<path d="{d}" stroke="{SUIT}" stroke-width="46"/></g>')


LOW_STEAM = ('<g fill="none"><path d="M318 462 C306 436 334 424 326 400 C320 384 308 378 316 360" stroke="#212121" stroke-width="18"/>'
             '<path d="M318 462 C306 436 334 424 326 400 C320 384 308 378 316 360" stroke="#F7E1C7" stroke-width="10"/></g>')
ARMS_UP = G['arm-l'] + G['arm-r']
ARMS_LOW = arm('l', (92, 424), (48, 610), (132, 628)) + arm('r', (362, 424), (406, 610), (322, 628))
HANDS_UP = G['hand-l'] + G['hand-r']
HANDS_LOW = shift(G['hand-l'], 12, 150) + shift(G['hand-r'], -12, 150)


def figure(name, *, lowered=False, body=True, lift_head=0, shoulders='', arms=None, legs=None, mug=None, extra='', eyes=None,
           brow=None, steam=True):
    e = EXPR[name]
    lids, pups = e['lid'], e['pupil']
    pr = e.get('pr', 7)
    face_eyes = eyes or (eye('l', lids[0], pups[0], pr) + eye('r', lids[1], pups[1], pr))
    face_brows = brows(*(brow or e['brows']))
    head = G['head'] + G['hair'] + face_eyes + face_brows + e['marks']
    mouth = e['mouth'] if lowered else ''
    drop = e.get('mugDrop', 0)
    if mug is None:
        mug = (mug_lowered() + HANDS_LOW) if lowered else shift(G['mug-up'] + HANDS_UP, 0, drop)
    a = arms if arms is not None else (ARMS_LOW if lowered else ARMS_UP)
    parts = []
    if body:
        parts += [legs if legs is not None else G['legs'] + G['shoes'], G['torso']]
    parts += [a, shift(head.replace('<g id="head" fill="#F4D0AE">', f'<g id="head" fill="{SKIN}">') + mouth, 0, lift_head), shoulders, mug]
    if steam:
        parts.append(G['steam-1'] if not lowered else LOW_STEAM)
    parts.append(extra)
    return f'<g filter="url(#mug-rough)" stroke="{INK}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">{"".join(parts)}</g>'


def sheet(panels, cols, box, path):
    """panels: list of figure svgs; box: (x, y, w, h) of the canonical area each panel shows."""
    x, y, w, h = box
    rows = math.ceil(len(panels) / cols)
    cells = []
    for i, p in enumerate(panels):
        cx, cy = (i % cols) * w, (i // cols) * h
        cells.append(f'<svg x="{cx}" y="{cy}" width="{w}" height="{h}" viewBox="{x} {y} {w} {h}">{p}</svg>')
    W, H = cols * w, rows * h
    out = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W * 2}" height="{H * 2}" viewBox="0 0 {W} {H}">\n'
           f'<!-- generated by make-sheets.py from mug-canonical.svg -->\n{FILTER}\n<rect width="{W}" height="{H}" fill="{PAPER}"/>\n'
           + '\n'.join(cells) + '\n</svg>\n')
    path.write_text(out)


# --- expressions: two rows of six, head and shoulders; top row mug up, bottom row mug lowered
ORDER = ['deadpan', 'sceptical', 'worried', 'shocked', 'smug', 'exhausted']
up = [figure(n, extra=PUFF if n == 'exhausted' else '') for n in ORDER]
low = [figure(n, lowered=True, extra=PUFF if n == 'exhausted' else '') for n in ORDER]
sheet(up + low, 6, (0, 30, 480, 650), HERE / 'expressions.svg')


# --- moves: sip, lowered, shrug, sigh; walk contact, passing, other contact
def leg(hip, knee, foot, front=True):
    d = f'M{hip[0]} {hip[1]} Q{knee[0]} {knee[1]} {foot[0]} {foot[1] - 40}'
    fx, fy = foot
    shoe = (f'<path d="M{fx - 70} {fy} Q{fx - 78} {fy - 34} {fx - 30} {fy - 42} L{fx + 50} {fy - 42} Q{fx + 66} {fy - 22} {fx + 60} {fy} Z" '
            f'fill="{SHOE}"/>')
    cuff = f'<circle cx="{foot[0]}" cy="{foot[1] - 46}" r="1" fill="none"/>'
    return (f'<g fill="none"><path d="{d}" stroke="{INK}" stroke-width="100"/><path d="{d}" stroke="{SUIT}" stroke-width="90"/></g>'
            + shoe + cuff)


def walk(l, r, back_first='l'):
    hips = {'l': (170, 720), 'r': (284, 720)}
    legs = {'l': leg(hips['l'], *l), 'r': leg(hips['r'], *r)}
    order = ['l', 'r'] if back_first == 'l' else ['r', 'l']
    return f'<path d="M112 690 L342 690 L342 780 L112 780 Z" fill="{SUIT}"/>' + legs[order[0]] + legs[order[1]]


SIP_EYES = eye('l', 'closed', (0, 0)) + eye('r', 'closed', (0, 0))
SIP_MUG = shift(G['mug-up'] + f'<ellipse cx="227" cy="540" rx="96" ry="16" fill="{GREY}"/>' + HANDS_UP, 0, -18)
SHRUG_ARMS = arm('l', (84, 392), (-40, 560), (122, 478)) + arm('r', (370, 392), (494, 560), (332, 478))
SHRUG_LINES = '<path d="M40 380 L20 368 M44 404 L18 404 M414 380 L434 368 M410 404 L436 404" fill="none" stroke-width="6"/>'
SIGH_ARMS = arm('l', (94, 434), (0, 640), (122, 478)) + arm('r', (360, 434), (454, 640), (332, 478))
moves = [
    figure('deadpan', eyes=SIP_EYES, mug=SIP_MUG, brow=('M150 254 Q182 248 214 252', 'M238 252 Q272 248 304 254')),
    figure('deadpan', lowered=True),
    figure('deadpan', lift_head=16, arms=SHRUG_ARMS, extra=SHRUG_LINES,
           brow=('M150 238 Q182 226 214 236', 'M238 236 Q272 226 304 238')),
    figure('exhausted', arms=SIGH_ARMS, extra=PUFF),
    figure('deadpan', legs=walk(((150, 850), (120, 975)), ((310, 850), (360, 975)))),
    figure('deadpan', legs=walk(((190, 850), (196, 975)), ((330, 850), (318, 935)))),
    figure('deadpan', legs=walk(((150, 850), (120, 975)), ((310, 850), (360, 975)), back_first='r')),
]
for i in (4, 5, 6):  # the body bobs: up on passing
    if i == 5:
        moves[i] = shift(moves[i], 0, -10)
sheet(moves, 4, (-30, 20, 520, 980), HERE / 'moves.svg')
print('wrote', HERE / 'expressions.svg', HERE / 'moves.svg')
