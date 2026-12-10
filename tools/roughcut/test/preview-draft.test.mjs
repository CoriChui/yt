// preview() options for a draft video: a picture per beat (pictureFor) and a voice override. With neither
// set, the ffmpeg calls are exactly what they were before the options existed (the golden file).
// The calls are captured from the injected `run` only; ffprobe and the bed helpers run for real.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { readCut } from '../lib/cut.mjs';
import { slateFile } from '../lib/slate.mjs';
import { preview } from '../preview.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(here, 'fixtures', 'preview-args.golden.json');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

const ff = (args) => ffFixture(args);
const durOf = (file) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout);
const pin = (file, iso) => fs.utimesSync(file, new Date(iso), new Date(iso));

/** Three beats: a placeholder (3 s, slate made here), then two footage beats (2 s each). Source mtimes are pinned. */
function project({ voiceFileSet = false } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-draft-')));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'Movies');
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=10', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '10', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const cut = {
    name: 'Draft', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [{ scene: 'S01', label: 'Later', placeholder: 3 }, { label: 'One', src: 'A', in: 0, dur: 2 }, { label: 'Two', src: 'A', in: 4, dur: 2 }],
  };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(cut));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, ...(voiceFileSet ? { voice: { file: path.join(dir, 'nope.wav') } } : {}) }));
  const config = loadConfig(root).config;
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  const read = readCut(cut, { config });
  const slate = slateFile(path.join(config.paths.output, 'slates'), read.beats[0], read, config.look.motion?.backdrop ?? {});
  fs.mkdirSync(path.dirname(slate), { recursive: true });
  ff(['-f', 'lavfi', '-i', 'color=c=0x303040:s=320x180:r=30:d=3', '-pix_fmt', 'yuv420p', slate]);
  for (const f of [clip, slate]) pin(f, '2026-01-01T00:00:00Z');
  return { dir, root, ctx, slate, config };
}

/** The ffmpeg argument lists a preview call hands to run, with the temp folder and part keys made stable. */
function capture(p, opts = {}) {
  const calls = [];
  const result = preview(p.ctx(), { ...opts, run: (args) => calls.push(args) });
  const norm = JSON.parse(JSON.stringify(calls).split(p.dir).join('<TMP>').replace(/[0-9a-f]{16}\.(mov|frames)/g, 'KEY.$1'));
  return { calls, norm, result };
}

test('with no new options the ffmpeg calls equal the golden file', { skip, timeout: 120000 }, () => {
  const got = capture(project()).norm;
  if (process.env.UPDATE_GOLDEN) fs.writeFileSync(GOLDEN, JSON.stringify(got, null, 1) + '\n');
  assert.deepEqual(got, JSON.parse(fs.readFileSync(GOLDEN, 'utf8')));
});

test('preview ffmpeg args carry -threads 8 on every encode, before the output file', { skip, timeout: 120000 }, () => {
  const { calls } = capture(project());
  const encodes = calls.filter((a) => a.includes('libx264') || a.includes('aac'));
  assert.ok(encodes.length >= 2);
  for (const args of encodes) {
    const i = args.indexOf('-threads');
    assert.ok(i >= 0 && args[i + 1] === '8', `-threads 8 in ${args.slice(-4).join(' ')}`);
    assert.ok(i + 2 < args.length, 'the output file stays last');
  }
});

test('options set to null change nothing', { skip, timeout: 120000 }, () => {
  const p = project();
  const a = capture(p, {});
  const b = capture(p, { pictureFor: null, voiceOverride: null });
  assert.deepEqual(b.calls, a.calls);
});

test('pictureFor changes only that beat: its input is the render, read from 0 for the beat length, and its key differs', { skip, timeout: 120000 }, () => {
  const p = project();
  const render = path.join(p.dir, 'render.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180:r=30:d=2', '-pix_fmt', 'yuv420p', render]);
  pin(render, '2026-02-01T00:00:00Z');
  const base = capture(p);
  const seen = [];
  const alt = capture(p, { pictureFor: (i, b) => (seen.push([i, b.label]), i === 1 ? { file: render } : null) });
  assert.deepEqual(seen, [[0, 'Later'], [1, 'One'], [2, 'Two']]);
  assert.deepEqual(alt.norm[0], base.norm[0]);
  assert.deepEqual(alt.norm[2], base.norm[2]);
  const a = alt.calls[1];
  assert.equal(a[a.indexOf('-i') + 1], render);
  assert.equal(a[a.indexOf('-ss') + 1], '0');
  assert.equal(a[a.indexOf('-t') + 1], '2');
  assert.notDeepEqual(alt.calls[1], base.calls[1]);
  const outs = (c) => c.map((x) => x[x.length - 1]);
  assert.notEqual(outs(alt.calls)[1], outs(base.calls)[1]);
  assert.equal(outs(alt.calls)[0], outs(base.calls)[0]);
  assert.equal(outs(alt.calls)[2], outs(base.calls)[2]);
});

