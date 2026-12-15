// yt cut drop: beats go, and the sfx times, music beat numbers and voiceSpans that point at the cut move with them.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dropBeats, dropReport } from '../lib/cut-drop.mjs';

// ten beats of 2 s each (placeholder is the length), 30 fps
const beat = (i, extra = {}) => ({ label: `b${i}`, placeholder: 2, ...extra });
const cut = (extra = {}) => ({ fps: 30, width: 320, height: 180, beats: Array.from({ length: 10 }, (_, i) => beat(i + 1)), ...extra });

test('drops the beats by number or label, with their voice lines, and leaves the input alone', () => {
  const raw = cut();
  raw.beats[2].voice = 'Three.';
  const before = JSON.stringify(raw);
  const r = dropBeats(raw, ['3', 'b6']);
  assert.equal(JSON.stringify(raw), before);
  assert.deepEqual(r.raw.beats.map((b) => b.label), ['b1', 'b2', 'b4', 'b5', 'b7', 'b8', 'b9', 'b10']);
  assert.equal(r.seconds, 4);
  assert.equal(r.dropped[0].voice, 'Three.');
  assert.match(dropReport(r), /voice line dropped: "Three\."/);
  assert.match(dropReport(r), /yt voice clone apply/);
  assert.match(dropReport(dropBeats(cut(), ['2'])), /yt audio retime --write/);
});

test('an sfx cue after a dropped beat moves earlier by its length, one inside it goes, one before stays', () => {
  const r = dropBeats(cut({ sfx: [{ at: 1, file: 'a.wav' }, { at: 5, file: 'b.wav' }, { at: 13.5, file: 'c.wav' }, { at: '0:15', file: 'd.wav' }] }), ['3']);
  assert.deepEqual(r.raw.sfx.map((c) => [c.file, c.at]), [['a.wav', 1], ['c.wav', 11.5], ['d.wav', 13]]);
  assert.equal(r.sfxMoved, 2);
  assert.equal(r.sfxRemoved.length, 1);
  assert.equal(r.sfxRemoved[0].file, 'b.wav');
});

test('two dropped spans shift a late cue by both', () => {
  const r = dropBeats(cut({ sfx: [{ at: 18, file: 'a.wav' }] }), ['2', '8']);
  assert.equal(r.raw.sfx[0].at, 14);
});

test('music cues: beat numbers follow, a cue that lost its first or last beat is trimmed, one with none left goes', () => {
  const r = dropBeats(cut({ music: [{ src: 'm1', from: 3, to: 6 }, { src: 'm2', from: 7, to: 10 }, { src: 'm3', from: 4, to: 4 }, { src: 'm4', from: 1 }] }), ['3', '4']);
  const m = Object.fromEntries(r.raw.music.map((c) => [c.src, c]));
  assert.deepEqual([m.m1.from, m.m1.to], [3, 4]);
  assert.deepEqual([m.m2.from, m.m2.to], [5, 8]);
  assert.equal(m.m3, undefined);
  assert.equal(m.m4.from, 1);
  assert.equal(m.m4.to, undefined);
  assert.ok(r.music.some((x) => /m3/.test(x) && /removed/.test(x)));
});

test('voiceSpan of an earlier line shrinks by the dropped beats of its group, and goes when none is left', () => {
  const raw = cut();
  raw.beats[0].voice = 'One.';
  raw.beats[0].voiceSpan = 3;
  raw.beats[6].voice = 'Seven.';
  raw.beats[6].voiceSpan = 1;
  const r = dropBeats(raw, ['3', '8']);
  assert.equal(r.raw.beats[0].voiceSpan, 2);
  const seven = r.raw.beats.find((b) => b.label === 'b7');
  assert.equal(seven.voiceSpan, undefined);
  assert.equal(r.spans.length, 2);
  assert.equal(raw.beats[0].voiceSpan, 3);
});

test('a dropped line owner leaves its group voiceless, and the report says so', () => {
  const raw = cut();
  raw.beats[1].voice = 'Two.';
  raw.beats[1].voiceSpan = 2;
  const r = dropBeats(raw, ['2']);
  assert.ok(r.warnings.some((w) => /beat 2 .*3, 4/.test(w)));
});

test('a voiceContinues beat whose line owner went gets a warning', () => {
  const raw = cut();
  raw.beats[1].voice = 'Two.';
  raw.beats[2].voiceContinues = true;
  const r = dropBeats(raw, ['2']);
  assert.ok(r.warnings.some((w) => /continued the line of dropped beat 2/.test(w)));
});

test('new joins that step back in the same recording are named', () => {
  const raw = cut();
  raw.beats[0] = { ...raw.beats[0], src: 'REC', in: 10, dur: 2, placeholder: undefined };
  raw.beats[2] = { ...raw.beats[2], src: 'REC', in: 5, dur: 2, placeholder: undefined };
  raw.media = { REC: '/x.mp4' };
  const r = dropBeats(raw, ['2']);
  assert.equal(r.seams.length, 1);
  assert.match(r.seams[0].note.join(' '), /clock steps back/);
  assert.equal(r.seams[0].at, 2);
});

test('refuses a missing beat, no words, and an empty cut', () => {
  assert.throws(() => dropBeats(cut(), ['99']));
  assert.throws(() => dropBeats(cut(), []), /name the beats/);
  assert.throws(() => dropBeats(cut(), Array.from({ length: 10 }, (_, i) => String(i + 1))), /empty/);
});
