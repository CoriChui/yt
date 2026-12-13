#!/usr/bin/env python3
"""Make a contact sheet of aligned reference and render frames, without modifying inputs."""
import io
import json
import math
import os
import subprocess
import sys

from PIL import Image, ImageDraw, ImageOps


def command(args):
    p = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if p.returncode:
        raise ValueError(p.stderr.decode('utf-8', 'replace').strip().split('\n')[-1] or 'media command failed')
    return p.stdout


def duration(file):
    data = json.loads(command(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file]))
    try:
        value = float(data['format']['duration'])
        if not math.isfinite(value) or value <= 0:
            raise ValueError()
        return value
    except (KeyError, ValueError, TypeError):
        raise ValueError('could not read a finite video duration') from None


def frame(file, time):
    data = command(['ffmpeg', '-v', 'error', '-threads', '1', '-ss', str(time), '-i', file,
                    '-frames:v', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'])
    if not data:
        raise ValueError('could not read a frame at the requested time')
    with Image.open(io.BytesIO(data)) as im:
        return ImageOps.contain(im.convert('RGB'), (480, 270))


def main(o):
    remaining = min(duration(o['reference']) - o['refStart'], duration(o['render']) - o['renderStart'])
    if remaining <= 0:
        raise ValueError('a start is at or beyond its video duration')
    length = o['duration'] if o['duration'] is not None else remaining
    if length > remaining + 1e-6:
        raise ValueError('the requested duration exceeds one of the videos')
    # Sample inside each equal segment, avoiding an EOF seek or a misleading frozen last frame.
    count = o['samples']
    rows = []
    for i in range(count):
        offset = length * (i + 0.5) / count
        rows.append((offset, frame(o['reference'], o['refStart'] + offset),
                     frame(o['render'], o['renderStart'] + offset)))
    sheet = Image.new('RGB', (980, 32 + 300 * count), '#151515')
    draw = ImageDraw.Draw(sheet)
    draw.text((12, 9), 'REFERENCE', fill='white')
    draw.text((502, 9), 'RENDER', fill='white')
    for i, (offset, left, right) in enumerate(rows):
        y = 32 + i * 300
        draw.text((12, y), f'+{offset:.2f} s', fill='white')
        for x, img in ((0, left), (490, right)):
            sheet.paste(img, (x + (490 - img.width) // 2, y + 24 + (270 - img.height) // 2))
    # Exclusive create, including when the output appeared during the frame extraction.
    try:
        with open(o['out'], 'xb') as out:
            sheet.save(out, format='PNG')
    except FileExistsError:
        raise ValueError(f"output already exists: {o['out']}") from None
    print(f"{count} aligned frame pairs over {length:.2f} s; sheet: {o['out']}")


if __name__ == '__main__':
    try:
        main(json.loads(sys.argv[1]))
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        print(str(exc), file=sys.stderr)
        sys.exit(1)
