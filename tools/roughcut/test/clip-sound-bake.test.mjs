// One beat's clip sound baked with the duck curve for Resolve (W9): the level, the file format, the cache, and the error
// that names the beat. Tiny generated fixtures only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { bakeClipSound } from '../lib/clip-sound.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clip-bake-')));

function meanDb(file, from, to) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+) dB/.exec(r.stderr);
  return m ? Number(m[1]) : -91;
}

const info = (file) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=sample_rate,channels,codec_name', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' }).stdout);

function clip(dir) {
  const file = path.join(dir, 'game run.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=black:s=64x64:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=1000:r=44100:d=4', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(dir, 'tmp.mp4')]);
  fs.renameSync(path.join(dir, 'tmp.mp4'), file);
  return file;
}

// full level for the first second, down 12 dB by 1.2 s, held to the end
const points = [{ t: 0, db: 0 }, { t: 1, db: 0 }, { t: 1.2, db: -12 }, { t: 3, db: -12 }];

test('a baked clip sound is 48 kHz stereo 24-bit, the beat long, at the curve\'s level', { skip, timeout: 60000 }, () => {
  const dir = tmp();
  const file = clip(dir);
  const out = path.join(dir, 'build', 'clip-sound');
  const r = bakeClipSound({ file, inSec: 0.5, durSec: 3, points, outDir: out, where: 'beat 2 at 0:02.0' });
  assert.equal(r.rendered, true);
  assert.match(path.basename(r.file), /^game run-[0-9a-f]{16}\.wav$/);
  assert.equal(path.dirname(r.file), out);
  const i = info(r.file);
  assert.deepEqual([i.streams[0].codec_name, Number(i.streams[0].sample_rate), i.streams[0].channels], ['pcm_s24le', 48000, 2]);
  assert.ok(Math.abs(Number(i.format.duration) - 3) < 0.01, `length ${i.format.duration}`);
  const before = meanDb(r.file, 0.2, 0.8);
  const under = meanDb(r.file, 1.5, 2.5);
  assert.ok(Math.abs(before - under - 12) < 0.5, `before ${before} dB, under ${under} dB`);
  assert.equal(fs.readdirSync(out).filter((f) => f.includes('.part')).length, 0);
});

test('a second bake renders nothing; a changed curve renders a new file', { skip, timeout: 60000 }, () => {
  const dir = tmp();
  const file = clip(dir);
  const outDir = path.join(dir, 'out');
  const a = bakeClipSound({ file, inSec: 0, durSec: 3, points, outDir, where: 'beat 1 at 0:00.0' });
  const t = fs.statSync(a.file).mtimeMs;
  const b = bakeClipSound({ file, inSec: 0, durSec: 3, points, outDir, where: 'beat 1 at 0:00.0' });
  assert.deepEqual([b.file, b.rendered, fs.statSync(b.file).mtimeMs], [a.file, false, t]);
  const c = bakeClipSound({ file, inSec: 0, durSec: 3, points: points.map((p) => ({ ...p, t: p.t === 0 ? 0 : p.t + 0.1 })), outDir, where: 'beat 1 at 0:00.0' });
  assert.notEqual(c.file, a.file);
  assert.equal(c.rendered, true);
  const d = bakeClipSound({ file, inSec: 0.2, durSec: 3, points, outDir, where: 'beat 1 at 0:00.0' });
  assert.notEqual(d.file, a.file, 'another in-point is another file');
});

test('a source ffmpeg cannot read is an error naming the beat and its timeline time', { skip }, () => {
  const dir = tmp();
  const bad = path.join(dir, 'bad.mp4');
  fs.writeFileSync(bad, 'not a video');
  assert.throws(() => bakeClipSound({ file: bad, inSec: 0, durSec: 1, points, outDir: path.join(dir, 'o'), where: 'beat 3 "X" at 0:04.0' }), /^Error: beat 3 "X" at 0:04\.0: its clip sound could not be read: /);
});