test('a new mtime on the picture makes a new key', { skip, timeout: 120000 }, () => {
  const p = project();
  const png = path.join(p.dir, 'still.png');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180', '-frames:v', '1', png]);
  const key = () => capture(p, { pictureFor: (i) => (i === 1 ? { file: png } : null) }).calls[1].at(-1);
  pin(png, '2026-02-01T00:00:00Z');
  const k1 = key();
  pin(png, '2026-03-01T00:00:00Z');
  assert.notEqual(key(), k1);
});

test('a PNG picture holds for the whole beat, not one second', { skip, timeout: 120000 }, () => {
  const p = project();
  const png = path.join(p.dir, 'still.png');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180', '-frames:v', '1', png]);
  const r = preview(p.ctx(), { height: 180, pictureFor: (i) => (i === 1 ? { file: png } : null) });
  assert.ok(Math.abs(r.partLens[1] - 2) < 1e-9);
  const dir = path.join(p.config.paths.output, 'preview', 'parts');
  const parts = fs.readdirSync(dir).filter((f) => f.endsWith('.mov') && f !== 'joined.mov');
  const lens = parts.map((f) => durOf(path.join(dir, f))).map((x) => Math.round(x * 10) / 10).sort();
  assert.deepEqual(lens, [2, 2, 3]);
  assert.ok(Math.abs(durOf(r.dest) - 7) < 0.3, `whole preview ${durOf(r.dest)}`);
});

test('voiceOverride replaces voicePlan: its file and pieces reach the mix, voicePlan is not called', { skip, timeout: 120000 }, () => {
  // voice.file is set with no timing: voicePlan would throw
  const p = project({ voiceFileSet: true });
  assert.throws(() => preview(p.ctx(), { run: () => {} }), /not timed yet|missing file/);
  const wav = path.join(p.dir, 'draft.wav');
  const pieces = [{ beat: 2, srcFrame: 0, durFrames: 30, startFrame: 95 }];
  const r = preview(p.ctx(), { run: () => {}, voiceOverride: { file: wav, pieces, warnings: ['a note'] } });
  assert.equal(r.voice, 1);
  assert.deepEqual(r.warnings, ['a note']);
  const calls = [];
  preview(p.ctx(), { run: (a) => calls.push(a), voiceOverride: { file: wav, pieces } });
  const mix = calls.at(-1);
  assert.equal(mix[mix.indexOf('-i', mix.indexOf('-i') + 1) + 1], wav);
  assert.match(mix[mix.indexOf('-filter_complex') + 1], /atrim=start=0:duration=1,/);
});

