import { test } from 'node:test';
import assert from 'node:assert/strict';

import { follow, lineTimes, pitchSummary, pitchTrack, same, tokenize } from '../lib/follow.mjs';

const LINES = [
  { words: 'To copy that movement, my AI tried REA, the new reverse-engineering tool.'.split(' ') },
  { words: 'Mesen runs the cartridge.'.split(' ') },
  { words: 'Ghidra reads its code.'.split(' ') },
];

test('tokenize splits hyphenated words and remembers where lines start', () => {
  const { tokens, first } = tokenize(LINES);
  assert.deepEqual(first, [0, 13, 17]);
  assert.equal(tokens[10].n, 'reverse');
  assert.equal(tokens[11].n, 'engineering');
  assert.equal(tokens[11].word, 10);
});

test('same takes misspelled names but not different short words', () => {
  assert.ok(same('gidra', 'ghidra'));
  assert.ok(same('mezin', 'mesen'));
  assert.ok(!same('the', 'tea'));
  assert.ok(!same('code', 'cartridge'));
});

test('follow walks the script through mishearings and fillers', () => {
  const { tokens, first } = tokenize(LINES);
  const heard = 'to copy that um movement my ai tried rea the new reverse engineering tool mezin runs the cartridge gidra reads'.split(' ');
  const m = follow(tokens, heard, 0);
  const last = m[m.length - 1].token;
  assert.equal(tokens[last].n, 'reads');
  assert.equal(tokens[last].line, 2);
  // starting at line 2 ignores what belongs to earlier lines
  const m2 = follow(tokens, ['gidra', 'reads'], first[2]);
  assert.deepEqual(m2.map((x) => x.token), [17, 18]);
});

test('a misheard word does not jump ahead to a lookalike', () => {
  const { tokens, first } = tokenize(LINES);
  const heard = 'the new river engineering tool'.split(' ');
  const m = follow(tokens, heard, first[0] + 8);
  assert.deepEqual(m.map((x) => tokens[x.token].n), ['the', 'new', 'engineering', 'tool']);
});

test('lineTimes says when each word was said and which were missed', () => {
  const { tokens, first } = tokenize(LINES);
  const heard = [{ w: 'Mezin', s: 10.0 }, { w: 'runs', s: 10.4 }, { w: 'cartridge.', s: 10.9 }];
  const r = lineTimes(tokens, first, 1, heard);
  assert.deepEqual(r.times, [10.0, 10.4, null, 10.9]);
  assert.deepEqual(r.missed, [2]);
});

test('pitchTrack finds a steady 150 Hz voice and pitchSummary reads its fall', () => {
  const rate = 48000, x = new Float32Array(rate);
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    const f = i < rate * 0.6 ? 150 : 150 * 2 ** (-((i - rate * 0.6) / (rate * 0.4)) * (4 / 12));   // the last 0.4 s glides down 4 semitones
    ph += (2 * Math.PI * f) / rate;
    x[i] = 0.3 * Math.sin(ph) + 0.15 * Math.sin(2 * ph);
  }
  const tr = pitchTrack(x, rate);
  const mid = tr.hz[Math.floor(0.3 / tr.step)];
  assert.ok(Math.abs(mid - 150) < 6, `mid ${mid}`);
  const s = pitchSummary(tr);
  assert.equal(s.end, 'falls');
  assert.ok(s.range > 2 && s.range < 6, `range ${s.range}`);
});
