import assert from 'node:assert/strict';
import test from 'node:test';

import { contentWords, draftFlags, highlightVoice, readCaptions, spokenDuring } from '../lib/qa-voice.mjs';

const SRT = `1
00:00:21,650 --> 00:00:23,525
REA kept the startup code.

2
00:00:23,525 --> 00:00:25,775
Its own tool read the rest.
`;
const caps = readCaptions(SRT);

test('captions are read with their timing and the lines running inside a window are found', () => {
  assert.equal(caps.length, 2);
  assert.ok(Math.abs(caps[0].from - 21.65) < 1e-9 && Math.abs(caps[1].to - 25.775) < 1e-9);
  assert.deepEqual(spokenDuring(caps, 21.4, 23.5).map((c) => c.text), ['REA kept the startup code.']);
});

test('content words: filler out, small numbers as words, plurals folded', () => {
  assert.deepEqual([...contentWords('6 of 6 traces')].sort(), ['six', 'trace']);
  assert.ok(contentWords("the 7 published traces").has('seven'));
});

test('a highlight whose target shares a word with the voice in its window passes', () => {
  const beats = [{ n: 1, label: 'a', start: 21.4, end: 23.5, fx: { target: 'use REA for the reset path' } }];
  assert.deepEqual(highlightVoice(beats, caps), []);
});

test('a highlight on text the voice is not talking about is flagged, with what is said', () => {
  // the old beat 8: "python3 dis.py" lit while the voice said "REA kept the startup code"
  const beats = [{ n: 1, label: 'a', start: 21.4, end: 23.5, fx: { target: 'python3 dis.py' } }];
  const f = highlightVoice(beats, caps);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'highlight-voice');
  assert.equal(f[0].severity, 'warn');
  assert.match(f[0].evidence, /python3 dis\.py/);
  assert.match(f[0].evidence, /REA kept the startup code/);
});

test('"about" names what a highlight stands for, and is what gets compared', () => {
  const lit = { n: 2, label: 'b', start: 23.5, end: 25.8, fx: { target: 'echo ==; python3 dis.py' } };
  assert.equal(highlightVoice([lit], caps).length, 1);
  assert.deepEqual(highlightVoice([{ ...lit, about: 'own tool' }], caps), []);
  assert.equal(highlightVoice([{ ...lit, about: 'something else' }], caps).length, 1);
});

test('silent stretches, beats without a highlight and pure clocks are left alone', () => {
  assert.deepEqual(highlightVoice([{ n: 1, label: 'a', start: 0, end: 5, fx: { target: 'anything' } }], caps), []);
  assert.deepEqual(highlightVoice([{ n: 1, label: 'a', start: 21.4, end: 23.5, fx: { zoom: true } }], caps), []);
  assert.deepEqual(highlightVoice([{ n: 1, label: 'a', start: 21.4, end: 23.5, fx: { target: '13:26:43' } }], caps), []);
});


test('draftFlags: in a draft build an unapproved voice line is a warning marked draft; every other error stays', () => {
  const flags = [
    { beat: 2, rule: 'voice-approved', severity: 'error', evidence: 'the voice line is not the approved one' },
    { beat: 3, rule: 'leak', severity: 'error', evidence: 'a token on screen' },
    { beat: 4, rule: 'voice-approved', severity: 'info', evidence: 'no approved voice list' },
  ];
  const out = draftFlags(flags);
  assert.equal(out[0].severity, 'warn');
  assert.match(out[0].evidence, /^draft: the voice line is not the approved one/);
  assert.equal(out[1].severity, 'error');
  assert.equal(out[2].severity, 'info');
});
