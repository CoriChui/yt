// The incremental final leak scan: after a clean scan only the beats whose picture changed are read again. Every beat that
// was not read and found clean, and every beat nothing vouches for, is read. Real previews of a small made-up video.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { leakFrames } from '../lib/qa-leaks.mjs';
import { picturesPath, readPictures } from '../lib/picture-id.mjs';
import { preview } from '../preview.mjs';
import { finalScanLine, qa } from '../qa.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-ocr.mjs');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const ff = (args) => ffFixture(args);
const LIST = 'timer.js timer.test.js spec.md';
const HOMEY = '/Users/somebody/private';
const opts = { skip, timeout: 240000 };

const BEATS = () => [
  { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 1.5 },
  { scene: 'S2', label: 'Two', src: 'B', in: 0, dur: 1 },
  { scene: 'S3', label: 'Three', src: 'A', in: 2, dur: 1 },
];

/** A video folder with two moving clips and a three-beat cut; make() cuts the real preview, write() changes the cut list. */
function project({ video = {}, beats = BEATS(), media = {} } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-inc-')));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'inc', title: 'Inc', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: path.join(root, 'out') }, ...video }));
  const A = path.join(root, 'a.mp4');
  const B = path.join(root, 'b.mp4');
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=4', '-pix_fmt', 'yuv420p', A]);
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=3', '-pix_fmt', 'yuv420p', B]);
  const file = path.join(root, 'cut.json');
  const write = (list, extra = {}) => fs.writeFileSync(file, JSON.stringify({ name: 'Inc', fps: 30, width: 320, height: 180, media: { A, B, ...media }, beats: list, ...extra }));
  write(beats);
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  const make = () => preview(ctx(), { useFocus: true, height: 180 }).dest;
  return { root, A, B, file, write, ctx, make, qaDir: path.join(root, 'out', 'inc', 'qa'), mp4: path.join(root, 'out', 'inc', 'preview', 'cut-focus.mp4') };
}

