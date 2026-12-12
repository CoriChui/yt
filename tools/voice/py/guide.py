"""Guide readings for the voice booth: each line read by a local voice model (Kokoro-82M via mlx-audio, on this Mac), so the
owner can hear one way to say it at the pace its block needs. Draft files only: never part of the video, never a take.

    python guide.py <lines.json> <out dir> [--voice am_liam] [--pronounce pronounce.json] [--speed 1] [--no-fit]

lines.json is { "lines": [{ n, slug, text, slotStart, slotEnd }] }. Writes <out>/draft-guide-<slug>.wav (24 kHz mono; the name
is what makes yt refuse it in a final) and <out>/guides.json: { slug: {file, dur, speed, voice, key} }.
A line is read at the requested speed and, by default, again faster (up to 1.3x) to fit its block. With --no-fit it stays
at the requested speed and reports its overrun. A line whose text, speed, fitting mode, voice and pronunciations haven't
changed keeps its old reading. pronounce.json maps a written word to how the model should say it ({"Ghidra": "Geedruh"}); the owner edits it and runs this again. Prints one JSON line per reading as it goes.
"""
import hashlib
import json
import os
import re
import sys

import numpy as np

args = sys.argv[1:]
def opt(name, default=None):
    return args[args.index(name) + 1] if name in args else default

lines_file, out = args[0], args[1]
voice = opt('--voice', 'am_liam')   # the liveliest of the model's US voices (measured 2026-11-13); the booth passes config voice.booth.guideVoice
pron_file = opt('--pronounce')
base_speed = float(opt('--speed', '1'))
if not 0.5 <= base_speed <= 2:
    raise ValueError('guide speed must be between 0.5 and 2')
fit = '--no-fit' not in args
os.makedirs(out, exist_ok=True)
lines = json.load(open(lines_file))['lines']
pron = {k: v for k, v in (json.load(open(pron_file)) if pron_file and os.path.exists(pron_file) else {}).items() if not k.startswith("_")}
index_file = os.path.join(out, 'guides.json')
index = json.load(open(index_file)) if os.path.exists(index_file) else {}

def spoken(text):
    for word, say in pron.items():
        text = re.sub(rf'(?<![\w-]){re.escape(word)}(?![\w-])', say, text)
    return text

todo = []
for l in lines:
    text = spoken(l['text'])
    key = hashlib.sha1(json.dumps([text, voice, l['slotEnd'] - l['slotStart'], base_speed, fit]).encode()).hexdigest()[:12]
    have = index.get(l['slug'])
    if have and have.get('key') == key and os.path.exists(os.path.join(out, have['file'])):
        continue
    todo.append((l, text, key))

if todo:
    from mlx_audio.tts.utils import load_model
    from mlx_audio.audio_io import write
    model = load_model('mlx-community/Kokoro-82M-bf16')

    def read(text, speed):
        parts = list(model.generate(text=text, voice=voice, speed=speed, lang_code='a'))
        return np.concatenate([np.array(p.audio).reshape(-1) for p in parts]), parts[0].sample_rate

    for l, text, key in todo:
        slot = l['slotEnd'] - l['slotStart']
        audio, rate = read(text, base_speed)
        speed = base_speed
        if fit and len(audio) / rate > slot * 1.02:
            speed = round(min(1.3, base_speed * (len(audio) / rate) / slot), 3)
            audio, rate = read(text, speed)
        # trim the model's leading and trailing silence, so the reading starts on the block's first frame
        loud = np.where(np.abs(audio) > 10 ** (-40 / 20))[0]
        if len(loud):
            audio = audio[max(0, loud[0] - int(0.02 * rate)): loud[-1] + int(0.08 * rate)]
        file = f"draft-guide-{l['slug']}.wav"
        write(os.path.join(out, file), audio, rate)
        over = round(max(0, len(audio) / rate - slot), 3)
        index[l['slug']] = {'over': over, 'file': file, 'dur': round(len(audio) / rate, 3), 'speed': speed, 'voice': voice, 'key': key}
        print(json.dumps({'n': l['n'], 'dur': index[l['slug']]['dur'], 'slot': round(slot, 2), 'speed': speed, 'over': over}), flush=True)
        with open(index_file + '.part', 'w') as f:
            json.dump(index, f, indent=1)
        os.replace(index_file + '.part', index_file)
print(json.dumps({'done': True, 'made': len(todo), 'lines': len(lines)}), flush=True)
