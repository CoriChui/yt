// musicSpeech: the timed voice's speech wins; with no voice timed, the draft spans of audio.music.draftSpeech; else null.
// The music clips duck under draft spans exactly as they do under a timed voice's words.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { musicClips } from '../../roughcut/lib/music.mjs';
import { dbAt, musicEnvelope } from '../lib/music-duck.mjs';
import { draftSpeechLine, musicSpeech } from '../lib/speech.mjs';

const DUCK = { depthDb: -12, leadSec: 0.08, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };
const DYN = { enabled: false, dropBeforeSec: 0.5, returnAfterSec: 0.8, explainExtraDb: -4 };
const notTimed = () => { throw new Error('voice.file is set, but the voice is not timed yet: run yt audio retime'); };

const folder = (spans) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-speech-'));
  if (spans) fs.writeFileSync(path.join(root, 'draft.json'), JSON.stringify(spans));
  return root;
};
const cfg = (draftSpeech, voiceFile) => ({ audio: { music: draftSpeech ? { draftSpeech } : {} }, ...(voiceFile ? { voice: { file: voiceFile } } : {}) });

test('no setting and no voice: null; no setting and an untimed voice: still throws', () => {
  const root = folder();
  assert.equal(musicSpeech({ root, config: cfg(), raw: {}, read: {}, timedSpeech: () => null }), null);
  assert.throws(() => musicSpeech({ root, config: cfg(null, 'v.wav'), raw: {}, read: {}, timedSpeech: notTimed }), /not timed yet/);
});

test('draft spans are used when no voice is timed, sorted, relative to the video folder, and onDraft names the file', () => {
  const root = folder([{ start: 9, end: 11 }, { start: 2, end: 4 }]);
  const seen = [];
  const want = [{ start: 2, end: 4 }, { start: 9, end: 11 }];
  assert.deepEqual(musicSpeech({ root, config: cfg('draft.json'), raw: {}, read: {}, timedSpeech: () => null, onDraft: (f) => seen.push(f) }), want);
  assert.deepEqual(seen, [path.join(root, 'draft.json')]);
  // a voice set but not timed yet falls back to the draft too
  assert.deepEqual(musicSpeech({ root, config: cfg('draft.json', 'v.wav'), raw: {}, read: {}, timedSpeech: notTimed }), want);
  assert.match(draftSpeechLine(seen[0]), /music ducks under the draft speech in .*draft\.json, not the recorded voice/);
});

test('a timed voice always wins over the draft file, and its callback stays quiet', () => {
  const root = folder([{ start: 2, end: 4 }]);
  const timed = [{ start: 50, end: 51 }];
  let called = false;
  assert.deepEqual(musicSpeech({ root, config: cfg('draft.json', 'v.wav'), raw: {}, read: {}, timedSpeech: () => timed, onDraft: () => { called = true; } }), timed);
  assert.equal(called, false);
});

test('an error that is not "not timed yet" is not hidden by the draft file; a bad file is named', () => {
  const root = folder([{ start: 2, end: 4 }]);
  assert.throws(() => musicSpeech({ root, config: cfg('draft.json', 'v.wav'), raw: {}, read: {}, timedSpeech: () => { throw new Error('words.json is broken'); } }), /words.json is broken/);
  const bad = folder([{ start: 5, end: 4 }]);
  assert.throws(() => musicSpeech({ root: bad, config: cfg('draft.json'), raw: {}, read: {}, timedSpeech: () => null }), /must be a list of/);
  assert.throws(() => musicSpeech({ root: bad, config: cfg('missing.json'), raw: {}, read: {}, timedSpeech: () => null }), /could not be read/);
});

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

test('music clips duck under the draft spans, the same curve as under a timed voice', { skip }, () => {
  const root = folder([{ start: 5, end: 8 }]);
  const speech = musicSpeech({ root, config: cfg('draft.json'), raw: {}, read: {}, timedSpeech: () => null });
  const tone = path.join(root, 'tone.wav');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20:sample_rate=48000', '-ac', '2', '-y', tone]).status, 0);
  const cut = { fps: 30, media: { T: tone }, music: [{ src: 'T', from: 1, to: 1, gain: -8, fadeIn: 0.5, fadeOut: 1, inSec: 0, underVoice: true }], beats: [] };
  const placed = [{ ...cut.music[0], startSec: 0, durSec: 20 }];
  const clips = (sp) => musicClips(cut, placed, { mode: 'keyframes', form: 'db', speech: sp, duck: DUCK, dynamic: DYN, fps: 30, outDir: root });
  const ducked = clips(speech);
  const flat = clips(null);
  assert.notDeepEqual(ducked[0].points, flat[0].points, 'the draft spans change the curve');
  assert.deepEqual(ducked[0].points, clips([{ start: 5, end: 8 }])[0].points);
  // under the span the music sits at the duck depth below its gain; in the clear it is at its gain
  const curve = musicEnvelope(placed[0], speech, DUCK);
  assert.ok(Math.abs(dbAt(curve, 6.5) - (-8 - 12)) < 1e-6);
  assert.ok(Math.abs(dbAt(curve, 12) - -8) < 1e-6);
});
