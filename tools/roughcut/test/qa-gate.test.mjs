// The QA gate end to end on a small made-up video: a cut list, a preview, a stand-in OCR helper.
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
import { previewLines, qa } from '../qa.mjs';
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
function project({ video = {}, cut = {}, beats = null, loud = 0, motion = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-gate-'));
  const out = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'gate', title: 'Gate try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: out }, ...video }));
  const clip = path.join(root, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  // a plain card, for the beats that stand for a motion graphic
  const card = path.join(root, 'card.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', card]);
  const prev = path.join(out, 'gate', 'preview');
  fs.mkdirSync(prev, { recursive: true });
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3',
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

test('a clean cut passes; the report goes to <output>/qa and every flag carries its timeline time', { skip, timeout: 120000 }, async () => {
  const p = project();
  const r = await gate(p);
  assert.deepEqual(errors(r).map((f) => `${f.rule}: ${f.evidence}`), []);
  assert.equal(r.ok, true);
  assert.equal(r.files.json, path.join(p.out, 'qa', 'cut-qa.json'));
  assert.ok(fs.existsSync(path.join(p.out, 'qa', 'cut-qa.html')));
  assert.ok(r.flags.length > 0);
  for (const f of r.flags) assert.match(f.at, /^\d+:\d\d\.\d$/, JSON.stringify(f));
});

test('private text on screen fails the gate, placed on the timeline, and no waiver lets it through', { skip, timeout: 120000 }, async () => {
  const p = project();
  const r = await gate(p, {}, 'see /Users/someone/secret/x');
  const priv = r.flags.filter((f) => f.rule === 'privacy-path');
  assert.ok(priv.length >= 2, 'once per beat');
  assert.equal(priv.find((f) => f.beat === 2).at.split('.')[0].slice(0, 3), '0:0');
  assert.ok(priv.find((f) => f.beat === 2).timeline >= 3, 'beat 2 starts at 3 s on the timeline');
  assert.equal(r.ok, false);
  // a waiver on the privacy rule: the gate fails and says the waiver is the problem; the flag stays
  p.raw.beats[0].qa = { allow: ['privacy-path'], why: 'it is fine' };
  p.write(p.raw);
  const w = await gate(p, {}, 'see /Users/someone/secret/x');
  assert.equal(w.ok, false);
  assert.ok(w.flags.some((f) => f.rule === 'waiver' && f.beat === 1 && /privacy rules cannot be waived/.test(f.evidence)));
  assert.ok(w.flags.some((f) => f.rule === 'privacy-path' && f.beat === 1), 'the privacy flag is not waived');
});

test('the video\'s own privacy patterns and the leak words file are read from config', { skip, timeout: 120000 }, async () => {
  const p = project({ video: { privacy: { patterns: ['hunter2'], leakWordsFile: 'leak.txt' } } });
  fs.writeFileSync(path.join(p.root, 'leak.txt'), '# words\nacmecorp\n');
  const a = await gate(p, {}, 'password hunter2 here');
  assert.ok(a.flags.some((f) => f.rule === 'privacy-text' && f.beat === 1));
  const b = await gate(p, {}, 'works at AcmeCorp now');
  assert.ok(b.flags.some((f) => f.rule === 'privacy-leak'));
  assert.equal(b.ok, false);
  const c = await gate(project({ video: { privacy: { patterns: [] } } }), {}, 'a file called disk.img in /data/ is not special');
  assert.deepEqual(c.flags.filter((f) => f.rule.startsWith('privacy')), []);
});

test('a waiver without a reason, or naming no known rule, fails the gate and says which', { skip, timeout: 120000 }, async () => {
  const p = project();
  p.raw.beats[0].qa = { allow: ['floating-pane'] };
  p.raw.beats[1].qa = { allow: ['floting-pane'], why: 'typo' };
  p.write(p.raw);
  const r = await gate(p);
  assert.equal(r.ok, false);
  assert.ok(r.flags.some((f) => f.rule === 'waiver' && f.beat === 1 && /no "why"/.test(f.evidence)));
  assert.ok(r.flags.some((f) => f.rule === 'waiver' && f.beat === 2 && /"floting-pane"/.test(f.evidence)));
});

test('a waiver with a reason lets its rule through and is listed with the reason', { skip, timeout: 120000 }, async () => {
  const p = project();
  const noisy = 'SCROLL: 0/3 | PIN [ ]';
  const before = await gate(p, {}, noisy);
  assert.ok(before.flags.some((f) => f.rule === 'floating-pane' && f.severity === 'error'));
  p.raw.beats[0].qa = { allow: ['floating-pane'], why: 'the pane is the subject' };
  p.raw.beats[1].qa = { allow: ['floating'], why: 'same, by family' };
  p.write(p.raw);
  const r = await gate(p, {}, noisy);
  assert.deepEqual(errors(r).map((f) => f.rule), []);
  assert.equal(r.ok, true);
  assert.ok(r.waived.length >= 2);
  assert.equal(r.waived[0].why, 'the pane is the subject');
});

test('waivers whose beat source changed since the last gate are listed in the report', { skip, timeout: 120000 }, async () => {
  const p = project();
  p.raw.beats[0].qa = { allow: ['stuck'], why: 'a held result' };
  p.write(p.raw);
  const first = await gate(p);
  assert.deepEqual(first.waiversChanged, []);
  const same = await gate(p);
  assert.deepEqual(same.waiversChanged, []);
  fs.appendFileSync(p.clip, 'x');
  const r = await gate(p);
  assert.equal(r.waiversChanged.length, 1);
  assert.equal(r.waiversChanged[0].beat, 1);
  assert.match(r.waiversChanged[0].reason, /changed size/);
  assert.match(fs.readFileSync(r.files.html, 'utf8'), /a held result/);
  // the gate that listed it records the new file, so the next one is quiet
  assert.deepEqual((await gate(p)).waiversChanged, []);
});

test('a beat with an engine written out is judged like one without: late-element runs on it, no skip note, illustration-label still runs', { skip, timeout: 120000 }, async () => {
  const lines = [{ text: 'same', at: 0.3 }, { text: 'last', at: 2.8 }];
  const p = project({ motion: { defaults: {}, shots: [
    { name: 'card1', composition: 'Card', beat: 1, props: { lines } },
    { name: 'tv2', composition: 'IntoTheScreen', engine: 'hyperframes', beat: 2, props: { illustration: true, lines } },
    { name: 'card3', composition: 'Card', engine: 'hyperframes', beat: 3, props: { lines: [{ text: 'fine', at: 0.3 }, { text: 'also fine', at: 1.2 }] } },
  ] }, beats: [
    { scene: 'S1', label: 'One', src: 'G', in: 0, dur: 3, type: 'graphic' },
    { scene: 'S2', label: 'Two', src: 'G', in: 3, dur: 3, type: 'graphic' },
    { scene: 'S3', label: 'Three', src: 'G', in: 6, dur: 3, type: 'graphic' },
  ] });
  const r = await gate(p);
  const on = (n, rule) => r.flags.filter((f) => f.beat === n && f.rule === rule);
  assert.equal(on(1, 'late-element').length, 1, 'the beat with the late line and no engine is checked');
  assert.equal(on(2, 'late-element').length, 1, 'and so is the beat that names hyperframes, with the same props');
  assert.deepEqual(on(3, 'late-element'), [], 'a clean beat passes');
  assert.deepEqual(r.flags.filter((f) => f.rule === 'hf-props'), [], 'no skip note any more');
  assert.equal(on(2, 'illustration-label').length, 1, 'illustration-label reads text props, so it still runs');
});

test('quote-source is an honesty rule, so it still runs on a HyperFrames Quote shot', { skip, timeout: 120000 }, async () => {
  const p = project({ motion: { defaults: {}, shots: [
    { name: 'q2', composition: 'Quote', engine: 'hyperframes', beat: 2, props: { text: 'it works', who: 'the owner' } },
  ] }, beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
    { scene: 'S2', label: 'Two', src: 'G', in: 3, dur: 3, type: 'graphic' },
  ] });
  const r = await gate(p);
  const on = (n, rule) => r.flags.filter((f) => f.beat === n && f.rule === rule);
  assert.equal(on(2, 'quote-source').length, 1, JSON.stringify(r.flags.map((f) => [f.beat, f.rule])));
  assert.match(on(2, 'quote-source')[0].evidence, /props\.source/);
});

test('a late element in a motion shot and the same graphic twice are errors; a refrain is let through', { skip, timeout: 120000 }, async () => {
  const shot = (beat, at) => ({ name: `card${beat}`, composition: 'Card', beat, props: { lines: [{ text: 'same', at: 0.3 }, { text: 'last', at }] } });
  const p = project({ motion: { defaults: {}, shots: [shot(1, 1), shot(2, 2.8)] }, beats: [
    { scene: 'S1', label: 'One', src: 'G', in: 0, dur: 3, type: 'graphic' },
    { scene: 'S2', label: 'Two', src: 'G', in: 3, dur: 3, type: 'graphic' },
  ] });
  const r = await gate(p);
  assert.ok(r.flags.some((f) => f.rule === 'late-element' && f.beat === 2 && f.severity === 'error'), JSON.stringify(r.flags.map((f) => f.rule)));
  assert.ok(!r.flags.some((f) => f.rule === 'late-element' && f.beat === 1));
  // beats 1 and 2 are not the same graphic: their last lines come in at different times
  assert.ok(!r.flags.some((f) => f.rule === 'same-graphic'));
  const same = project({ motion: { defaults: {}, shots: [shot(1, 1), shot(2, 1)] }, beats: [
    { scene: 'S1', label: 'One', src: 'G', in: 0, dur: 3, type: 'graphic' },
    { scene: 'S2', label: 'Two', src: 'G', in: 3, dur: 3, type: 'graphic' },
  ] });
  const twice = await gate(same);
  assert.ok(twice.flags.some((f) => f.rule === 'same-graphic' && f.beat === 2 && f.severity === 'error' && /beat 1/.test(f.evidence)));
  same.raw.beats[1].refrain = true;
  same.write(same.raw);
  assert.ok(!(await gate(same)).flags.some((f) => f.rule === 'same-graphic'));
});

test('a loudness step between beats warns while maxStepLu is null and fails when it is set below the step', { skip, timeout: 120000 }, async () => {
  const warn = await gate(project({ loud: 9 }));
  const w = warn.flags.filter((f) => f.rule === 'loudness-step');
  assert.equal(w.length, 1);
  assert.equal(w[0].severity, 'warn');
  assert.equal(w[0].beat, 2);
  assert.match(w[0].evidence, /9\.\d LU/);
  assert.equal(warn.ok, true, 'a warning does not close the gate');
  const strict = await gate(project({ loud: 9, video: { loudness: { maxStepLu: 6 } } }));
  assert.equal(strict.flags.find((f) => f.rule === 'loudness-step').severity, 'error');
  assert.equal(strict.ok, false);
  const fine = await gate(project({ loud: 9, video: { loudness: { maxStepLu: 12 } } }));
  assert.ok(!fine.flags.some((f) => f.rule === 'loudness-step'));
});

test('without a preview the gate says which command makes it and fails', { skip, timeout: 120000 }, async () => {
  const p = project();
  fs.rmSync(path.join(p.out, 'preview'), { recursive: true });
  const r = await gate(p);
  assert.equal(r.ok, false);
  const f = r.flags.find((x) => x.rule === 'stale-preview');
  assert.match(f.evidence, /yt cut preview --focus/);
});

test('the Resolve report is checked: a failed hook check is an error, SKIP is fine', { skip, timeout: 120000 }, async () => {
  const p = project();
  const report = path.join(p.out, 'resolve-report.txt');
  fs.writeFileSync(report, 'timeline=Gate try\nitems=2\nframes=180\noffline=0\nmarkers=2 of 2\nhook_check=FAIL\nhook_a1_items=1\n');
  assert.ok((await gate(p)).flags.some((f) => f.rule === 'hook-audio' && f.severity === 'error'));
  fs.writeFileSync(report, 'timeline=Gate try\nitems=2\nframes=180\noffline=0\nmarkers=2 of 2\nhook_check=SKIP\n');
  const r = await gate(p);
  assert.ok(!r.flags.some((f) => f.rule === 'hook-audio'));
  assert.ok(!r.flags.some((f) => f.rule === 'markers' || f.rule === 'length' || f.rule === 'offline'), JSON.stringify(r.flags.filter((f) => ['markers', 'length', 'offline'].includes(f.rule))));
});

test('a baseline run stores frames and the next run finds no change', { skip, timeout: 120000 }, async () => {
  const p = project();
  const b = await gate(p, { gate: false, baseline: true });
  assert.match(b.meta.baseline, /stored 2 beats/);
  assert.ok(fs.readdirSync(path.join(p.out, 'qa', 'baseline')).some((f) => f.endsWith('.jpg')));
  const r = await gate(p, { gate: false });
  assert.ok(!r.flags.some((f) => f.rule === 'changed' && f.severity === 'warn'));
});

test('--beats and --changed look at fewer beats and carry the rest over', { skip, timeout: 120000 }, async () => {
  const p = project();
  await gate(p, { gate: false });
  const one = await gate(p, { gate: false, beats: [2] });
  assert.match(one.meta.mode, /beats 2/);
  const none = await gate(p, { gate: false, changed: true });
  assert.match(none.meta.mode, /changed: 0 of 2 beats/);
});

test('yt cut qa --gate exits 1 when the gate closes and 0 when it is open', { skip, timeout: 180000 }, () => {
  const run = (p, text, more = []) => spawnSync('node', [yt, 'cut', 'qa', '--gate', ...more], { cwd: p.root, encoding: 'utf8', env: { ...process.env, YT_OCR_BIN: fake, FAKE_OCR_TEXT: text } });
  const p = project();
  const open = run(p, 'TIMER 10');
  assert.equal(open.status, 0, open.stdout + open.stderr);
  assert.match(open.stdout, /gate open/);
  fs.rmSync(path.join(p.out, 'qa', 'ocr-content-cache.json'));
  // the picture did not change, only what the stand-in OCR reads in it: a plain run would carry the open result over
  const closed = run(p, 'path /Users/someone/x', ['--full']);
  assert.equal(closed.status, 1, closed.stdout + closed.stderr);
  assert.match(closed.stdout, /gate closed/);
  assert.match(closed.stdout, /beat 2 "Two" at 0:03\.\d/);
});

test('no machine path, episode variable or vendor word is built into the gate', () => {
  const files = ['qa.mjs', ...fs.readdirSync(path.join(here, '..', 'lib')).filter((f) => /^(qa-|loudness)/.test(f)).map((f) => path.join('lib', f))];
  // the episode-1 leftovers, spelled in parts so this file does not hold them either
  const old = ['NE' + 'S_', 'nes' + '-rebuild', 'TERMINAL' + '_SRC', 'SOUND' + ' TEST', '\\.n' + 'es\\b', '/ro' + 'm/'];
  const bad = [new RegExp(runtimeName(), 'i'), ...old.map((o) => new RegExp(o)), /~\/Movies/];
  for (const f of files) {
    const text = fs.readFileSync(path.join(here, '..', f), 'utf8');
    for (const re of bad) assert.ok(!re.test(text), `${f} has ${re}`);
    assert.ok(!text.includes('\u2014'), `${f} has an em-dash`);
  }
});

test('the fixture video.json is valid, so the tests read the config they mean to', () => {
  const p = project();
  assert.deepEqual(loadConfig(p.root).errors, []);
});

test('the text read from the preview is cached by the frame\'s content (OCR version, languages, sha1), in one cache', { skip, timeout: 120000 }, async () => {
  const p = project();
  await gate(p);
  const file = path.join(p.out, 'qa', 'ocr-content-cache.json');
  // the helper drops the cache before a run; read what one run wrote
  const keys = Object.keys(JSON.parse(fs.readFileSync(file, 'utf8')));
  assert.ok(keys.length > 0);
  assert.ok(keys.every((k) => /^[0-9a-f]{12}\+[^:]*:[0-9a-f]{40}$/.test(k)), keys[0]);
});

test('a rebuilt preview with the same pictures reads no frame again', { skip, timeout: 120000 }, async () => {
  const p = project();
  await gate(p);
  const preview = path.join(p.out, 'preview', 'cut-focus.mp4');
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(preview, later, later);
  const read0 = ocrStats.read;
  const cached0 = ocrStats.cached;
  process.env.YT_OCR_BIN = fake;
  const quiet = process.stderr.write;
  process.stderr.write = () => true;
  try {
    await qa(p.ctx(), { gate: true });
  } finally {
    process.stderr.write = quiet;
    delete process.env.YT_OCR_BIN;
  }
  assert.equal(ocrStats.read - read0, 0);
  assert.ok(ocrStats.cached - cached0 > 0);
});

test('a --changed run with no changed beat reads only the thumbnail jpgs, and says what a full run says', { skip, timeout: 180000 }, async () => {
  const p = project({ loud: 20 });
  const real = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim();
  const shim = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-shim-'));
  const log = path.join(shim, 'calls.log');
  fs.writeFileSync(path.join(shim, 'ffmpeg'), `#!/bin/sh\necho "$@" >> "${log}"\nexec "${real}" "$@"\n`, { mode: 0o755 });
  const was = process.env.PATH;
  const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '');
  const full = await gate(p);
  process.env.PATH = `${shim}${path.delimiter}${was}`;
  try {
    const idle = await gate(p, { changed: true });
    assert.match(idle.meta.mode, /changed: 0 of 2 beats/);
    assert.ok(!/freezedetect|blackdetect/.test(calls()), 'no full pass over the preview');
    assert.ok(/fps=4/.test(calls()), 'the jpgs are written');
    // (the Resolve report note is only made by a full run, as before)
    const key = (r) => r.flags.filter((f) => f.rule !== 'markers').map((f) => `${f.beat}|${f.rule}|${f.severity}|${f.evidence}`).sort();
    assert.deepEqual(key(idle), key(full));
    const html = (r) => fs.readFileSync(r.files.html, 'utf8').match(/data:image\/jpeg;base64,[A-Za-z0-9+/=]+/g) ?? [];
    assert.ok(html(full).length > 0, 'the flags have thumbnails to compare');
    assert.deepEqual(html(idle), html(full));
  } finally {
    process.env.PATH = was;
    fs.rmSync(shim, { recursive: true, force: true });
  }
});

