// The fourth beat's gain and fade send the preview through the sound mix, the path a voiced cut takes.
// A change to one beat costs about that beat (docs/explanation/incremental-builds.md): yt cut preview re-encodes only the
// parts whose own picture or sound changed, joins the rest by stream copy, and the result is the same as a full rebuild.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { preview } from '../preview.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const opts = { skip, timeout: 240000 };

const BEATS = () => [
  { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 1.5 },
  { scene: 'S2', label: 'Two', src: 'B', in: 0, dur: 1 },
  { scene: 'S3', label: 'Three', src: 'A', in: 2, dur: 1 },
  { scene: 'S4', label: 'Four', src: 'B', in: 1, dur: 1.2, gain: -3, fadeOut: 0.3 },
];

function project() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-pinc-')));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'pinc', title: 'Pinc', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(root, 'out') } }));
  const A = path.join(root, 'a.mp4');
  const B = path.join(root, 'b.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-pix_fmt', 'yuv420p', '-shortest', A]);
  ffFixture(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=3', '-f', 'lavfi', '-i', 'sine=f=220:d=3', '-pix_fmt', 'yuv420p', '-shortest', B]);
  const file = path.join(root, 'cut.json');
  const write = (beats) => fs.writeFileSync(file, JSON.stringify({ name: 'Pinc', fps: 30, width: 320, height: 180, media: { A, B }, beats }));
  write(BEATS());
  const parts = path.join(root, 'out', 'pinc', 'preview', 'parts');
  // every ffmpeg call goes through, and the part encodes are counted
  const make = (out = null) => {
    const encoded = [];
    const run = (args) => {
      const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr}`);
      if (path.dirname(args.at(-1)) === parts && /^[0-9a-f]{16}\.mov$/.test(path.basename(args.at(-1)))) encoded.push(args.at(-1));
    };
    const ctx = { root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) };
    return { ...preview(ctx, { useFocus: true, height: 180, out, run }), encoded };
  };
  return { root, write, make, parts };
}

const videoHashes = (f) => spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-f', 'framemd5', '-'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l && !l.startsWith('#'));

function pcm(f) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:a', '-f', 's16le', '-ac', '2', '-ar', '48000', '-'], { maxBuffer: 1 << 28 });
  return new Int16Array(r.stdout.buffer, r.stdout.byteOffset, r.stdout.length / 2);
}

/** The largest sample difference of two files' sound, in dB below full scale (-Infinity when they are the same). */
function audioDiffDb(a, b) {
  const x = pcm(a);
  const y = pcm(b);
  assert.ok(Math.abs(x.length - y.length) <= 2 * 1024, `sound lengths differ: ${x.length} against ${y.length} samples`);
  let max = 0;
  for (let i = 0; i < Math.min(x.length, y.length); i++) max = Math.max(max, Math.abs(x[i] - y[i]));
  return max === 0 ? -Infinity : 20 * Math.log10(max / 32768);
}

test('a beat trimmed early in the cut re-encodes only its own part, not every beat after it', opts, () => {
  const p = project();
  assert.equal(p.make().encoded.length, 4);
  const beats = BEATS();
  beats[0].dur = 1.1;
  p.write(beats);
  const again = p.make();
  assert.equal(again.encoded.length, 1, 'the later beats only moved; their pictures are the same');
  // nothing changed: no part is encoded at all
  assert.equal(p.make().encoded.length, 0);
});

test('a beat added at the start re-encodes only the new beat', opts, () => {
  const p = project();
  p.make();
  p.write([{ scene: 'S0', label: 'Zero', src: 'B', in: 2, dur: 0.6 }, ...BEATS()]);
  assert.equal(p.make().encoded.length, 1);
});

test('the incremental preview is the same as a full rebuild: every frame, and the sound within -60 dB', opts, () => {
  const p = project();
  p.make();
  const beats = BEATS();
  beats[0].dur = 1.1;
  beats[2].label = 'Three, new';
  p.write(beats);
  const inc = p.make().dest;
  fs.rmSync(p.parts, { recursive: true, force: true });
  const full = p.make(path.join(p.root, 'full.mp4')).dest;
  const [hi, hf] = [videoHashes(inc), videoHashes(full)];
  assert.equal(hi.length, hf.length);
  assert.deepEqual(hi, hf);
  assert.ok(audioDiffDb(inc, full) <= -60);
});

test('the preview is assembled from the parts in one pass: no joined copy of the whole picture is written', opts, () => {
  const p = project();
  p.make();
  assert.equal(fs.existsSync(path.join(p.parts, 'joined.mov')), false);
});

test("each beat's timeline time and number ride in a subtitle track, not in the part's picture", opts, () => {
  const p = project();
  const { dest } = p.make();
  const subs = spawnSync('ffmpeg', ['-v', 'error', '-i', dest, '-map', '0:s:0', '-f', 'srt', '-'], { encoding: 'utf8' }).stdout;
  assert.match(subs, /beat 1 at 0:00\.0 {2}S1 One/);
  assert.match(subs, /beat 2 at 0:01\.5 {2}S2 Two/);
  assert.match(subs, /00:00:01,500 --> 00:00:02,500/);
});

test('the preview counts parts rebuilt and reused, and full rebuilds every part', opts, () => {
  const p = project();
  assert.deepEqual(p.make().parts, { rebuilt: 4, reused: 0 });
  const beats = BEATS();
  beats[0].dur = 1.1;
  p.write(beats);
  assert.deepEqual(p.make().parts, { rebuilt: 1, reused: 3 });
  assert.deepEqual(p.make().parts, { rebuilt: 0, reused: 4 });
  const ctx = { root: p.root, config: loadConfig(p.root).config, file: path.join(p.root, 'cut.json'), raw: JSON.parse(fs.readFileSync(path.join(p.root, 'cut.json'), 'utf8')) };
  const r = preview(ctx, { useFocus: true, height: 180, full: true });
  assert.deepEqual(r.parts, { rebuilt: 4, reused: 0 });
});
