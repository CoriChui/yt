import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkGlossary, levenshtein, parseGlossary, wordsFromWhisper } from '../lib/whisper.mjs';

const tok = (text, from, to) => ({ text, offsets: { from, to } });

test('wordsFromWhisper glues sub-word tokens and skips special ones', () => {
  const json = { transcription: [{ tokens: [tok('[_BEG_]', 0, 0), tok(' Ket', 130, 400), tok('tle', 400, 520), tok('wick', 520, 630), tok(' is', 630, 760), tok('.', 760, 770), tok('[_TT_50]', 770, 770)] }, { tokens: [tok(' Next', 900, 1100)] }, { tokens: [tok(' [BLANK_AUDIO]', 1100, 1200)] }] };
  assert.deepEqual(wordsFromWhisper(json), [
    { word: 'Kettlewick', start: 0.13, end: 0.63 },
    { word: 'is.', start: 0.63, end: 0.77 },
    { word: 'Next', start: 0.9, end: 1.1 },
  ]);
});

const dtwTok = (text, from, to, dtw) => ({ text, offsets: { from, to }, t_dtw: dtw });

test('wordsFromWhisper with offsetSec: a start is the previous token DTW time plus the offset', () => {
  const json = { transcription: [
    { tokens: [dtwTok('[_BEG_]', 0, 0, -1), dtwTok(' the', 100, 300, 46)] },
    { tokens: [dtwTok(' quick', 300, 900, 136), dtwTok('er', 900, 950, 150)] },
    { tokens: [dtwTok(' fox', 950, 1900, 200)] },
  ] };
  const w = wordsFromWhisper(json, { offsetSec: 0.14 });
  assert.deepEqual(w.map((x) => x.word), ['the', 'quicker', 'fox']);
  assert.equal(w[0].start, 0.1, 'the first word has no previous token, so it keeps its plain start');
  assert.equal(w[1].start, 0.6, 'previous DTW 0.46 + 0.14');
  assert.equal(w[2].start, 1.64, 'previous token er: DTW 1.5 + 0.14');
  assert.equal(w[2].end, 1.9);
});

test('wordsFromWhisper: start never passes the word end or goes below zero', () => {
  const json = { transcription: [{ tokens: [dtwTok(' a', 0, 100, 5), dtwTok(' b', 100, 200, 400)] }, { tokens: [dtwTok(' c', 200, 300, 10)] }] };
  const w = wordsFromWhisper(json, { offsetSec: -0.5 });
  assert.equal(w[1].start, 0, 'clamped at zero');
  assert.ok(w[2].start < w[2].end);
});

test('wordsFromWhisper falls back to plain starts when t_dtw is missing or -1', () => {
  const noDtw = { transcription: [{ tokens: [tok(' one', 100, 400), tok(' two', 500, 800)] }] };
  const minus = { transcription: [{ tokens: [dtwTok(' one', 100, 400, -1), dtwTok(' two', 500, 800, -1)] }] };
  const plain = wordsFromWhisper(noDtw);
  assert.deepEqual(wordsFromWhisper(noDtw, { offsetSec: 0.14 }), plain);
  assert.deepEqual(wordsFromWhisper(minus, { offsetSec: 0.14 }), plain);
  // one word whose previous token has no DTW time falls back alone
  const mixed = { transcription: [{ tokens: [dtwTok(' one', 100, 400, -1), dtwTok(' two', 500, 800, 60), dtwTok(' three', 800, 1000, 90)] }] };
  const m = wordsFromWhisper(mixed, { offsetSec: 0.14 });
  assert.equal(m[1].start, 0.5, 'previous token had no DTW time');
  assert.equal(m[2].start, 0.74, 'previous DTW 0.6 + 0.14');
});

test('levenshtein', () => {
  assert.equal(levenshtein('kitten', 'sitting'), 3);
  assert.equal(levenshtein('', 'abc'), 3);
});

test('checkGlossary: found, missing, and likely mishearings incl. split words', () => {
  const words = ['We', 'opened', 'Rezolve', 'then', 'kettle', 'wick', 'and', 'Zellij', 'in', 'OBS.'].map((word, i) => ({ word, start: i, end: i + 0.5 }));
  const g = checkGlossary(['Zellij', 'OBS', 'Resolve', 'Kettlewick', 'REA'], words);
  assert.deepEqual(g.found.map((f) => f.term), ['Zellij', 'OBS']);
  assert.deepEqual(g.missing.map((m) => m.term), ['Resolve', 'Kettlewick', 'REA']);
  assert.equal(g.missing[0].likely[0].heard, 'Rezolve');
  assert.equal(g.missing[1].likely[0].heard, 'kettle wick');
  assert.equal(g.missing[2].likely.length, 0);
});

test('parseGlossary skips blanks and comments', () => {
  assert.deepEqual(parseGlossary('Kettlewick\n\n# note\n 2048 \n'), ['Kettlewick', '2048']);
});

test('the first word after a 0.5 s pause starts where the voice comes back, within 50 ms, not at the end of the line before', async () => {
  const { onsetAfterPause, windowLevels } = await import('../lib/onset.mjs');
  // a voice: speech 0 to 1.5 s, a pause, the next line's voice from 2.0 s (onset), to 3 s
  const rate = 16000;
  const x = new Float32Array(rate * 3);
  for (let i = 0; i < x.length; i++) {
    const t = i / rate;
    x[i] = t < 1.5 || t >= 2.0 ? 0.3 * Math.sin(2 * Math.PI * 200 * t) : 0.0005 * Math.sin(2 * Math.PI * 50 * t);
  }
  const db = windowLevels(x, rate);
  // whisper's tokens: "line" ends with DTW at 1.45 s; "Next" has its own DTW at 2.15 s (within the word)
  const json = { transcription: [{ tokens: [dtwTok(' One', 0, 600, 20), dtwTok(' line.', 600, 1500, 145), dtwTok(' Next', 1500, 2300, 215), dtwTok(' word', 2300, 2600, 240)] }] };
  const plain = wordsFromWhisper(json, { offsetSec: 0.13 });
  assert.ok(plain[2].start < 1.7, 'without the fix the first word sits at the end of the line before');
  const fixed = wordsFromWhisper(json, { offsetSec: 0.13, onsetAfter: (t0, t1) => onsetAfterPause(db, t0, t1) });
  assert.ok(Math.abs(fixed[2].start - 2.0) <= 0.05, `starts at ${fixed[2].start}`);
  // words inside the line keep the DTW rule
  assert.equal(fixed[3].start, plain[3].start);
  assert.equal(fixed[1].start, plain[1].start);
});