test('config/defaults.json holds every threshold the checks read, by family; the still-picture ones are provisional', () => {
  const { config } = loadConfig(null);
  assert.deepEqual(config.loudness, { maxStepLu: null, windowSec: 3 });
  assert.equal(config.qa.stillPicture.provisional, true);
  assert.equal(config.qa.plan.provisional, undefined);
  const lib = path.join(here, '..', 'lib');
  const read = (f) => fs.readFileSync(path.join(lib, f), 'utf8');
  const used = [['qa-plan.mjs', 'plan'], ['qa-pixels.mjs', 'pixels'], ['qa-marks.mjs', 'marks'], ['qa-glyphs.mjs', 'glyphs'], ['qa-focus.mjs', 'focus'], ['qa-guards.mjs', 'guards']];
  for (const [file, group] of used) {
    for (const m of read(file).matchAll(/\bth\.([a-zA-Z]+)\b/g)) assert.ok(m[1] in config.qa[group], `${file}: th.${m[1]} is not in qa.${group}`);
  }
  for (const f of ['qa-extra.mjs']) {
    for (const m of read(f).matchAll(/\bcfg\.([a-zA-Z]+)\.([a-zA-Z]+)\b/g)) assert.ok(m[2] in config.qa[m[1]], `${f}: cfg.${m[1]}.${m[2]} is not in qa`);
  }
  // and what qa.mjs reads off the settings
  const top = fs.readFileSync(path.join(here, '..', 'qa.mjs'), 'utf8');
  for (const m of top.matchAll(/\bth\.(gate|pixels|inBeat|spotText|marks|glyphs|focus|guards|plan|source)\.([a-zA-Z]+)\b/g)) assert.ok(m[2] in config.qa[m[1]], `qa.mjs: th.${m[1]}.${m[2]} is not in qa.${m[1]}`);
});

