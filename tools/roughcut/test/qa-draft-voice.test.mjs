// A draft voice can never reach a final: the gate refuses it, and no waiver (exact or by family) lets it through.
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
import { draftVoiceProblems } from '../../core/lib/draft-voice.mjs';
import { qa } from '../qa.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !ffmpegOk && 'no ffmpeg';
const ff = (args) => ffFixture(args);

function project(video = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dv-'));
  const out = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'gate', title: 'Gate try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: out }, ...video }));
  const clip = path.join(root, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  const prev = path.join(out, 'gate', 'preview');
  fs.mkdirSync(prev, { recursive: true });
  const preview = path.join(prev, 'cut-focus.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', preview]);
  const raw = { name: 'Gate try', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 }, { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  writeStamp(preview, cutStampOf({ raw, file, root }), { cut: file, clock: PREVIEW_CLOCK });
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  return { root, out: path.join(out, 'gate'), preview, file, raw, ctx, write: (r) => fs.writeFileSync(file, JSON.stringify(r)) };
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
const hits = (r) => r.flags.filter((f) => f.rule === 'draft-voice-in-final');

test('the rule is known, and never waivable by name or by family', () => {
  assert.ok(RULES.includes('draft-voice-in-final'));
  for (const a of ['draft-voice-in-final', 'draft', 'draft-voice', 'standin', 'standin-in-final']) {
    assert.ok(isNeverWaivable(a), a);
    const e = checkWaivers([{ n: 1, label: 'x', allow: [a], why: 'ok' }]);
    assert.ok(e.some((x) => x.rule === 'waiver' && /cannot be waived/.test(x.evidence)), a);
  }
  const kept = applyWaivers([{ beat: 1, t: 0, rule: 'draft-voice-in-final', severity: 'error', evidence: 'x' }], [{ n: 1, label: 'x', allow: ['draft'], why: 'ok' }]);
  assert.equal(kept.flags.length, 1);
  assert.equal(kept.waived.length, 0);
});

test('draftVoiceProblems: voice.file in the draft files, a marker beside the preview, a draft file in the cut', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dvp-'));
  const cfg = (file) => ({ voice: { file }, paths: { output: path.join(dir, 'out') } });
  assert.deepEqual(draftVoiceProblems({ config: cfg(path.join(dir, 'voice.wav')), root: dir }), []);
  assert.equal(draftVoiceProblems({ config: cfg(path.join(dir, 'out', 'audio', 'draft-sb-voice-ab12.wav')), root: dir }).length, 1);
  assert.equal(draftVoiceProblems({ config: cfg('out/audio/draft-voice.wav'), root: dir }).length, 1);
  const prev = path.join(dir, 'cut.mp4');
  fs.writeFileSync(`${prev}.draft-voice.json`, '{"draftVoice":true}');
  assert.equal(draftVoiceProblems({ config: {}, root: dir, previews: [prev] }).length, 1);
  assert.equal(draftVoiceProblems({ config: {}, root: dir, raw: { media: { V: '/o/audio/draft-sb-voice-1.wav' } } }).length, 1);
});

test('draftVoiceProblems reads only the cut list keys that name files: media, sfx files and voice.file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-dvk-'));
  const clean = { media: { A: '/o/raw/session.mp4' }, beats: [{ src: 'A', in: 0, dur: 1 }] };
  const check = (raw) => draftVoiceProblems({ config: {}, root: dir, raw });
  assert.equal(check({ ...clean, media: { A: '/o/raw/session.mp4', V: '~/Movies/x/audio/draft-voice.wav' } }).length, 1);
  assert.equal(check({ ...clean, sfx: [{ at: '0:01', file: 'draft-sb-voice-ab12.wav' }] }).length, 1);
  assert.equal(check({ ...clean, voice: { file: 'out/audio/draft-sb-voice-ab12.wav' } }).length, 1);
  // a label, a voice line, a note or a decision that only mentions the name is text, not a file
  const talk = structuredClone(clean);
  talk.name = 'draft-voice.wav test';
  talk.beats[0].label = 'why draft-voice.wav never ships';
  talk.beats[0].voice = 'The file draft-sb-voice-ab12.wav is only for the storyboard.';
  talk.beats[0].note = 'see draft-voice.words.json';
  talk.beats[0].qa = { allow: ['x'], why: 'mentions draft-voice.wav' };
  assert.deepEqual(check(talk), []);
});

test('the final gate refuses a draft voice file as voice.file, and a waiver cannot let it through', { skip, timeout: 120000 }, async () => {
  const p = project();
  assert.deepEqual(hits(await gate(p, { final: true })), []);
  const bad = project({ voice: { file: 'out/gate/audio/draft-sb-voice-ab12.wav' } });
  const r = await gate(bad, { final: true });
  assert.equal(hits(r).length, 1);
  assert.equal(hits(r)[0].severity, 'error');
  assert.equal(r.ok, false);
  for (const allow of [['draft-voice-in-final'], ['draft']]) {
    bad.raw.beats[0].qa = { allow, why: 'it is fine' };
    bad.write(bad.raw);
    const w = await gate(bad, { final: true });
    assert.equal(hits(w).length, 1, allow.join());
    assert.ok(w.flags.some((f) => f.rule === 'waiver'));
    assert.equal(w.ok, false);
  }
});

test('the final gate refuses a preview with a draft-voice marker; a normal gate does not look', { skip, timeout: 120000 }, async () => {
  const p = project();
  fs.writeFileSync(`${p.preview}.draft-voice.json`, '{"draftVoice":true}\n');
  const r = await gate(p, { final: true });
  assert.equal(hits(r).length, 1);
  assert.equal(r.ok, false);
  assert.deepEqual(hits(await gate(p)), []);
});
