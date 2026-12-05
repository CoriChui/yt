# A synthetic two-pose sheet for the trace tests: per panel a body-coloured ball with an ink outline and an eye, and one arm
# (a bent ink line from the shoulder) ending in a round glove. usage: python3 make_sheet.py <out.png> <body #rrggbb>
# Prints the hint points (sheet px) as JSON: { key: { S, E, W, G } }.
import json, sys
from PIL import Image, ImageDraw

out, col = sys.argv[1], sys.argv[2]
W, H = 800, 400
im = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im)
hints = {}
for i, (dx, el, wr) in enumerate([(0, (300, 150), (340, 90)), (400, (300, 210), (350, 240))]):
    cx, cy = 160 + dx, 200
    d.ellipse((cx - 90, cy - 80, cx + 90, cy + 80), fill=col, outline='black', width=10)
    d.ellipse((cx - 30, cy - 40, cx + 10, cy - 10), fill='white', outline='black', width=5)
    d.ellipse((cx - 15, cy - 30, cx - 3, cy - 18), fill='black')
    S = (cx + 88, cy - 10); E = (el[0] + dx, el[1]); Wp = (wr[0] + dx, wr[1])
    d.line([S, E, Wp], fill='black', width=10, joint='curve')
    # the glove: a round blob past the wrist, along the forearm
    vx, vy = Wp[0] - E[0], Wp[1] - E[1]; n = (vx * vx + vy * vy) ** 0.5; G = (Wp[0] + vx / n * 14, Wp[1] + vy / n * 14)
    d.ellipse((G[0] - 16, G[1] - 16, G[0] + 16, G[1] + 16), fill='black')
    hints[str(i + 1)] = {'S': list(S), 'E': list(E), 'W': list(Wp), 'G': [round(G[0]), round(G[1])]}
im.save(out); print(json.dumps(hints))