test('a preview older than the voice recording or its timing is stale, so the gate checks the sound with the voice in it', { skip, timeout: 120000 }, async () => {
  const p0 = project();
  const voice = path.join(p0.root, 'take1.wav');
  ff(['-f', 'lavfi', '-i', 'sine=f=220:d=2', voice]);
  const p = project({ video: { voice: { file: voice } } });
  const timing = path.join(p.out, 'audio', 'retime.json');
  fs.mkdirSync(path.dirname(timing), { recursive: true });
  fs.writeFileSync(timing, JSON.stringify({ spans: [] }));
  const later = new Date(Date.now() + 60000);
  fs.utimesSync(timing, later, later);
  const r = await gate(p, { gate: true });
  const f = r.flags.find((x) => x.rule === 'stale-preview');
  assert.ok(f, JSON.stringify(r.flags.map((x) => x.rule)));
  assert.equal(f.severity, 'error');
  assert.match(f.evidence, /the voice timing/);
  // no voice set: the same folder has no stale preview
  const q = await gate(project(), { gate: true });
  assert.ok(!q.flags.some((x) => x.rule === 'stale-preview'));
});

test('voice-approved: no list is info only; a list makes a reverted or unapproved line an error, and a waiver can let one through', { skip, timeout: 120000 }, async () => {
  const p = project({ beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'It counts down.' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, voice: 'We ran it once.' },
  ] });
  const none = await gate(p);
  const info = none.flags.find((f) => f.rule === 'voice-approved');
  assert.equal(info.severity, 'info');
  assert.match(info.evidence, /no approved voice list/);
  fs.writeFileSync(path.join(p.root, 'voice-approved.json'), JSON.stringify({ One: 'It counts down.', Two: 'We ran it twice.' }));
  const r = await gate(p);
  assert.deepEqual(r.flags.filter((f) => f.rule === 'voice-approved').map((f) => [f.beat, f.severity]), [[2, 'error']]);
  assert.equal(r.ok, false);
  p.raw.beats[1].qa = { allow: ['voice-approved'], why: 'owner said keep this take for now' };
  p.write(p.raw);
  const w = await gate(p);
  assert.equal(w.ok, true, JSON.stringify(errors(w)));
});

