// yt audio picture: every number and name the voice says is on screen from beforeSec before the word to afterSec after it.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkVoicePicture, draftLines, draftSpeech, linesHash, saidTargets, shotTexts } from '../lib/picture-sync.mjs';

const config = { picture: { ignoreWords: ['I'] }, story: { numberAllow: ['{number} (?:times|frames) (?:a|per) second'] }, audio: { pictureSync: { beforeSec: 0.5, afterSec: 1, ocrStepSec: 0.5, level: 'error' } } };

/** Words one every 0.5 s from t0, 0.3 s long. */
const say = (text, t0 = 0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.5).toFixed(3), end: +(t0 + i * 0.5 + 0.3).toFixed(3) }));
const identity = (sec) => sec;

const beat = (over = {}) => ({ n: 1, label: 'Result', start: 0, end: 10, kind: 'graphic', ...over });

test('saidTargets: a number said as words or digits gets the time of its words', () => {
  const words = say('it ran forty two checks and 7 passed');
  const t = saidTargets({ voice: 'It ran forty two checks and 7 passed.', words, config });
  assert.deepEqual(t.map((x) => [x.kind, x.value, x.start, x.end]), [['number', 42, 1, 1.8], ['number', 7, 3, 3.3]]);
});

test('saidTargets: a plain rate from numberAllow needs no picture, a lone one is no number', () => {
  const words = say('it ticks sixty times a second one at a time');
  assert.deepEqual(saidTargets({ voice: 'It ticks sixty times a second one at a time.', words, config }), []);
});

test('saidTargets: a name that is not at the start of a sentence, and a code span', () => {
  const words = say('then yt audio checks the Kettlewick log');
  const t = saidTargets({ voice: 'Then `yt audio` checks the Kettlewick log.', words, config });
  assert.deepEqual(t.map((x) => [x.kind, x.value, x.start]), [['name', 'yt audio', 0.5], ['name', 'Kettlewick', 2.5]]);
});

test('saidTargets: the same number said twice is two targets', () => {
  const words = say('forty two then forty two again');
  assert.equal(saidTargets({ voice: 'Forty two then forty two again.', words, config }).length, 2);
});

test('shotTexts: static text is there from 0, a Lines item from its reveal time, and a Lines item with no at follows the default steps', () => {
  const shot = { composition: 'Lines', props: { heading: 'Result', lines: [{ text: 'first' }, { text: '42 checks', at: 3 }, { text: 'last' }] } };
  const got = shotTexts(shot);
  assert.deepEqual(got.map((x) => [x.text, x.at]), [['Result', 0], ['first', 0.25], ['42 checks', 3], ['last', 1.85]]);
});

test('shotTexts: a number prop counts, a timing number does not', () => {
  const got = shotTexts({ composition: 'Card', props: { num: 42, lines: [{ text: 'x', at: 7 }] } });
  assert.ok(got.some((x) => x.text === '42'));
  assert.ok(!got.some((x) => x.text === '7'));
});

test('designed beat: the number is drawn from the start, so it passes', async () => {
  const r = await checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config,
    shotsOf: () => [{ composition: 'Lines', props: { lines: [{ text: '42 checks', at: 0 }] } }],
  });
  assert.deepEqual(r.problems, []);
  assert.equal(r.checked, 1);
});

test('designed beat: the number comes in after the window ends, so it fails as late', async () => {
  const r = await checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config,
    shotsOf: () => [{ composition: 'Lines', props: { lines: [{ text: '42 checks', at: 4 }] } }],
  });
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0].message, /beat 1 "Result" at 0:00\.0/);
  assert.match(r.problems[0].message, /"forty two" said at 0:01\.0/);
  assert.match(r.problems[0].message, /on screen only from 0:04\.0, after 0:02\.8/);
  assert.equal(r.problems[0].level, 'error');
});

test('designed beat: the number is never drawn, and what is drawn is named', async () => {
  const r = await checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config,
    shotsOf: () => [{ composition: 'Lines', props: { lines: [{ text: 'all green', at: 0 }] } }],
  });
  assert.match(r.problems[0].message, /not on screen/);
  assert.match(r.problems[0].message, /on screen instead: "all green"/);
});

test('the window starts 0.5 s before the word: a number drawn just before it is fine', async () => {
  const mk = (at) => checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config,
    shotsOf: () => [{ composition: 'Lines', props: { lines: [{ text: '42 checks', at }] } }],
  });
  assert.deepEqual((await mk(2.7)).problems, []); // word ends 1.8, window ends 2.8
  assert.equal((await mk(3.4)).problems.length, 1);
});

test('window sizes come from config', async () => {
  const wide = { ...config, audio: { pictureSync: { ...config.audio.pictureSync, afterSec: 3 } } };
  const r = await checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config: wide,
    shotsOf: () => [{ composition: 'Lines', props: { lines: [{ text: '42 checks', at: 4 }] } }],
  });
  assert.deepEqual(r.problems, []);
});

