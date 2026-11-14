import { test } from 'node:test';
import assert from 'node:assert/strict';

import { assignTakes, lineRegion, lineStretch, slug, speechSpan, voicedSpans } from '../lib/lines.mjs';


test('slug keeps the part before the colon, file-safe', () => {
  assert.equal(slug('ENDING 5a: Room 5 got me'), 'ending-5a');
  assert.equal(slug('v1 next to v4'), 'v1-next-to-v4');
  assert.equal(slug('::'), 'line');
});

test('speechSpan finds where the voice starts and ends', () => {
  const rate = 1000;
  const x = new Float32Array(3000);
  for (let i = 1000; i < 2000; i++) x[i] = 0.5 * Math.sin(i / 3);
  const s = speechSpan(x, rate);
  assert.ok(Math.abs(s.start - 1.0) < 0.03, `start ${s.start}`);
  assert.ok(Math.abs(s.end - 2.0) < 0.03, `end ${s.end}`);
  assert.ok(s.peakDb > -7 && s.peakDb < -5);
  assert.equal(speechSpan(new Float32Array(500), rate), null);
});

const L3 = [
  { n: 1, slug: 'a', slotStart: 1, slotEnd: 3 },
  { n: 2, slug: 'b', slotStart: 3.5, slotEnd: 5 },
  { n: 3, slug: 'c', slotStart: 10, slotEnd: 12 },
];

test('lineRegion runs from just before the slot to the next slot, at most 8 s past its own', () => {
  assert.deepEqual(lineRegion(L3, 0), [0.5, 3.45]);
  assert.deepEqual(lineRegion(L3, 1), [3, 9.95]);
  assert.deepEqual(lineRegion(L3, 2), [9.5, 20]);
});

test('assignTakes picks the newest segment that covers a line, and an approved line keeps its take', () => {
  const segs = [
    { file: 'a.wav', offset: 0, dur: 15 },    // the first full pass
    { file: 'b.wav', offset: 2.5, dur: 3 },   // a retake of line 2 only
    { file: 'c.wav', offset: 0.4, dur: 2 },   // stopped before line 1 ended: holds nothing
  ];
  const got = assignTakes(L3, segs);
  assert.equal(got[1].file, 'a.wav');
  assert.equal(got[2].file, 'b.wav');
  assert.equal(got[3].file, 'a.wav');
  const pinned = assignTakes(L3, [...segs, { file: 'd.wav', offset: 2, dur: 10 }], { b: 'b.wav' });
  assert.equal(pinned[2].file, 'b.wav');
  assert.equal(pinned[2].approved, true);
  assert.equal(pinned[1].file, 'a.wav');
  assert.equal(assignTakes(L3, [])[1], undefined);
});

test('a reset line ignores the segments recorded before its reset', () => {
  const segs = [{ file: 'a.wav', offset: 0, dur: 15 }, { file: 'b.wav', offset: 9, dur: 5 }];
  const got = assignTakes(L3, segs, {}, { a: 2, c: 1 });
  assert.equal(got[1], undefined);          // reset after both segments: no take
  assert.equal(got[2].file, 'a.wav');       // untouched
  assert.equal(got[3].file, 'b.wav');       // reset after a.wav: only b.wav counts
});

test('voicedSpans finds the voiced stretches on the timeline and joins short gaps', () => {
  const rate = 1000, x = new Float32Array(4000);
  for (let i = 500; i < 1000; i++) x[i] = 0.3;
  for (let i = 1100; i < 1500; i++) x[i] = 0.3;   // 0.1 s gap: joined
  for (let i = 3000; i < 3500; i++) x[i] = 0.3;
  assert.deepEqual(voicedSpans(x, rate, 10), [[10.5, 11.5], [13, 13.5]]);
});

test('a short re-take with voice in a line is that line\'s newest take; picking or approving chooses another', () => {
  const segs = [
    { file: 'long.wav', offset: 0, dur: 15, voiced: [[1, 3], [3.6, 4.9], [10, 12]] },
    { file: 'short.wav', offset: 3.2, dur: 2, voiced: [[3.5, 5]] },      // a re-take of line 2 alone, too short to cover its stretch
    { file: 'empty.wav', offset: 0, dur: 4, voiced: [] },                  // a take where nothing was said
  ];
  const got = assignTakes(L3, segs);
  assert.equal(got[1].file, 'long.wav');                  // the empty take is not a take of line 1
  assert.equal(got[2].file, 'short.wav');
  assert.deepEqual(got[2].takes, ['long.wav', 'short.wav']);
  assert.equal(assignTakes(L3, segs, {}, {}, { b: 'long.wav' })[2].file, 'long.wav');
  assert.equal(assignTakes(L3, segs, { b: 'long.wav' })[2].approved, true);
});

test('a breath or click near a line is not a take of it', () => {
  const segs = [
    { file: 'good.wav', offset: 0, dur: 6, voiced: [[1, 3]] },
    { file: 'blip.wav', offset: 0, dur: 6, voiced: [[3.4, 3.45]] },   // inside line 1's stretch, after its slot
  ];
  assert.equal(assignTakes(L3, segs)[1].file, 'good.wav');
  assert.deepEqual(assignTakes(L3, segs)[1].takes, ['good.wav']);
});