test('voice-approved in a draft build: an unapproved line is a warning marked draft, and the gate opens', { skip, timeout: 120000 }, async () => {
  const p = project({ beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'It counts down.' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3, voice: 'We ran it once.' },
  ] });
  fs.writeFileSync(path.join(p.root, 'voice-approved.json'), JSON.stringify({ One: 'It counts down.', Two: 'We ran it twice.' }));
  const r = await gate(p, { draft: true });
  const f = r.flags.find((x) => x.rule === 'voice-approved');
  assert.equal(f.severity, 'warn');
  assert.match(f.evidence, /^draft: /);
  assert.equal(r.ok, true, JSON.stringify(errors(r)));
  assert.equal(r.meta.draft, true);
});

test('a preview made from another cut list, or with no stamp, is refused by the gate', { skip, timeout: 120000 }, async () => {
  const p = project();
  assert.ok(!(await gate(p)).flags.some((f) => f.rule === 'stale-preview'), 'a stamped preview of this cut list passes');
  // the cut list changes after the preview was made
  p.raw.beats[1].dur = 2.5;
  p.write(p.raw);
  const r = await gate(p);
  const f = r.flags.find((x) => x.rule === 'preview-stale');
  assert.equal(f?.severity, 'error');
  assert.match(f.evidence, /different cut list/);
  assert.match(f.evidence, /yt cut preview --focus/);
  assert.equal(r.ok, false);
  // a tidy-up of labels does not make it stale
  const q = project();
  q.raw.beats[0].label = 'Renamed';
  q.write(q.raw);
  assert.ok(!(await gate(q)).flags.some((x) => x.rule === 'stale-preview'));
  // no stamp at all
  const u = project();
  fs.rmSync(path.join(u.out, 'preview', 'cut-focus.mp4.cut-stamp.json'));
  const n = (await gate(u)).flags.find((x) => x.rule === 'preview-stale');
  assert.equal(n?.severity, 'error');
  assert.match(n.evidence, /no cut stamp/);
});

