import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compare, formatCompare, normalizeWord } from '../lib/align.mjs';
import { spokenTokens, spokenWords } from '../../roughcut/lib/story.mjs';

const say = (text) => text.split(' ').map((word, i) => ({ word, start: i * 0.4, end: i * 0.4 + 0.3 }));

test('normalizeWord spells numbers out', () => {
  assert.deepEqual(normalizeWord('0'), ['zero']);
  assert.deepEqual(normalizeWord('21'), ['twenty', 'one']);
  assert.deepEqual(normalizeWord('100'), ['one', 'hundred']);
  assert.deepEqual(normalizeWord('5923'), 'five thousand nine hundred twenty three'.split(' '));
  assert.deepEqual(normalizeWord('82922'), 'eighty two thousand nine hundred twenty two'.split(' '));
});

test('normalizeWord: case, punctuation, commas in numbers, hyphens', () => {
  assert.deepEqual(normalizeWord('Hello,'), ['hello']);
  assert.deepEqual(normalizeWord("don't"), ['dont']);
  assert.deepEqual(normalizeWord('5,923'), 'five thousand nine hundred twenty three'.split(' '));
  assert.deepEqual(normalizeWord('twenty-three'), ['twenty', 'three']);
  assert.deepEqual(normalizeWord('"..."'), []);
});

test('compare: identical text with different case, punctuation and number style', () => {
  const r = compare(say('The judge checked five thousand nine hundred and twenty three frames'), 'The judge checked 5,923 frames.');
  assert.equal(r.missing.length + r.extra.length + r.changed.length, 0);
});

test('compare: missing, extra and changed words carry times', () => {
  const r = compare(say('one two three four extra six seven'), 'One two three four five six seven eight');
  assert.deepEqual(r.changed.map((c) => [c.script, c.said, c.at]), [['five', 'extra', 1.6]]);
  assert.deepEqual(r.missing.map((m) => m.word), ['eight']);
  const r2 = compare(say('alpha beta gamma delta'), 'alpha gamma delta');
  assert.deepEqual(r2.extra.map((e) => [e.word, e.at]), [['beta', 0.4]]);
});

test('compare: words per minute per paragraph', () => {
  // plain words: a token with digits in it is read out ("w1" is two words)
  const words = Array.from({ length: 20 }, (_, i) => ({ word: `w${'abcdefghijklmnopqrst'[i]}`, start: i * 0.5, end: i * 0.5 + 0.5 })); // 10 s
  const script = `${words.slice(0, 10).map((w) => w.word).join(' ')}\n\n${words.slice(10).map((w) => w.word).join(' ')}`;
  const r = compare(words, script);
  assert.equal(r.paragraphs.length, 2);
  assert.equal(r.paragraphs[0].wpm, 120); // 10 words in 5 s
  assert.equal(r.paragraphs[1].words, 10);
});

test('compare: a paragraph never spoken has no pace', () => {
  const r = compare(say('one two'), 'one two\n\nthree four');
  assert.equal(r.paragraphs[1].wpm, null);
  assert.equal(r.missing[0].word, 'three four');
});

// One reading of numbers everywhere: the script check, the voice timing and the captions use the words
// story.mjs counts, so a year is read the way people say it.
test('normalizeWord reads a year, a percent and a decimal the way people say them', () => {
  assert.deepEqual(normalizeWord('1986,'), ['nineteen', 'eighty', 'six']);
  assert.deepEqual(normalizeWord('1905'), ['nineteen', 'oh', 'five']);
  assert.deepEqual(normalizeWord('2007'), ['two', 'thousand', 'seven']);
  assert.deepEqual(normalizeWord('40%'), ['forty', 'percent']);
  assert.deepEqual(normalizeWord('3.5'), ['three', 'point', 'five']);
  assert.deepEqual(normalizeWord('1,986'), ['one', 'thousand', 'nine', 'hundred', 'eighty', 'six']);
});

test('spokenTokens gives the words spokenWords counts', () => {
  for (const s of ['1986', '1905', '2007', '2,000', '40%', '3.14', '82,922', '0', '1100', '1,000,000', 'v2', '60fps', 'twenty-three', 'Eight of eight. 82,922 numbers.', '50-60%']) {
    assert.equal(spokenTokens(s).length, spokenWords(s), s);
  }
  assert.deepEqual(spokenTokens('In 1986, 40% of it'), ['In', 'nineteen', 'eighty-six', 'forty', 'percent', 'of', 'it']);
});

test('compare: numerals, a year, a percent and a hyphenated word match the same words spoken', () => {
  const script = 'In 1986, about 40% of the well-known tools used 3.5 megabytes.';
  for (const said of ['in nineteen eighty six about forty percent of the well known tools used three point five megabytes', 'In 1986 about 40% of the well-known tools used 3.5 megabytes.', 'In nineteen eighty-six, about forty percent of the well-known tools used three point five megabytes']) {
    const r = compare(say(said), script);
    assert.deepEqual([r.missing, r.extra, r.changed], [[], [], []], said);
  }
});

test('formatCompare names each missing, extra and changed word with its time in the recording', () => {
  const r = compare(say('one two three four extra six seven nine'), 'One two three four five six seven eight');
  const text = formatCompare(r);
  assert.match(text, /changed \(2\)\n {2}recording 0:01\.6 {2}script "five" {2}said "extra"\n {2}recording 0:02\.8 {2}script "eight" {2}said "nine"/);
  assert.match(text, /extra in the voice \(0\)/);
  const r2 = compare(say('alpha beta gamma zeta'), 'alpha gamma zeta delta\n\nepsilon');
  assert.match(formatCompare(r2), /missing from the voice \(1\)\n {2}after recording 0:01\.5 {2}"delta epsilon"/);
  assert.match(formatCompare(r2), /extra in the voice \(1\)\n {2}recording 0:00\.4 {2}"beta"/);
});

test('ordinals are read as ordinals: 1st, 2nd, 3rd, 4th, 21st, 100th', () => {
  assert.deepEqual(spokenTokens('1st 2nd 3rd 4th 12th 20th 21st 100th'), ['first', 'second', 'third', 'fourth', 'twelfth', 'twentieth', 'twenty-first', 'one', 'hundredth']);
  assert.deepEqual(normalizeWord('21st'), ['twenty', 'first']);
  // the script says "1st", whisper wrote "first": no difference
  const r = compare(say('the first take'), 'the 1st take');
  assert.equal(r.changed.length + r.missing.length + r.extra.length, 0);
});

test('a changed number is named once, not once per spoken word', () => {
  const r = compare(say('In 2005 it ran.'), 'In 1986 it ran.');
  assert.equal(r.changed.length, 1);
  assert.equal(r.changed[0].script, '1986');
  assert.equal(r.changed[0].said, '2005');
  assert.match(formatCompare(r), /script "1986" {2}said "2005"/);
  const m = compare(say('In it ran.'), 'In 1986 it ran.');
  assert.equal(m.missing[0].word, '1986');
  // two written words that are the same still show twice
  const twice = compare(say('it ran'), 'it ran very very');
  assert.equal(twice.missing[0].word, 'very very');
});

test('pace per paragraph counts words the way the cue sheet does', () => {
  const text = 'In 1986, about 40% of the tools were well-known.';
  const r = compare(say(text), text);
  assert.equal(r.paragraphs[0].words, spokenWords(text));
  assert.equal(r.paragraphs[0].words, 11);
});
