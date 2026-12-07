// A stand-in never reaches a final: the gate refuses a standin shot on a beat and a leftover placeholder, and no waiver
// lets it through. A plain build may still carry a stand-in (a placeholder beat plays the slate).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../lib/stamp.mjs';
import { checkWaivers, applyWaivers, isNeverWaivable, RULES } from '../lib/qa-waivers.mjs';
import { withSlates } from '../build-timeline.mjs';
import { readCut } from '../lib/cut.mjs';
import { qa } from '../qa.mjs';
import { standinProblems } from '../lib/qa-standin.mjs';
import { planFrames } from '../../storyboard/lib/frames.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !ffmpegOk && 'no ffmpeg';
const ff = (args) => ffFixture(args);

function project({ shots = [], beats = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-si-'));
  const out = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'gate', title: 'Gate try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: out } }));
  if (shots.length) fs.writeFileSync(path.join(root, 'motion.json'), JSON.stringify({ shots }));
  const clip = path.join(root, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  const prev = path.join(out, 'gate', 'preview');
  fs.mkdirSync(prev, { recursive: true });
  const preview = path.join(prev, 'cut-focus.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', preview]);
  const raw = { name: 'Gate try', fps: 30, width: 320, height: 180, media: { A: clip }, beats: beats ?? [{ scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 }, { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  writeStamp(preview, cutStampOf({ raw, file, root }), { cut: file, clock: PREVIEW_CLOCK });
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  return { root, file, raw, ctx, write: (r) => fs.writeFileSync(file, JSON.stringify(r)) };
}

async function gate(p, opts = {}) {
  const was = process.env.YT_OCR_BIN;
  process.env.YT_OCR_BIN = path.join(here, 'fixtures', 'fake-ocr.mjs');
  const quiet = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return await qa(p.ctx(), { gate: true, ...opts });
  } finally {
    process.stderr.write = quiet;
    if (was === undefined) delete process.env.YT_OCR_BIN;
    else process.env.YT_OCR_BIN = was;
  }
}
const hits = (r) => r.flags.filter((f) => f.rule === 'standin-in-final');
const shot = (extra = {}) => ({ name: 's', beat: 1, composition: 'StandIn', standin: true, props: { seconds: 3, panes: 1, captions: ['a'], forWhat: 'x' }, ...extra });

test('the rule is known, in the carried-over global list, and never waivable by name or by family', () => {
  assert.ok(RULES.includes('standin-in-final'));
  for (const a of ['standin-in-final', 'standin']) {
    assert.ok(isNeverWaivable(a), a);
    assert.ok(checkWaivers([{ n: 1, label: 'x', allow: [a], why: 'ok' }]).some((x) => x.rule === 'waiver' && /cannot be waived/.test(x.evidence)), a);
  }
  const kept = applyWaivers([{ beat: 1, t: 0, rule: 'standin-in-final', severity: 'error', evidence: 'x' }], [{ n: 1, label: 'x', allow: ['standin'], why: 'ok' }]);
  assert.equal(kept.flags.length, 1);
  const src = fs.readFileSync(path.join(here, '..', 'qa.mjs'), 'utf8');
  const line = src.split('\n').find((l) => l.startsWith('const GLOBAL_RULES'));
  assert.ok(line.includes("'standin-in-final'"), 'a --changed run must not carry an old standin flag');
});

test('a final gate refuses a standin shot on a beat; a plain gate does not', { skip, timeout: 120000 }, async () => {
  const p = project({ shots: [shot()] });
  const r = await gate(p, { final: true });
  assert.equal(hits(r).length, 1);
  assert.equal(hits(r)[0].severity, 'error');
  assert.equal(hits(r)[0].beat, 1);
  assert.equal(r.ok, false);
  assert.deepEqual(hits(await gate(p)), []);
});

test('a StandIn scene with no flag, or standin: false, is still refused in a final', { skip, timeout: 120000 }, async () => {
  for (const extra of [{ standin: undefined }, { standin: false }]) {
    const p = project({ shots: [shot(extra)] });
    const r = await gate(p, { final: true });
    assert.equal(hits(r).length, 1, JSON.stringify(extra));
    assert.equal(r.ok, false);
  }
});

test('a standin shot that no beat uses is not a stand-in in the cut', { skip, timeout: 120000 }, async () => {
  const p = project({ shots: [shot({ beat: 9 })] });
  assert.deepEqual(hits(await gate(p, { final: true })), []);
});

test('a truthy standin flag that is not true is refused and still counts as a stand-in', { skip, timeout: 120000 }, async () => {
  const p = project({ shots: [shot({ standin: 'true' })] });
  const r = await gate(p, { final: true });
  assert.ok(hits(r).length >= 1);
  assert.match(hits(r).map((f) => f.evidence).join(' | '), /standin must be true or false/);
});

test('a final gate refuses a placeholder that is still in the cut; a plain gate does not', { skip, timeout: 120000 }, async () => {
  const p = project({ beats: [{ scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 }, { scene: 'S2', label: 'Later', placeholder: 3, note: 'to record' }] });
  const r = await gate(p, { final: true });
  assert.equal(hits(r).length, 1);
  assert.match(hits(r)[0].evidence, /placeholder/);
  assert.equal(r.ok, false);
  assert.deepEqual(hits(await gate(p)), []);
});

test('no waiver, by name or by family, lets a stand-in through the final gate', { skip, timeout: 120000 }, async () => {
  const p = project({ shots: [shot()] });
  for (const allow of [['standin-in-final'], ['standin']]) {
    const r = p.raw;
    r.beats[0].qa = { allow, why: 'it is fine' };
    p.write(r);
    const w = await gate(p, { final: true });
    assert.equal(hits(w).length, 1, allow.join());
    assert.ok(w.flags.some((f) => f.rule === 'waiver'));
    assert.equal(w.ok, false);
  }
});

test('a build with a stand-in shot on a placeholder beat plays the slate, never a stand-in render', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-si-slate-'));
  const motionOut = path.join(dir, 'motion');
  fs.mkdirSync(motionOut);
  fs.writeFileSync(path.join(motionOut, 's.mp4'), 'not a real render');
  const { config } = loadConfig(null);
  const raw = { name: 'c', fps: 30, width: 320, height: 180, media: {}, beats: [{ label: 'Later', placeholder: 3, note: 'to record' }] };
  const read = readCut(raw, { config });
  const { cut } = withSlates(read, path.join(dir, 'slates'), config.look ?? {});
  const files = Object.values(cut.media);
  assert.equal(files.length, 1);
  assert.ok(files[0].startsWith(path.join(dir, 'slates')), files[0]);
  assert.ok(fs.existsSync(files[0]), 'the slate was made');
  assert.ok(!Object.values(cut.media).includes(path.join(motionOut, 's.mp4')));
  assert.equal(cut.beats[0].placeholder, true);
});

test('a beat marked as a stand-in: the storyboard says why and a final refuses it; an unmarked beat is as before', () => {
  const { config } = loadConfig(null);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-si-')), 'a.mp4');
  fs.writeFileSync(file, 'x');
  config.paths = { ...config.paths, output: path.dirname(file) };
  const raw = { name: 'T', fps: 30, width: 320, height: 180, media: { A: file }, beats: [{ label: 'a', src: 'A', in: 0, dur: 2, standin: 'bot play' }, { label: 'b', src: 'A', in: 2, dur: 2 }] };
  assert.deepEqual(planFrames(raw, { config }).map((p) => [p.status, p.why]), [['standin', 'not the real shot yet: bot play'], ['final', 'real footage']]);
  const beats = [{ n: 1, i: 0, kind: 'clip' }, { n: 2, i: 1, kind: 'clip' }];
  assert.deepEqual(standinProblems({ beats, shotFor: new Map(), raw }).map((p) => p.beat.n), [1]);
});