test('a stale preview is not read: one preview-stale error, no pixel findings, the report names the file and the build time', { skip, timeout: 120000 }, async () => {
  const p = project();
  const fresh = await gate(p, { gate: false });
  assert.ok(!fresh.flags.some((f) => f.rule === 'preview-stale'));
  assert.ok(fresh.meta.previewFile.endsWith('cut-focus.mp4'), fresh.meta.previewFile);
  assert.deepEqual(previewLines({ previewRead: fresh.meta.previewFile, previewStale: null }).length, 1);
  p.raw.beats[1].dur = 2.5;
  p.write(p.raw);
  const r = await gate(p, { gate: false });
  assert.equal(r.flags.filter((f) => f.rule === 'preview-stale').length, 1);
  assert.equal(r.flags.find((f) => f.rule === 'preview-stale').severity, 'error');
  assert.equal(r.meta.previewStale, true);
  assert.ok(!r.meta.previewSec, 'the preview was not opened');
  assert.ok(!r.flags.some((f) => f.rule === 'stale-preview' || f.rule === 'length'), JSON.stringify(r.flags.map((f) => f.rule)));
  const [top] = previewLines({ previewRead: r.meta.previewFile, previewStale: { builtAt: new Date(r.meta.previewBuiltAt) } });
  assert.match(top, /^  PREVIEW IS STALE: built \d\d:\d\d from an older cut \(cut-focus\.mp4\)/);
  assert.match(top, /yt cut preview --focus --for-review$/);
});

