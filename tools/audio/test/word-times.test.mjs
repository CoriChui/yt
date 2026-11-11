// The word hand-off: for each designed shot, the start of every script word on the timeline, as seconds from the shot start,
// written during the build to <output>/audio/word-times.json and read by the scenes as the `times` prop: a list of { word, at }.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readWordTimes, scriptWordTimes, shotWordTimes, timesProp, wordTimesFile, writeWordTimes } from '../lib/word-times.mjs';

/** Words one every 0.5 s from t0, 0.3 s long. */
const say = (text, t0 = 0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.5).toFixed(3), end: +(t0 + i * 0.5 + 0.3).toFixed(3) }));

test('scriptWordTimes: each written word gets the start of the word that said it, punctuation off', () => {
  const got = scriptWordTimes('It ran, then stopped.', say('it ran then stopped'));
  assert.deepEqual(got.map((w) => [w.word, w.start, w.end]), [['It', 0, 0.3], ['ran', 0.5, 0.8], ['then', 1, 1.3], ['stopped', 1.5, 1.8]]);
});

test('scriptWordTimes: a numeral said as words keeps one entry, at the first spoken word', () => {
  const got = scriptWordTimes('It ran 42 checks.', say('it ran forty two checks'));
  assert.deepEqual(got.map((w) => [w.word, w.start]), [['It', 0], ['ran', 0.5], ['42', 1], ['checks', 2]]);
});

test('scriptWordTimes: a misheard word takes the time of what was heard in its place, a skipped word has no time', () => {
  const got = scriptWordTimes('Open Kettlewick now please', say('open kettle wick now'));
  assert.deepEqual(got.map((w) => [w.word, w.start]), [['Open', 0], ['Kettlewick', 0.5], ['now', 1.5]]);
});

test('scriptWordTimes: nothing heard is an empty list', () => {
  assert.deepEqual(scriptWordTimes('Hello there', []), []);
});

const beats = [{ n: 1, start: 0, end: 4 }, { n: 2, start: 4, end: 10 }, { n: 3, start: 10, end: 12 }];
const raws = [{ voice: '' }, { voice: 'Open the timer.' }, { voice: 'Done.' }];

test('shotWordTimes: seconds from the shot start, through the voice piece of the beat', () => {
  const shots = [{ name: 'open', beat: 2 }, { name: 'plain', beat: 1 }];
  // the recording is 100 s ahead of the timeline here: recording 100.0 is timeline 4.25
  const got = shotWordTimes({ beats, raws, shots, words: [null, say('open the timer', 100), null], toTimeline: [null, (s) => s - 100 + 4.25, null] });
  assert.deepEqual(got, { open: { beat: 2, times: [{ word: 'Open', at: 0.25 }, { word: 'the', at: 0.75 }, { word: 'timer', at: 1.25 }] } });
});

test('shotWordTimes: a shot named by label start, and two shots on one beat', () => {
  const rawBeats = [{ label: 'Intro' }, { label: 'Timer rings', voice: 'Open the timer.' }];
  const b = [{ n: 1, start: 0, end: 4 }, { n: 2, start: 4, end: 10 }];
  const got = shotWordTimes({ beats: b, raws: rawBeats, shots: [{ name: 'a', beat: 'Timer' }, { name: 'b', beat: 2 }], words: [null, say('open the timer')], toTimeline: [null, (s) => s + 4] });
  assert.deepEqual(Object.keys(got), ['a', 'b']);
  assert.equal(got.a.times[0].at, 0);
});

test('shotWordTimes: a shot with its own times is left alone', () => {
  const got = shotWordTimes({ beats, raws, shots: [{ name: 'open', beat: 2, props: { times: [{ word: 'x', at: 1 }] } }], words: [null, say('open the timer'), null], toTimeline: [null, (s) => s + 4, null] });
  assert.deepEqual(got, {});
});

test('the file: write, read back, and the prop for a shot', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-times-'));
  const config = { paths: { output: dir } };
  assert.equal(readWordTimes(config), null);
  assert.equal(timesProp(config, 'open'), undefined);
  const shots = { open: { beat: 2, times: [{ word: 'Open', at: 0.25 }] } };
  const file = writeWordTimes(config, { voice: 'draft', shots });
  assert.equal(file, wordTimesFile(config));
  assert.equal(file, path.join(dir, 'audio', 'word-times.json'));
  const doc = readWordTimes(config);
  assert.equal(doc.voice, 'draft');
  assert.match(doc.note, /draft/);
  assert.deepEqual(timesProp(config, 'open'), [{ word: 'Open', at: 0.25 }]);
  assert.equal(timesProp(config, 'other'), undefined);
  fs.rmSync(dir, { recursive: true });
});