test('the picture can be the neighbouring beat when the window reaches it', async () => {
  const beats = [beat({ n: 1, start: 0, end: 2.5 }), beat({ n: 2, label: 'Next', start: 2.5, end: 8 })];
  const r = await checkVoicePicture({
    beats, raws: [{ voice: 'It ran forty two checks.' }, {}], words: [say('it ran forty two checks'), []], toTimeline: [identity, identity], config,
    shotsOf: (b) => (b.n === 2 ? [{ composition: 'Card', props: { lines: [{ text: '42 checks', at: 0 }] } }] : []),
  });
  assert.deepEqual(r.problems, []);
});

test('footage beat: OCR in the window decides, and a read of other text fails with that text', async () => {
  const footage = beat({ kind: 'clip', label: 'Run' });
  const ok = await checkVoicePicture({
    beats: [footage], raws: [{ voice: 'Then the Timer shows.' }], words: [say('then the timer shows')], toTimeline: [identity], config,
    shotsOf: () => [], footageText: async () => [{ t: 1, text: 'TIMER 00:05' }],
  });
  assert.deepEqual(ok.problems, []);
  const bad = await checkVoicePicture({
    beats: [footage], raws: [{ voice: 'Then the Timer shows.' }], words: [say('then the timer shows')], toTimeline: [identity], config,
    shotsOf: () => [], footageText: async () => [{ t: 1, text: 'npm test' }],
  });
  assert.match(bad.problems[0].message, /"timer" said at 0:01\.0/);
  assert.match(bad.problems[0].message, /on screen instead: "npm test"/);
});

test('footage beat: numbersShown and held text count for the whole beat', async () => {
  const footage = beat({ kind: 'clip', numbersShown: ['42'] });
  const r = await checkVoicePicture({
    beats: [footage], raws: [{ voice: 'It ran forty two checks.', numbersShown: ['42'] }], words: [say('it ran forty two checks')], toTimeline: [identity], config,
    shotsOf: () => [], footageText: async () => [],
  });
  assert.deepEqual(r.problems, []);
});

test('footage beat: namesShown counts for a logo OCR cannot read, heard as a number or a name', async () => {
  const footage = beat({ kind: 'clip', label: 'Icons' });
  const run = (raw) => checkVoicePicture({
    beats: [footage], raws: [{ voice: 'A city with Three.js.', ...raw }], words: [say('a city with 3.js')], toTimeline: [identity], config,
    shotsOf: () => [], footageText: async () => [],
  });
  assert.ok((await run({})).problems.length >= 1);
  assert.deepEqual((await run({ namesShown: ['Three.js'] })).problems, []);
});

test('a beat with no voice, or a line not heard, is skipped', async () => {
  const r = await checkVoicePicture({ beats: [beat()], raws: [{}], words: [null], toTimeline: [null], config, shotsOf: () => [] });
  assert.deepEqual(r, { problems: [], checked: 0 });
});

test('level warn in config makes warnings', async () => {
  const warn = { ...config, audio: { pictureSync: { ...config.audio.pictureSync, level: 'warn' } } };
  const r = await checkVoicePicture({
    beats: [beat()], raws: [{ voice: 'It ran forty two checks.' }], words: [say('it ran forty two checks')], toTimeline: [identity], config: warn, shotsOf: () => [],
  });
  assert.equal(r.problems[0].level, 'warn');
});

test('saidTargets: a name the transcript split in two words is found, with the time of both', () => {
  const t = saidTargets({ voice: 'It runs on the Kettlewick, fast.', words: say('it runs on the kettle wick fast'), config });
  assert.deepEqual(t.map((x) => [x.value, x.said, x.start, x.end]), [['Kettlewick', 'kettle wick', 2, 2.8]]);
});

test('saidTargets: the written text has no trailing punctuation', () => {
  const t = saidTargets({ voice: 'The score was forty two.', words: say('the score was 42.'), config });
  assert.equal(t[0].said, '42');
});

test('draftLines, draftSpeech and linesHash: the voiced lines of a cut, the text for say, and a hash that changes with any line or voice', () => {
  const raw = { beats: [{ voice: 'One.' }, {}, { voice: ' Two\n  three. ' }] };
  assert.deepEqual(draftLines(raw), ['One.', 'Two three.']);
  assert.equal(draftSpeech(['One.', 'Two.']), 'One. [[slnc 800]] Two.');
  assert.notEqual(linesHash(['a'], 'Samantha'), linesHash(['b'], 'Samantha'));
  assert.notEqual(linesHash(['a'], 'Samantha'), linesHash(['a'], 'Daniel'));
});

test('shotTexts: a Lines shot puts each line at its voice start, not at the QA step', () => {
  const lines = [{ text: 'first line' }, { text: 'second line' }];
  const times = [{ word: 'first', at: 1 }, { word: 'line', at: 1.4 }, { word: 'second', at: 4 }, { word: 'line', at: 4.4 }];
  const hf = shotTexts({ composition: 'Lines', engine: 'hyperframes', props: { lines, times } });
  const at = (list, t) => list.find((x) => x.text === t).at;
  assert.ok(at(hf, 'second line') > 3.5, `voice start, got ${at(hf, 'second line')}`);
  assert.equal(at(shotTexts({ composition: 'Lines', props: { lines } }), 'second line'), 1.05, 'with no voice times the line keeps the scene step');
});