test('a preview built on the old clock (a stamp with no frame clock) is refused, even outside the gate', { skip, timeout: 120000 }, async () => {
  const p = project();
  const side = path.join(p.out, 'preview', 'cut-focus.mp4.cut-stamp.json');
  const { clock, ...old } = JSON.parse(fs.readFileSync(side, 'utf8'));
  assert.equal(clock, 'frames', 'a preview as yt cut preview leaves it now');
  assert.ok(!(await gate(p, { gate: false })).flags.some((x) => x.rule === 'stale-preview'));
  fs.writeFileSync(side, JSON.stringify(old));
  const r = await gate(p, { gate: false });
  const f = r.flags.find((x) => x.rule === 'stale-preview');
  assert.equal(f?.severity, 'error');
  assert.match(f.evidence, /^the preview was built on the old clock; rebuild it with yt cut preview --focus; pixel checks skipped$/);
});

test('the QA report says which cut list it was made from', { skip, timeout: 120000 }, async () => {
  const p = project();
  const r = await gate(p);
  const json = JSON.parse(fs.readFileSync(r.files.json, 'utf8'));
  assert.equal(json.meta.cutHash, cutStampOf({ raw: p.raw, file: p.file, root: p.root }));
  assert.ok(fs.readFileSync(r.files.html, 'utf8').includes(`<meta name="yt-cut-hash" content="${json.meta.cutHash}">`));
});

test('the run writes a text view next to the json: every beat with its time, the voice line and the text read on screen', { skip, timeout: 120000 }, async () => {
  const p = project({ beats: [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3, voice: 'First line spoken.' },
    { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 },
  ] });
  const r = await gate(p, {}, 'TIMER 10');
  assert.equal(r.files.text, path.join(p.out, 'qa', 'cut-qa.txt'));
  const t = fs.readFileSync(r.files.text, 'utf8');
  assert.match(t, /^Cut check text view: /);
  assert.match(t, /Beat 1 "One" 0:00\.0 to 0:03\.0/);
  assert.match(t, /Beat 2 "Two" 0:03\.0 to 0:06\.0/);
  assert.match(t, /voice: First line spoken\./);
  assert.match(t, /on screen: TIMER 10/);
  assert.match(t, /Word times: no voice timing yet/);
  assert.ok(t.length < 12000, 'about 12 KB at most');
  // a --changed run that reads nothing keeps what the last run read
  const again = await gate(p, { changed: true });
  assert.match(fs.readFileSync(again.files.text, 'utf8'), /on screen: TIMER 10/);
});
