// unexplained-code: a raw code or identifier on screen or in the voice (an all-caps game code, a file name, a flag)
// with no plain name in the same beat. A warning. The video lists codes and plain names in qa.glossary.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { checkCodes, codesIn } from '../lib/qa-codes.mjs';

const th = DEFAULT_QA.codes;
const shot = (name, props) => ({ name, composition: 'Card', props });

test('the settings are in config and the rule is a known one', () => {
  assert.equal(typeof th, 'object');
  assert.deepEqual(DEFAULT_QA.glossary, []);
  assert.ok(RULES.includes('unexplained-code'));
});

test('codesIn: game codes in prose, file names, flags, snake_case', () => {
  assert.deepEqual(codesIn('We just lost an HTNK at the Base', th), ['HTNK']);
  assert.deepEqual(codesIn('sell NACNST', th), ['NACNST']);
  assert.deepEqual(codesIn('it reads bot/src/commander.ts and report.json', th).sort(), ['commander.ts', 'report.json']);
  assert.deepEqual(codesIn('run it with --no-captions on', th), ['--no-captions']);
  assert.deepEqual(codesIn('the tool_call came back empty', th), ['tool_call']);
});

test('codesIn: plain words, headings and known acronyms are not codes', () => {
  assert.deepEqual(codesIn('ATTACK', th), []);
  assert.deepEqual(codesIn('CONSTRUCTION YARD SOLD', th), []);
  assert.deepEqual(codesIn('Claude and ChatGPT play an RTS on the AI side, 3.5 GB', th), []);
  assert.deepEqual(codesIn('well-known and e-mail, a 4-0 win', th), []);
  assert.deepEqual(codesIn('', th), []);
});

test('a code with no plain name in the beat is a warning, once a beat', () => {
  const beats = [{ n: 4, voice: 'Claude sells the GAWEAP and then the GAWEAP again' }];
  const f = checkCodes(beats, [], th, []);
  assert.deepEqual(f.map((x) => [x.rule, x.severity, x.beat]), [['unexplained-code', 'warn', 4]]);
  assert.match(f[0].evidence, /GAWEAP/);
});

test('on-screen text counts too, and the shot is named', () => {
  const f = checkCodes([{ n: 2, voice: 'Claude loses a tank' }], [{ beat: 2, shot: shot('r1-card', { text: 'We just lost an HTNK. I pull back.' }) }], th, []);
  assert.equal(f.length, 1);
  assert.match(f[0].evidence, /HTNK/);
  assert.match(f[0].evidence, /r1-card/);
});

test('the glossary plain name in the same beat explains the code', () => {
  const gl = [{ code: 'HTNK', plain: 'Rhino Heavy Tank' }, { code: 'GAWEAP', plain: 'War Factory' }];
  const items = [{ beat: 2, shot: shot('c', { text: 'We just lost an HTNK' }) }];
  assert.deepEqual(checkCodes([{ n: 2, voice: 'Claude loses a Rhino Heavy Tank' }], items, th, gl), []);
  assert.deepEqual(checkCodes([{ n: 4, voice: 'it sells the GAWEAP, the war factory' }], [], th, gl), []);
  // listed, but the beat never says the plain name
  const f = checkCodes([{ n: 5, voice: 'it sells the GAWEAP' }], [], th, gl);
  assert.equal(f.length, 1);
  assert.match(f[0].evidence, /War Factory/);
});

test('a definition in the same text explains it: CODE = name, CODE (name), name (CODE)', () => {
  const b = (voice) => checkCodes([{ n: 1, voice }], [], th, []);
  assert.deepEqual(b('HTNK = Rhino Heavy Tank'), []);
  assert.deepEqual(b('the HTNK (Rhino Heavy Tank) died'), []);
  assert.deepEqual(b('the Rhino Heavy Tank (HTNK) died'), []);
  assert.equal(b('the HTNK died').length, 1);
});

test('codes the video allows are not flagged', () => {
  assert.equal(checkCodes([{ n: 1, voice: 'the MTNK died' }], [], th, []).length, 1);
  assert.deepEqual(checkCodes([{ n: 1, voice: 'the MTNK died' }], [], { ...th, allow: [...th.allow, 'mtnk'] }, []), []);
});
