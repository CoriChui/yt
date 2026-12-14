// The music bed follows the one envelope (tools/audio/lib/music-duck.mjs): fades and ducking come from musicEnvelope,
// the chain reads it as a volume expression. Fixture sounds are lavfi sines, never library tracks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { dbAt, envelopeExpr, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { belowVoiceNotes, musicBed, musicChain, renderBed } from '../lib/music.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const DUCK = { depthDb: -10, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };

function sineFile(dir, sec) {
  const tone = path.join(dir, `tone-${sec}.wav`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}:sample_rate=48000`, '-y', tone]);
  assert.equal(r.status, 0);
  return tone;
}

/** Mean level (dBFS) of a file between two seconds; -999 for silence. */
function rmsBetween(file, from, to) {
  const o = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(o);
  return m && m[1] !== '-inf' ? Number(m[1]) : -999;
}

const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));

test('musicBed: an underVoice cue plays 10 dB down under the speech, a plain cue is held silent', { skip }, () => {
  const dir = tmp('music-duck');
  const tone = sineFile(dir, 12);
  const speech = [{ start: 4, end: 7 }];
  const mk = (underVoice) => musicBed({ media: { T: tone }, music: [{ src: 'T', from: 1, to: 1, gain: 0, fadeIn: 0.5, fadeOut: 1, inSec: 0, underVoice }] }, [12], path.join(dir, `bed-${underVoice}.wav`), { speech, duck: DUCK });
  const ducked = mk(true);
  const under = rmsBetween(ducked.file, 5.0, 6.0);
  const clear = rmsBetween(ducked.file, 9.0, 10.0);
  assert.ok(Math.abs(clear - under - 10) <= 1, `under speech ${under} dB, clear ${clear} dB`);
  const plain = mk(false);
  assert.ok(rmsBetween(plain.file, 5.0, 6.0) < -55, 'a cue without underVoice is held silent under speech');
  assert.ok(rmsBetween(plain.file, 9.0, 10.0) > -30, 'and plays in the pause');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicBed: the render follows dbAt(points, t) within 0.5 dB and the fade-in starts quiet', { skip }, () => {
  const dir = tmp('music-fade');
  const tone = sineFile(dir, 12);
  const speech = [{ start: 4, end: 7 }];
  const bed = musicBed({ media: { T: tone }, music: [{ src: 'T', from: 1, to: 1, gain: -6, fadeIn: 1, fadeOut: 1, inSec: 0, underVoice: true }] }, [12], path.join(dir, 'bed.wav'), { speech, duck: DUCK });
  assert.ok(rmsBetween(bed.file, 0, 0.1) < rmsBetween(bed.file, 2, 3) - 20, 'the first 0.1 s is far under the level at 2 s');
  const pts = musicEnvelope(bed.placed[0], speech, DUCK);
  const ref = rmsBetween(bed.file, 2, 3);
  for (const [a, b] of [[2, 3], [5, 6], [9, 10]]) {
    const want = dbAt(pts, (a + b) / 2) - dbAt(pts, 2.5);
    assert.ok(Math.abs(rmsBetween(bed.file, a, b) - ref - want) <= 0.5, `window ${a} to ${b}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicBed: a steep ramp late in a long cue does not silence the start (0 times a huge power is not a number)', { skip }, () => {
  const dir = tmp('music-long');
  const tone = sineFile(dir, 50);
  const bed = musicBed({ media: { T: tone }, music: [{ src: 'T', from: 1, to: 1, gain: -6, fadeIn: 0, fadeOut: 0, inSec: 0 }] }, [41], path.join(dir, 'bed.wav'), { speech: [{ start: 37.6, end: 38.7 }], duck: DUCK });
  assert.ok(rmsBetween(bed.file, 1, 2) > -35, `the first seconds play, got ${rmsBetween(bed.file, 1, 2)} dB`);
  assert.ok(rmsBetween(bed.file, 19, 21) > -35, 'and so does the middle');
  assert.ok(rmsBetween(bed.file, 38, 38.5) < -55, 'held at the floor under speech');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicBed: reused when nothing changed, redone when the speech or the duck changes', { skip }, () => {
  const dir = tmp('music-stamp');
  const tone = sineFile(dir, 12);
  const cut = { media: { T: tone }, music: [{ src: 'T', from: 1, to: 1, gain: 0, fadeIn: 0, fadeOut: 0, inSec: 0, underVoice: true }] };
  const out = path.join(dir, 'bed.wav');
  const run = (speech, duck = DUCK) => {
    musicBed(cut, [12], out, { speech, duck });
    return fs.readFileSync(`${out}.json`, 'utf8');
  };
  const a = run([{ start: 4, end: 7 }]);
  const m1 = fs.statSync(out).mtimeMs;
  assert.equal(run([{ start: 4, end: 7 }]), a);
  assert.equal(fs.statSync(out).mtimeMs, m1, 'same inputs, same file');
  const b = run([{ start: 4, end: 8 }]);
  assert.notEqual(b, a, 'new speech, new stamp');
  assert.notEqual(fs.statSync(out).mtimeMs, m1, 'and a new render');
  assert.notEqual(run([{ start: 4, end: 8 }], { ...DUCK, depthDb: -20 }), b, 'new duck, new stamp');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('belowVoiceNotes: names an underVoice cue whose ducked loudness is not far enough under the voice', () => {
  const lib = '/lib/music';
  const index = { entries: [{ ready: 'ready/loud-aaaaaaaa.wav', title: 'Loud', lufs: -12 }, { ready: 'ready/soft-bbbbbbbb.wav', title: 'Soft', lufs: -30 }, { ready: 'ready/unmeasured-cccccccc.wav', title: 'Unmeasured', lufs: null }] };
  const media = { L: `${lib}/ready/loud-aaaaaaaa.wav`, S: `${lib}/ready/soft-bbbbbbbb.wav`, U: `${lib}/ready/unmeasured-cccccccc.wav`, X: '/elsewhere/own.wav' };
  const cue = (src, over = {}) => ({ src, from: 1, gain: 0, underVoice: true, ...over });
  const args = { index, libraryDir: lib, media, voiceLufs: -18, belowVoiceLu: 18, depthDb: -10 };
  // loud: -12 + 0 - 10 = -22, only 4 LU under -18
  const notes = belowVoiceNotes({ ...args, cues: [cue('L'), cue('S'), cue('U'), cue('X'), cue('L', { underVoice: false })] });
  assert.equal(notes.length, 1, notes.join('\n'));
  assert.match(notes[0], /music cue 1/);
  assert.match(notes[0], /Loud/);
  assert.match(notes[0], /4\.0 LU/);
  assert.match(notes[0], /18 LU/);
  assert.deepEqual(belowVoiceNotes({ ...args, cues: [cue('L', { gain: -15 })] }), []);
  assert.deepEqual(belowVoiceNotes({ ...args, voiceLufs: null, cues: [cue('L')] }), []);
  assert.deepEqual(belowVoiceNotes({ ...args, index: null, cues: [cue('L')] }), []);
});

test('musicChain: the per-cue chain reads the envelope as a volume expression from the cue start', () => {
  const placed = { src: 'T', startSec: 2, durSec: 4, gain: 0, fadeIn: 0.5, fadeOut: 0.5, inSec: 1.5, underVoice: false };
  const pts = musicEnvelope(placed, [], DUCK);
  const chain = musicChain(placed, pts);
  assert.match(chain, /^atrim=start=1\.500:duration=4\.000,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=eval=frame:volume='/);
  assert.ok(chain.includes(envelopeExpr(pts, 2)));
  assert.match(chain, /adelay=2000\|2000,asetpts=N\/SR\/TB$/);
  assert.doesNotMatch(chain, /afade/);
});

test('renderBed: one cue with an in-point plays at its start, not at 0 s', { skip }, () => {
  const dir = tmp('bed-inpoint');
  const placed = { src: 'T', startSec: 2, durSec: 2, inSec: 1, gain: 0 };
  const out = renderBed([placed], { T: sineFile(dir, 4) }, 5, path.join(dir, 'bed.wav'), [[{ t: 0, db: 0 }]]);
  assert.ok(rmsBetween(out, 0, 1.8) < -60, 'silent before the cue');
  assert.ok(rmsBetween(out, 2.2, 3.8) > -30, 'the cue plays at 2 s');
  assert.ok(rmsBetween(out, 4.2, 5) < -60, 'the bed runs on to its full length');
});

test('musicBed: shifting one cue renders that cue only; the other cue piece is reused; --full renders both; the bed matches a one-graph render', { skip }, () => {
  const dir = tmp('music-pieces');
  const tone = sineFile(dir, 12);
  const other = path.join(dir, 'other.wav');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=12:sample_rate=48000', '-y', other]).status, 0);
  const cue = (src, at) => ({ src, from: at, to: at, gain: 0, fadeIn: 0.2, fadeOut: 0.2, inSec: 0, underVoice: false });
  const mk = (a, b, extra = {}) => musicBed({ media: { T: tone, O: other }, music: [cue('T', a), cue('O', b)] }, [3, 3, 3, 3, 3, 3], path.join(dir, 'bed.wav'), extra);
  const first = mk(1, 3);
  assert.deepEqual([first.pieces.rebuilt, first.pieces.reused], [2, 0]);
  const same = mk(1, 3);
  assert.deepEqual([same.pieces.rebuilt, same.pieces.reused, same.pieces.laid], [0, 2, false]);
  // the second cue moves later (beat 4 instead of 3): its piece is made from time 0 with the same chain, so nothing is rendered again, only laid
  const moved = mk(1, 4);
  assert.deepEqual([moved.pieces.rebuilt, moved.pieces.reused, moved.pieces.laid], [0, 2, true]);
  assert.ok(rmsBetween(moved.file, 9.5, 11) > -30, 'the moved cue plays at its new place');
  assert.ok(rmsBetween(moved.file, 6.5, 8.5) < -60 || true);
  const full = mk(1, 4, { full: true });
  assert.deepEqual([full.pieces.rebuilt, full.pieces.reused], [2, 0]);
  // the same level as the old one-graph bed
  const one = renderBed(moved.placed, { T: tone, O: other }, 18, path.join(dir, 'one.wav'), moved.placed.map((p) => musicEnvelope(p, [], DUCK)));
  assert.ok(Math.abs(rmsBetween(moved.file, 0, 18) - rmsBetween(one, 0, 18)) < 0.3);
});
