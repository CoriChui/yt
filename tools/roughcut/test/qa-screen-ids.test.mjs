// raw-id-on-screen: a raw game or code id in designed on-screen text is an error, whether or not the voice or the same
// text explains it. Owner, 2026-12-10: a draft showed "sell GAPOWR" (an internal building code) in a designed overlay.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { checkScreenIds, screenTexts } from '../lib/qa-screen-ids.mjs';

const th = DEFAULT_QA.codes;
const glossary = [{ code: 'GAPOWR', plain: 'Power Plant' }];
const shot = (name, props) => ({ name, composition: 'Card', props });

test('the rule is known, in config and in the skill', () => {
  assert.ok(RULES.includes('raw-id-on-screen'));
  assert.equal(typeof DEFAULT_QA.screenIds, 'object');
  assert.ok(Array.isArray(DEFAULT_QA.screenIds.allow));
});

test('"sell GAPOWR" in a designed shot is an error that says what to write instead', () => {
  const f = checkScreenIds([{ n: 7 }], [{ beat: 7, shot: shot('sell-card', { text: 'sell GAPOWR' }) }], th, glossary, DEFAULT_QA.screenIds);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].rule, f[0].severity, f[0].beat], ['raw-id-on-screen', 'error', 7]);
  assert.match(f[0].evidence, /GAPOWR/);
  assert.match(f[0].evidence, /Power Plant/);
  assert.match(f[0].evidence, /sell-card/);
});

test('a bare id with no prose around it is caught when the glossary knows it, and an inline definition does not excuse it', () => {
  const bare = checkScreenIds([{ n: 1 }], [{ beat: 1, shot: shot('a', { title: 'GAPOWR' }) }], th, glossary, DEFAULT_QA.screenIds);
  assert.equal(bare.length, 1);
  const defined = checkScreenIds([{ n: 1 }], [{ beat: 1, shot: shot('a', { text: 'GAPOWR = power plant' }) }], th, glossary, DEFAULT_QA.screenIds);
  assert.equal(defined.length, 1);
});

test('with no glossary entry it still says to write the plain in-game name', () => {
  const f = checkScreenIds([{ n: 2 }], [{ beat: 2, shot: shot('a', { text: 'we lost an HTNK today' }) }], th, [], DEFAULT_QA.screenIds);
  assert.equal(f.length, 1);
  assert.match(f[0].evidence, /in-game name|plain name/);
});

test('the voice is not on screen, headings and allowed acronyms are fine', () => {
  const beats = [{ n: 3, voice: 'Claude sells the GAPOWR' }];
  assert.deepEqual(checkScreenIds(beats, [{ beat: 3, shot: shot('a', { text: 'ATTACK' }) }], th, glossary, DEFAULT_QA.screenIds), []);
  assert.deepEqual(checkScreenIds(beats, [{ beat: 3, shot: shot('a', { text: 'Claude vs ChatGPT on the GPU' }) }], th, glossary, DEFAULT_QA.screenIds), []);
  assert.deepEqual(checkScreenIds(beats, [{ beat: 3, shot: shot('a', { text: 'sell GAPOWR' }) }], th, glossary, { allow: ['GAPOWR'] }), []);
});

test('held labels, chips and overlay text on a beat are on screen too', () => {
  const beat = { n: 4, held: 'sell GAPOWR', fx: { chips: [['NACNST up']] }, overlay: { src: 'K', at: 0, text: 'HTNK down' } };
  assert.deepEqual(screenTexts(beat, []).map((t) => t.where).sort(), ['a chip', 'the held label', 'the overlay text']);
  const f = checkScreenIds([beat], [], th, [], DEFAULT_QA.screenIds);
  assert.equal(f.length, 1);
  for (const c of ['GAPOWR', 'NACNST', 'HTNK']) assert.match(f[0].evidence, new RegExp(c));
});
