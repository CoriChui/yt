// The final leak scan and the props check through the QA gate, on a small made-up video with a stand-in OCR helper.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { runtimeName } from '../../core/lib/foundation.mjs';
import { ocrStats } from '../lib/ocr.mjs';
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from '../lib/stamp.mjs';
import { qa } from '../qa.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-ocr.mjs');
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !ffmpegOk && 'no ffmpeg';

const ff = (args) => ffFixture(args);

/**
 * A video folder with a two-beat cut (3 s each), the clip and a preview of both beats. The second half of
 * the preview is `loud` dB louder than the first when given. extra: more of video.json.
 */
function project({ video = {}, cut = {}, beats = null, loud = 0, motion = null, size = '320x180' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-gate-'));
  const out = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'gate', title: 'Gate try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: out }, ...video }));
  const clip = path.join(root, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', `mandelbrot=s=${size}:r=30,trim=duration=6`, '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  // a plain card, for the beats that stand for a motion graphic
  const card = path.join(root, 'card.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', card]);
  const prev = path.join(out, 'gate', 'preview');
  fs.mkdirSync(prev, { recursive: true });
  ff(['-f', 'lavfi', '-i', `mandelbrot=s=${size}:r=30,trim=duration=6`, '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3',
    '-filter_complex', `[1:a]volume=-30dB[a];[2:a]volume=${-30 + loud}dB[b];[a][b]concat=n=2:v=0:a=1[o]`, '-map', '0:v', '-map', '[o]', '-pix_fmt', 'yuv420p', path.join(prev, 'cut-focus.mp4')]);
  const raw = {
    name: 'Gate try', fps: 30, width: 320, height: 180, media: { A: clip, G: card },
    beats: beats ?? [
      { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
      { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 },
    ],
    ...cut,
  };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  if (motion) fs.writeFileSync(path.join(root, 'motion.json'), JSON.stringify(motion));
  // the preview as yt cut preview leaves it: stamped with the cut list it was made from
  writeStamp(path.join(prev, 'cut-focus.mp4'), cutStampOf({ raw, file, root }), { cut: file, clock: PREVIEW_CLOCK });
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  return { root, out: path.join(out, 'gate'), clip, file, raw, ctx, write: (r) => fs.writeFileSync(file, JSON.stringify(r)) };
}

async function gate(p, opts = {}, ocr = 'TIMER 10') {
  // the stand-in OCR says something new each call, so the read text from the last call is dropped
  fs.rmSync(path.join(p.out, 'qa', 'ocr-content-cache.json'), { force: true });
  const was = [process.env.YT_OCR_BIN, process.env.FAKE_OCR_TEXT];
  process.env.YT_OCR_BIN = fake;
  process.env.FAKE_OCR_TEXT = ocr;
  const quiet = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return await qa(p.ctx(), { gate: true, ...opts });
  } finally {
    process.stderr.write = quiet;
    for (const [k, v] of [['YT_OCR_BIN', was[0]], ['FAKE_OCR_TEXT', was[1]]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}

const errors = (r) => r.flags.filter((f) => f.severity === 'error');
const final = (r, kind) => r.flags.filter((f) => f.rule === 'privacy-final' && (!kind || f.evidence.startsWith(kind)));
const MODEL = loadConfig(null).config.privacy.blurWords[0];
const TOP = '0.3,0.01,0.2,0.03';
const LISTING = 'timer.js timer.test.js spec.md';

test('the final scan reads every frame and flags a file listing, with the beat, the timeline time and no private text', { skip, timeout: 120000 }, async () => {
  const p = project();
  const off = await gate(p, {}, LISTING);
  assert.deepEqual(off.flags.filter((f) => f.rule === 'privacy-final'), [], 'a normal gate does not run the final scan');
  const r = await gate(p, { final: true }, LISTING);
  const hits = final(r, 'file listing');
  assert.deepEqual(hits.map((f) => f.beat), [1, 2]);
  assert.equal(hits[0].severity, 'error');
  assert.match(hits[0].where, /beat 1 .* at 0:0/);
  assert.match(hits[0].evidence, /^file listing on screen at x 10%, y 10%, 3 file names, \d+ frames? from [\d.]+ to [\d.]+ s into the preview \(final scan of \d+ frames\)$/);
  assert.ok(!hits[0].evidence.includes('timer.js'), 'the listing itself is not in the message');
  assert.equal(r.ok, false);
  assert.ok(r.meta.finalScan.frames > 10);
});

test('a model name on screen passes the final scan (owner, 2026-11-23: "drop it")', { skip, timeout: 120000 }, async () => {
  const r = await gate(project(), { final: true }, `status ${MODEL} ok`);
  assert.deepEqual(r.flags.filter((f) => f.rule.startsWith('privacy')), []);
  assert.equal(r.ok, true);
});

test('the final scan reads a portrait preview: a private word on the vertical picture is flagged on its beat', { skip, timeout: 120000 }, async () => {
  const p = project({ size: '180x320', cut: { width: 1080, height: 1920 }, beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, frame: { mode: 'follow' }, fx: { target: 'status' } },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, frame: { mode: 'crop', crop: [0, 0, 180, 320] } },
  ] });
  const r = await gate(p, { final: true }, LISTING);
  const hits = final(r, 'file listing');
  assert.deepEqual(hits.map((f) => f.beat), [1, 2]);
  assert.equal(hits[0].severity, 'error');
  assert.equal(r.ok, false);
});

test('the final scan finds a title bar in footage, a clean frame passes, and a waiver cannot let a hit through', { skip, timeout: 120000 }, async () => {
  const p = project();
  const bar = await gate(p, { final: true }, 'Ghostty', );
  assert.deepEqual(final(bar, 'title bar').length, 0, 'the stand-in box sits low: the same word in the body is fine');
  process.env.FAKE_OCR_BOX = TOP;
  try {
    const top = await gate(p, { final: true }, 'Ghostty');
    assert.deepEqual(final(top, 'title bar').map((f) => f.beat), [1, 2]);
    assert.ok(!top.flags.some((f) => f.rule === 'privacy-final' && f.evidence.includes('Ghostty')));
    p.raw.beats[0].qa = { allow: ['privacy-final'], why: 'it is fine' };
    p.write(p.raw);
    const w = await gate(p, { final: true }, 'Ghostty');
    assert.ok(w.flags.some((f) => f.rule === 'waiver' && /cannot be waived/.test(f.evidence)));
    assert.ok(final(w, 'title bar').some((f) => f.beat === 1));
  } finally {
    delete process.env.FAKE_OCR_BOX;
  }
  const clean = await gate(project(), { final: true }, 'TIMER 10');
  assert.deepEqual(clean.flags.filter((f) => f.rule.startsWith('privacy')), []);
  assert.equal(clean.ok, true);
});

test('the final scan does not repeat what the normal pass already named on the same beat', { skip, timeout: 120000 }, async () => {
  const p = project();
  const r = await gate(p, { final: true }, 'see /Users/someone/secret/x');
  assert.ok(r.flags.some((f) => f.rule === 'privacy-path'));
  assert.ok(!final(r, 'home path').length);
});

test('the props check runs on every build, not only a final one, and names the prop, not the text', { skip, timeout: 120000 }, async () => {
  const shot = (beat, text) => ({ name: `card${beat}`, composition: 'Card', beat, props: { lines: [{ text, at: 0.3 }], image: 'file:/Users/someone/pic.png' } });
  const p = project({ motion: { defaults: {}, shots: [shot(1, 'built in /Users/someone/x'), shot(2, `a clean card made with ${MODEL}`)] }, beats: [
    { scene: 'S1', label: 'One', src: 'G', in: 0, dur: 3, type: 'graphic' },
    { scene: 'S2', label: 'Two', src: 'G', in: 3, dur: 3, type: 'graphic' },
  ] });
  const r = await gate(p);
  const hits = r.flags.filter((f) => f.rule === 'privacy-props');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].beat, 1);
  assert.equal(hits[0].severity, 'error');
  assert.match(hits[0].evidence, /^home path in the props \(lines\[0\]\.text\), shot "card1"$/);
  assert.equal(r.ok, false);
  // a --changed run recomputes it instead of carrying it over: still one flag
  const again = await gate(p, { changed: true });
  assert.equal(again.flags.filter((f) => f.rule === 'privacy-props').length, 1);
});