/** One gate run with the final scan; text is what the stand-in OCR says in every frame it is asked to read. */
async function scan(p, text = 'TIMER 10', more = {}, bin = fake) {
  fs.rmSync(path.join(p.qaDir, 'ocr-content-cache.json'), { force: true });
  const was = [process.env.YT_OCR_BIN, process.env.FAKE_OCR_TEXT];
  process.env.YT_OCR_BIN = bin;
  process.env.FAKE_OCR_TEXT = text;
  const quiet = process.stderr.write;
  process.stderr.write = () => true;
  try {
    const r = await qa(p.ctx(), { gate: true, final: true, ...more });
    return { r, fin: r.meta.finalScan, hits: r.flags.filter((f) => f.rule === 'privacy-final').map((f) => f.beat) };
  } finally {
    process.stderr.write = quiet;
    for (const [k, v] of [['YT_OCR_BIN', was[0]], ['FAKE_OCR_TEXT', was[1]]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

test('a clean scan is remembered: a second run reads no beat, and a full scan reads them all', opts, async () => {
  const p = project();
  p.make();
  const first = await scan(p);
  assert.equal(first.fin.beatsRead, 3);
  assert.equal(first.fin.beatsReused, 0);
  // the stand-in now sees a leak in whatever it is shown, so a flagged beat is a beat that was read
  const again = await scan(p, HOMEY);
  assert.deepEqual([again.fin.beatsRead, again.fin.beatsReused, again.fin.frames], [0, 3, 0]);
  const full = await scan(p, LIST, { fullScan: true });
  assert.deepEqual([full.fin.beatsRead, full.fin.beatsReused], [3, 0]);
  assert.deepEqual(full.hits, [1, 2, 3], 'every beat was read');
  // the full scan found something in every beat, so none of them is clean any more
  const after = await scan(p);
  assert.equal(after.fin.beatsRead, 3);
});

test('a beat trimmed earlier in the cut: only that beat is read, the moved beats are reused', opts, async () => {
  const p = project();
  p.make();
  await scan(p);
  const beats = BEATS();
  beats[0].dur = 1;
  p.write(beats);
  p.make();
  const r = await scan(p, LIST);
  assert.deepEqual([r.fin.beatsRead, r.fin.beatsReused], [1, 2]);
  assert.deepEqual(r.hits, [1]);
});

test('a moved beat whose in point changed, a new speed and a new order: what shows a new picture is read', opts, async () => {
  const p = project();
  p.make();
  await scan(p);
  const beats = BEATS();
  beats[2].in = 2.2;
  beats[1].speed = 2;
  p.write([beats[1], beats[0], beats[2]]);
  p.make();
  const r = await scan(p, LIST);
  assert.deepEqual(r.hits, [1, 3], 'the first beat only changed place');
});

test('a recording replaced under the same name is read again, whatever its size and time', opts, async () => {
  const p = project();
  p.make();
  await scan(p);
  ff(['-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=30:d=3', '-pix_fmt', 'yuv420p', p.B]);
  fs.utimesSync(p.B, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
  p.make();
  const r = await scan(p, LIST);
  assert.deepEqual(r.hits, [2]);
});

test('an overlay card added to a beat makes it read again', opts, async () => {
  const p = project();
  p.make();
  await scan(p);
  const card = path.join(p.root, 'card.mov');
  ff(['-f', 'lavfi', '-i', 'color=c=red@0.0:s=320x180:r=30:d=0.5,format=yuva444p10le,drawbox=x=20:y=20:w=60:h=40:color=white@1:t=fill:replace=1', '-c:v', 'prores_ks', '-profile:v', '4', card]);
  const beats = BEATS();
  beats[2].overlay = { src: 'C', at: 0.2 };
  p.write(beats, { media: { A: p.A, B: p.B, C: card } });
  p.make();
  const r = await scan(p, LIST);
  assert.deepEqual(r.hits, [3]);
});

test('a beat with a leak is read again every time, the clean ones are not', opts, async () => {
  const p = project({ beats: BEATS().slice(0, 2) });
  p.make();
  await scan(p, LIST);
  const r = await scan(p, 'TIMER 10');
  assert.deepEqual([r.fin.beatsRead, r.fin.beatsReused], [2, 0]);
  assert.deepEqual((await scan(p, LIST)).hits, [], 'now both are clean');
});

test('new leak words, scan settings, OCR languages or another OCR helper: every beat is read', opts, async () => {
  const p = project({ video: { privacy: { leakWordsFile: 'leak.txt' } } });
  fs.writeFileSync(path.join(p.root, 'leak.txt'), 'alpha\n');
  p.make();
  const read = async (...a) => (await scan(p, ...a)).fin.beatsRead;
  assert.equal(await read(), 3);
  assert.equal(await read(), 0);
  fs.writeFileSync(path.join(p.root, 'leak.txt'), 'alpha\nbeta\n');
  assert.equal(await read(), 3, 'a new leak word');
  assert.equal(await read(), 0);
  const vj = path.join(p.root, 'video.json');
  const set = (privacy) => fs.writeFileSync(vj, JSON.stringify({ ...JSON.parse(fs.readFileSync(vj, 'utf8')), privacy: { leakWordsFile: 'leak.txt', ...privacy } }));
  set({ finalScan: { listingMin: 2 } });
  assert.equal(await read(), 3, 'a scan setting');
  set({ ocrLanguages: ['ko-KR'] });
  assert.equal(await read(), 3, 'an OCR language');
  const other = path.join(p.root, 'other-ocr.mjs');
  fs.writeFileSync(other, fs.readFileSync(fake, 'utf8') + '\n// another build\n', { mode: 0o755 });
  assert.equal(await read('TIMER 10', {}, other), 3, 'another OCR helper');
  assert.equal(await read('TIMER 10', {}, other), 0);
});

test('a leak-words file that cannot be read: every beat is read and nothing is remembered', opts, async () => {
  const p = project({ video: { privacy: { leakWordsFile: 'leak.txt' } } });
  fs.writeFileSync(path.join(p.root, 'leak.txt'), 'alpha\n');
  p.make();
  await scan(p);
  fs.rmSync(path.join(p.root, 'leak.txt'));
  assert.equal((await scan(p)).fin.beatsRead, 3);
  assert.equal((await scan(p)).fin.beatsRead, 3);
});

test('an OCR that fails: a crash remembers nothing, and an unread frame is an error and its beat is read again', opts, async () => {
  const p = project({ beats: BEATS().slice(0, 2) });
  p.make();
  const crash = path.join(p.root, 'crash.mjs');
  fs.writeFileSync(crash, '#!/usr/bin/env node\nprocess.exit(3)\n', { mode: 0o755 });
  await assert.rejects(scan(p, 'x', {}, crash), /OCR helper exited with 3/);
  // a helper that cannot read any frame says so, with no box
  const blind = path.join(p.root, 'blind.mjs');
  fs.writeFileSync(blind, "#!/usr/bin/env node\nfor (const f of process.argv.slice(2)) if (f.endsWith('.jpg')) console.log(f + '\\tERROR: cannot read')\n", { mode: 0o755 });
  const r = await scan(p, 'x', {}, blind);
  assert.deepEqual(r.hits, [1, 2]);
  assert.match(r.r.flags.find((f) => f.rule === 'privacy-final').evidence, /could not be read/);
  assert.equal((await scan(p, 'x', {}, blind)).fin.beatsRead, 2);
});

test('a preview nothing vouches for is read whole: no sidecar, another file under the name, or a run that keeps no state', opts, async () => {
  const p = project({ beats: BEATS().slice(0, 2) });
  p.make();
  await scan(p, 'TIMER 10', { noState: true });
  assert.equal((await scan(p)).fin.beatsRead, 2, 'noState wrote nothing');
  assert.equal((await scan(p)).fin.beatsRead, 0);
  const side = fs.readFileSync(picturesPath(p.mp4));
  fs.rmSync(picturesPath(p.mp4));
  assert.equal((await scan(p)).fin.beatsRead, 2, 'no sidecar');
  fs.writeFileSync(picturesPath(p.mp4), side);
  assert.equal((await scan(p)).fin.beatsRead, 0, 'the sidecar is back');
  // the same length, other pictures, the old sidecar
  ff(['-y', '-f', 'lavfi', '-i', 'testsrc=s=320x180:r=30:d=2.5', '-f', 'lavfi', '-i', 'sine=d=2.5', '-pix_fmt', 'yuv420p', p.mp4]);
  const swapped = await scan(p, LIST);
  assert.deepEqual(swapped.hits, [1, 2], 'a replaced mp4');
});

test('a preview made from another cut list is read whole and nothing is remembered', opts, async () => {
  const p = project({ beats: BEATS().slice(0, 2) });
  p.make();
  await scan(p);
  // the cut list moved on, the preview did not: same lengths, another in point
  const beats = BEATS().slice(0, 2);
  beats[1].in = 1;
  p.write(beats);
  const r = await scan(p);
  assert.equal(r.fin.beatsRead, 2);
});

test('a beat that opens on the picture the beat before ended on is still read by its own first frame', opts, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-inc-still-'));
  const still = path.join(root, 'still.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:r=30:d=4', '-pix_fmt', 'yuv420p', still]);
  const p = project({ beats: [{ scene: 'S1', label: 'One', src: 'S', in: 0, dur: 1 }, { scene: 'S1', label: 'Two', src: 'S', in: 1, dur: 2 }], media: { S: still } });
  p.make();
  const r = await scan(p, LIST);
  assert.deepEqual(r.hits, [1, 2]);
  assert.ok(r.fin.frames >= 2);
});

test('frames are read per stretch: the stretches cover every frame of the file once', { skip, timeout: 60000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-inc-fr-'));
  const v = path.join(dir, 'v.mp4');
  // every frame differs, with B-frames and a sound track
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=3', '-f', 'lavfi', '-i', 'sine=d=3', '-c:v', 'libx264', '-bf', '3', '-pix_fmt', 'yuv420p', '-c:a', 'aac', v]);
  const whole = leakFrames(v, path.join(dir, 'w'), 'all');
  const cuts = [0, 17, 18, 60, null];
  const parts = cuts.slice(0, -1).map((f, i) => leakFrames(v, path.join(dir, `p${i}`), 'all', { from: f === 0 ? 0 : (f - 0.5) / 30, to: cuts[i + 1] === null ? null : (cuts[i + 1] - 0.5) / 30 }));
  assert.deepEqual(parts.map((x) => x.length), [17, 1, 42, whole.length - 60]);
  const times = parts.flat().map((f) => f.t);
  whole.forEach((f, i) => assert.ok(Math.abs(f.t - times[i]) < 0.002, `frame ${i}: ${f.t} and ${times[i]}`));
});

test('the preview says which picture each beat shows, without the burned-in label, and for which file', opts, () => {
  const p = project();
  const mp4 = p.make();
  const a = readPictures(mp4);
  assert.deepEqual(a.beats.map((b) => b.frames), [45, 30, 30]);
  assert.ok(a.beats.every((b) => /^[0-9a-f]{64}$/.test(b.picture)));
  assert.equal(new Set(a.beats.map((b) => b.picture)).size, 3);
  // another label text is another picture id: the label covers part of the frame
  const beats = BEATS();
  beats[0].dur = 1;
  beats[2].label = 'A longer name';
  p.write(beats);
  p.make();
  const b = readPictures(mp4);
  assert.notEqual(b.beats[0].picture, a.beats[0].picture);
  assert.equal(b.beats[1].picture, a.beats[1].picture, 'only moved');
  assert.notEqual(b.beats[2].picture, a.beats[2].picture);
  fs.appendFileSync(mp4, 'x');
  assert.equal(readPictures(mp4), null, 'another file than the one the sidecar was written for');
});

test('a part made before the picture ids existed has none, so its beat is always read', opts, async () => {
  const p = project({ beats: BEATS().slice(0, 2) });
  p.make();
  const parts = path.join(path.dirname(p.mp4), 'parts');
  const ids = fs.readdirSync(parts).filter((f) => f.endsWith('.picture.json'));
  assert.equal(ids.length, 2);
  fs.rmSync(path.join(parts, ids[0]));
  p.make();
  assert.equal(readPictures(p.mp4).beats.filter((b) => b.picture === null).length, 1);
  await scan(p);
  assert.deepEqual([(await scan(p)).fin.beatsRead], [1]);
});

test('the line the gate prints names the beats read and reused, and why every beat was read', () => {
  assert.equal(finalScanLine({ frames: 40, sec: 2.5, beatsRead: 1, beatsReused: 12, why: null }), '  final leak scan: 1 beat read, 12 beats reused from a clean scan (40 frames read in 2.5 s)');
  assert.match(finalScanLine({ frames: 40, sec: 2.5, beatsRead: 13, beatsReused: 0, why: 'no clean scan yet' }), /; every beat was read: no clean scan yet$/);
});

test('--full-scan without --final is refused', opts, () => {
  const p = project({ beats: BEATS().slice(0, 1) });
  const r = spawnSync(path.join(here, '..', '..', '..', 'bin', 'yt'), ['cut', 'qa', '--full-scan'], { cwd: p.root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  assert.equal(r.status, 1);
  assert.match(r.stdout + r.stderr, /--full-scan goes with --final/);
});
