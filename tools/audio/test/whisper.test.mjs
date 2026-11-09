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