test('both rules are known to the waiver check (which never lets a privacy rule through) and listed in the video-qa skill', async () => {
  const { RULES } = await import('../lib/qa-waivers.mjs');
  const skill = fs.readFileSync(path.join(here, '..', '..', '..', 'skills', 'video-qa', 'SKILL.md'), 'utf8');
  for (const r of ['privacy-props', 'privacy-final']) {
    assert.ok(RULES.includes(r), r);
    assert.ok(skill.includes(`\`${r}\``), r);
  }
});

test('a portrait cut gets the Shorts rules: media outside raw is an error, a platform word in a corner a warning; a landscape cut gets neither', { skip, timeout: 120000 }, async () => {
  const beats = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, frame: { mode: 'follow' }, fx: { target: 'status' } },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, frame: { mode: 'crop', crop: [0, 0, 180, 320] } },
  ];
  const p = project({ size: '180x320', cut: { width: 1080, height: 1920 }, beats });
  const r = await gate(p, {}, 'made with TikTok');
  const wm = r.flags.filter((f) => f.rule === 'shorts-no-watermark');
  // both media files of the fixture sit in the video folder itself, not under raw/: the clip (beat 1 plays it) and the unused card
  const errs = wm.filter((f) => f.severity === 'error');
  assert.deepEqual(errs.map((f) => f.evidence.slice(0, 9)), ['media "A"', 'media "G"']);
  assert.equal(errs[0].beat, 1);
  assert.match(errs[0].evidence, /^media "A" is .*clip\.mp4, outside raw, casts, voice and the output folder/);
  const corner = wm.filter((f) => f.severity === 'warn');
  assert.ok(corner.length >= 2 && corner.every((f) => /^"tiktok" in the (top|bottom) (left|right) corner at [\d.]+ s: a platform's watermark\?$/.test(f.evidence)), JSON.stringify(corner.slice(0, 2)));
  assert.deepEqual([...new Set(corner.map((f) => f.beat))], [1, 2]);
  const wide = await gate(project(), {}, 'made with TikTok');
  assert.deepEqual(wide.flags.filter((f) => f.rule.startsWith('shorts-')), []);
});

