import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LINE_MAX, DUR_MAX, splitCaptions, srtTime, toSrt, wrapLines } from '../lib/captions.mjs';

const timed = (text, per = 0.35) => text.split(' ').map((word, i) => ({ word, start: +(i * per).toFixed(3), end: +(i * per + per * 0.9).toFixed(3) }));

test('srtTime', () => {
  assert.equal(srtTime(0), '00:00:00,000');
  assert.equal(srtTime(3661.5), '01:01:01,500');
  assert.equal(srtTime(1.2345), '00:00:01,235');
});

test('wrapLines: short stays one line, long splits in two under the limit', () => {
  assert.deepEqual(wrapLines('short line'), ['short line']);
  const lines = wrapLines('the build never got the original files and it still matched');
  assert.equal(lines.length, 2);
  assert.ok(lines.every((l) => l.length <= LINE_MAX));
  assert.equal(wrapLines('x'.repeat(30) + ' ' + 'y'.repeat(30) + ' ' + 'z'.repeat(30)), null);
});

test('splitCaptions: limits hold, no word is split or lost, breaks land on sentence ends', () => {
  const text = 'We built the timer one test at a time. The first slice was the clock and the input. Then came the countdown, and after that the ring at zero, and finally the pause key with the help text and the exit code.';
  const words = timed(text);
  const cues = splitCaptions(words);
  for (const c of cues) {
    assert.ok(c.lines.length <= 2);
    assert.ok(c.lines.every((l) => l.length <= LINE_MAX), c.lines.join('|'));
    assert.ok(c.end - c.start >= 1 - 1e-9 && c.end - c.start <= DUR_MAX);
  }
  assert.equal(cues.map((c) => c.lines.join(' ')).join(' '), text);
  assert.ok(cues[0].lines.join(' ').endsWith('time.'));
});

test('splitCaptions: a long run with no punctuation still stays inside 7 s', () => {
  const cues = splitCaptions(timed('and then it went on and on without a single stop for a very long time while the voice kept going and going', 0.6));
  assert.ok(cues.length > 1);
  assert.ok(cues.every((c) => c.end - c.start <= DUR_MAX));
});

test('splitCaptions: a too-short sentence joins the next one, a lone short cue is held for a second', () => {
  const words = [{ word: 'Yes.', start: 0, end: 0.3 }, { word: 'Next', start: 0.5, end: 0.8 }, { word: 'one.', start: 0.8, end: 1.5 }];
  const cues = splitCaptions(words);
  assert.equal(cues.length, 1);
  assert.equal(cues[0].lines.join(' '), 'Yes. Next one.');
  assert.equal(splitCaptions([{ word: 'Hi.', start: 2, end: 2.3 }])[0].end, 3);
});

test('toSrt numbers cues and joins lines', () => {
  const srt = toSrt([{ start: 0, end: 1.5, lines: ['a', 'b'] }, { start: 2, end: 3, lines: ['c'] }]);
  assert.equal(srt, '1\n00:00:00,000 --> 00:00:01,500\na\nb\n\n2\n00:00:02,000 --> 00:00:03,000\nc\n');
});
