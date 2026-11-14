"""Tempo, pace and intonation lift for a reading, one piece at a time, with Praat (through parselmouth).

    python shape.py <plan.json> <in.wav> <out.wav>

plan.json is made by lib/shape.mjs: { lift, pieces: [{ index, start, end, limit, lines: [{ n, a, b, speed }], points }] }.
A piece is audio laid down whole (a run of lines read in one take is one piece). For each piece Praat's Manipulation object
re-synthesizes it by pitch-synchronous overlap-add, so the pitch and the voice stay as they are:
  - speed: the duration tier is `points` ([seconds into the piece, relative duration = 1 / speed]), flat over each line;
  - lift: each line's own pitch movement is widened around its own average pitch, in semitones, by `lift` (1 is off).
Only the piece's own region [start, limit) is written: a piece that got longer takes the silence after it, never past
`limit`, which stops short of the next piece; one that got shorter leaves the rest of its old place silent. Every sample
outside the regions is copied unchanged. The pitch range comes from the speaker's own median. Never Rubber Band.
Prints one JSON line: { shaped: [piece index], skipped: [{ piece, why }], pitch_range_hz: [lo, hi] }.
"""
import json
import struct
import sys

import numpy as np
import parselmouth
from parselmouth.praat import call

plan = json.load(open(sys.argv[1]))
src, out = sys.argv[2], sys.argv[3]
lift = float(plan['lift'])
snd = parselmouth.Sound(src)
if snd.n_channels > 1:
    snd = snd.convert_to_mono()
rate = int(snd.sampling_frequency)
x = snd.values[0].copy()
y_all = x.copy()

# the pitch tracker's range comes from the speaker's own voice (a floor too close to a deep voice loses track and the
# resynthesis wobbles): a wide first pass finds the median, then 0.65x to 2.8x of it
hz = snd.to_pitch(time_step=0.02, pitch_floor=50, pitch_ceiling=500).selected_array['frequency']
med = float(np.median(hz[hz > 0])) if np.any(hz > 0) else 120.0
lo, hi = max(40.0, 0.65 * med), min(600.0, 2.8 * med)

shaped, skipped = [], []
for p in plan['pieces']:
    i0 = int(round(p['start'] * rate))
    i1 = min(len(x), int(round(p['end'] * rate)))
    lim = min(len(x), int(round(p['limit'] * rate)))
    if i1 - i0 < rate * 0.3:
        skipped.append({'piece': p['index'], 'why': 'shorter than 0.3 s'})
        continue
    part = parselmouth.Sound(x[i0:i1], sampling_frequency=rate)
    man = call(part, 'To Manipulation', 0.01, lo, hi)
    tier = call(man, 'Extract pitch tier')
    if call(tier, 'Get number of points') < 5:
        skipped.append({'piece': p['index'], 'why': 'too little pitch to follow'})
        continue
    if lift != 1.0:
        whole = call(tier, 'Get mean (points)', 0, 0)
        means = []
        for l in p['lines']:
            try:
                m = call(tier, 'Get mean (points)', l['a'], l['b'])
            except Exception:
                m = whole
            means.append(m if np.isfinite(m) and m > 0 else whole)
        # each line widens around its own average; the change from one line to the next is at the middle of the gap
        expr = ''
        for k, (l, m) in enumerate(zip(p['lines'], means)):
            f = f'{m} * 2 ^ ((12 * log2(self / {m})) * {lift} / 12)'
            if k + 1 < len(p['lines']):
                cut = (l['b'] + p['lines'][k + 1]['a']) / 2
                expr += f'if x < {cut} then {f} else '
            else:
                expr += f + ' fi' * k
        call(tier, 'Formula', expr)
        call([tier, man], 'Replace pitch tier')
    moved = any(abs(d - 1.0) > 1e-9 for _, d in p['points'])
    if moved:
        dur = call(man, 'Extract duration tier')
        for t, d in p['points']:
            call(dur, 'Add point', t, d)
        call([dur, man], 'Replace duration tier')
    y = call(man, 'Get resynthesis (overlap-add)').values[0]
    if moved:
        n = min(len(y), lim - i0)
        f = min(n // 2, int(0.01 * rate))
        seg = y[:n].copy()
        if f:   # 10 ms crossfades: in from the untouched start, out to silence
            seg[:f] = x[i0:i0 + f] * np.linspace(1, 0, f) + seg[:f] * np.linspace(0, 1, f)
            seg[-f:] *= np.linspace(1, 0, f)
        y_all[i0:lim] = 0
        y_all[i0:i0 + n] = seg
    else:
        n = min(len(y), i1 - i0)
        f = min(n // 2, int(0.01 * rate))
        ramp = np.ones(n)
        if f:
            ramp[:f] = np.linspace(0, 1, f)
            ramp[-f:] = np.linspace(1, 0, f)
        y_all[i0:i0 + n] = x[i0:i0 + n] * (1 - ramp) + y[:n] * ramp
    shaped.append(p['index'])

# a 24-bit WAV (Praat's own WAV writer is 16-bit)
q = np.clip(np.round(y_all * 8388607), -8388608, 8388607).astype('<i4').view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
with open(out, 'wb') as fh:
    fh.write(b'RIFF' + struct.pack('<I', 36 + len(q)) + b'WAVEfmt ' + struct.pack('<IHHIIHH', 16, 1, 1, rate, rate * 3, 3, 24) + b'data' + struct.pack('<I', len(q)) + q)
print(json.dumps({'shaped': shaped, 'skipped': skipped, 'pitch_range_hz': [round(lo), round(hi)]}))