test('a portrait cut gets the phone rules through the gate: length, voice start, first frame, ends on the result; a review copy under 8 Mbps', { skip, timeout: 120000 }, async () => {
  const beats = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, frame: { mode: 'crop', crop: [0, 0, 180, 320] } },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, shows: 'explain', frame: { mode: 'crop', crop: [0, 0, 180, 320] } },
  ];
  const p = project({ size: '180x320', cut: { width: 1080, height: 1920 }, beats });
  // a review copy at a low bitrate
  ff(['-f', 'lavfi', '-i', 'testsrc2=s=180x320:r=30:d=1', '-c:v', 'libx264', '-b:v', '200k', '-pix_fmt', 'yuv420p', path.join(p.out, 'review.mp4')]);
  const r = await gate(p, {});
  const by = (rule) => r.flags.filter((f) => f.rule === rule).map((f) => [f.beat, f.severity, f.evidence]);
  assert.deepEqual(by('shorts-length'), [[1, 'error', 'the Short is 0:06.0; it runs 15 to 40 s']]);
  assert.deepEqual(by('shorts-voice-start'), [[1, 'warn', 'no voice yet']]);
  assert.deepEqual(by('shorts-ends-on-result'), [[2, 'error', 'the last beat shows explain; a Short ends on the result (built or shows: artifact)']]);
  assert.deepEqual(by('shorts-first-frame').map((f) => f[1]), ['warn']);
  assert.deepEqual(by('shorts-encode').map((f) => f[1]), ['error']);
  assert.match(by('shorts-encode')[0][2], /^review\.mp4 is 0\.\d Mbps; a Short is at least 8$/);
  // both beats are footage, so there is no stand-in run
  assert.deepEqual(by('shorts-illustration-run'), []);
});