test('with a voice override a draft-voice sidecar is written next to the output; without one there is none', { skip, timeout: 120000 }, () => {
  const p = project();
  const r = preview(p.ctx(), { run: () => {}, voiceOverride: { file: path.join(p.dir, 'draft.wav'), pieces: [] } });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${r.dest}.draft-voice.json`, 'utf8')), { draftVoice: true });
  const r2 = preview(project().ctx(), { run: () => {} });
  assert.equal(fs.existsSync(`${r2.dest}.draft-voice.json`), false);
});

test('a normal preview after a draft one removes the stale draft-voice sidecar', { skip, timeout: 120000 }, () => {
  const p = project();
  const r = preview(p.ctx(), { run: () => {}, voiceOverride: { file: path.join(p.dir, 'd.wav'), pieces: [] } });
  assert.ok(fs.existsSync(`${r.dest}.draft-voice.json`));
  preview(p.ctx(), { run: () => {} });
  assert.equal(fs.existsSync(`${r.dest}.draft-voice.json`), false);
});

test('partStarts and partLens are preview seconds per beat and sum to the length', { skip, timeout: 120000 }, () => {
  const r = capture(project()).result;
  assert.deepEqual(r.partLens, [3, 2, 2]);
  assert.deepEqual(r.partStarts, [0, 3, 5]);
  assert.equal(r.partStarts.at(-1) + r.partLens.at(-1), r.seconds);
});

test('a picture beat is silent: a render with its own sound does not play under the draft voice', { skip, timeout: 120000 }, () => {
  const p = project();
  const render = path.join(p.dir, 'loud.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=2', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', render]);
  const base = capture(p);
  const alt = capture(p, { pictureFor: (i) => (i === 1 ? { file: render } : null) });
  assert.match(base.calls[1].join(' '), /\[0:a\]/);
  const a = alt.calls[1].join(' ');
  assert.doesNotMatch(a, /\[0:a\]/);
  assert.match(a, /anullsrc/);
});

test('the draft-voice sidecar exists before the mix runs', { skip, timeout: 120000 }, () => {
  const p = project();
  const dest = path.join(p.dir, 'out.mp4');
  let seen = null;
  const pieces = [{ beat: 2, srcFrame: 0, durFrames: 30, startFrame: 95 }];
  preview(p.ctx(), { out: dest, voiceOverride: { file: path.join(p.dir, 'd.wav'), pieces }, run: (args) => { if (args.at(-1) === dest) seen = fs.existsSync(`${dest}.draft-voice.json`); } });
  assert.equal(seen, true);
});

test('a missing picture file names the beat', { skip, timeout: 120000 }, () => {
  const p = project();
  assert.throws(() => preview(p.ctx(), { run: () => {}, pictureFor: (i) => (i === 1 ? { file: path.join(p.dir, 'gone.png') } : null) }), /beat 2.*picture.*gone\.png/s);
});

const streams = (file) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);

test('a jpg source on a cut beat plays as a still clip of the beat length, with a picture (bug 20261209-224000-0e54)', { skip, timeout: 120000 }, () => {
  const p = project();
  const jpg = path.join(p.dir, 'steam.jpg');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180', '-frames:v', '1', jpg]);
  const raw = JSON.parse(fs.readFileSync(path.join(p.root, 'cut.json'), 'utf8'));
  raw.media.J = jpg;
  // a nonzero in is what left the old part with no picture: -ss past the one frame
  raw.beats[1] = { label: 'Steam', src: 'J', in: 4, dur: 2 };
  fs.writeFileSync(path.join(p.root, 'cut.json'), JSON.stringify(raw));
  for (const useFocus of [false, true]) {
    fs.rmSync(path.join(p.config.paths.output, 'preview', 'parts'), { recursive: true, force: true });
    const r = preview(p.ctx(), { height: 180, useFocus });
    assert.ok(Math.abs(r.partLens[1] - 2) < 1e-9);
    const dir = path.join(p.config.paths.output, 'preview', 'parts');
    const parts = fs.readdirSync(dir).filter((f) => f.endsWith('.mov') && f !== 'joined.mov');
    for (const f of parts) assert.ok(streams(path.join(dir, f)).includes('video'), `${f} has a video stream`);
    assert.ok(Math.abs(durOf(r.dest) - 7) < 0.3, `whole preview ${durOf(r.dest)}`);
  }
});

test('a draft whose last line spans the last two beats keeps its sound as long as its picture, with a jpg beat in it (bug 20261209-224213-776f)', { skip, timeout: 120000 }, () => {
  const p = project();
  const jpg = path.join(p.dir, 'steam.jpg');
  ff(['-f', 'lavfi', '-i', 'color=c=0x804020:s=320x180', '-frames:v', '1', jpg]);
  const raw = JSON.parse(fs.readFileSync(path.join(p.root, 'cut.json'), 'utf8'));
  raw.media.J = jpg;
  raw.beats[1] = { label: 'Steam', src: 'J', in: 4, dur: 4 };
  fs.writeFileSync(path.join(p.root, 'cut.json'), JSON.stringify(raw));
  const wav = path.join(p.dir, 'draft.wav');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=300:d=3', '-ar', '48000', '-ac', '2', wav]);
  // one line that starts in the second beat and runs into the last one
  const pieces = [{ beat: 2, srcFrame: 0, durFrames: 90, startFrame: 3 * 30 + 15 }];
  const r = preview(p.ctx(), { height: 180, voiceOverride: { file: wav, pieces, warnings: [] } });
  const dur = (s) => Number(spawnSync('ffprobe', ['-v', 'error', '-select_streams', s, '-show_entries', 'stream=duration', '-of', 'csv=p=0', r.dest], { encoding: 'utf8' }).stdout);
  assert.ok(Math.abs(dur('a') - dur('v')) < 0.1, `sound ${dur('a')} s, picture ${dur('v')} s`);
  assert.ok(Math.abs(dur('v') - 9) < 0.2);
});

test('a part with no picture is refused, not joined', { skip, timeout: 120000 }, () => {
  const p = project();
  assert.throws(() => preview(p.ctx(), {
    height: 180,
    run: (args) => {
      const out = args.at(-1);
      // stands in for the old failure: ffmpeg wrote a sound-only part
      ff(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', '-c:a', 'pcm_s16le', out]);
    },
  }), /no picture/);
});
