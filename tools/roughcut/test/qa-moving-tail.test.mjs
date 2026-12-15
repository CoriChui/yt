import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkFrozenTail, lastKeptTime, movingReader } from '../lib/qa-moving-tail.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const beat = (o = {}) => ({ n: 7, kind: 'clip', footage: true, src: 'R14C', inSec: 10, durSec: 3.8, speed: 1, start: 569, ...o });

test('a beat 0.83 s past the last moving frame of its source warns in a draft and errors in a final', () => {
  const [f] = checkFrozenTail([beat()], () => 2.97, { final: false });
  assert.equal(f.rule, 'frozen-tail');
  assert.equal(f.severity, 'warn');
  assert.match(f.evidence, /0\.7\d s is a held frame|0\.8\d s is a held frame/);
  assert.equal(checkFrozenTail([beat()], () => 2.97, { final: true })[0].severity, 'error');
});

test('a tail within 0.3 s, a source that moves to the end, and an unknown scan pass', () => {
  assert.equal(checkFrozenTail([beat()], () => 3.6, {}).length, 0);
  assert.equal(checkFrozenTail([beat()], () => 3.8, {}).length, 0);
  assert.equal(checkFrozenTail([beat()], () => null, {}).length, 0);
});

test('held, quiet, refrain, designed and non-clip beats are let through', () => {
  for (const o of [{ held: 'WINS' }, { quiet: 'planned hold' }, { hold: true }, { refrain: true }, { footage: false }, { kind: 'placeholder' }]) {
    assert.equal(checkFrozenTail([beat(o)], () => 1, {}).length, 0, JSON.stringify(o));
  }
});

test('speed shortens both the beat and its moving part (raw 2.52 s at 1x in a 3.4 s beat)', () => {
  const [f] = checkFrozenTail([beat({ durSec: 3.4 })], () => 2.52, {});
  assert.ok(f && /0\.8\d s is a held frame/.test(f.evidence), f?.evidence);
  // at 2x the 3.8 s window plays in 1.9 s, source motion to 2.97 s is 1.49 s of it
  const g = checkFrozenTail([beat({ speed: 2 })], () => 2.97, {})[0];
  assert.match(g.evidence, /runs 1\.90 s/);
});

test('lastKeptTime reads the last showinfo pts_time and the reader caches by window', () => {
  const err = '[Parsed_showinfo_3 @ 0x1] n:   0 pts:      0 pts_time:0 pos: 1\n[Parsed_showinfo_3 @ 0x1] n:   1 pts:  89100 pts_time:2.97 pos: 1\n';
  assert.equal(lastKeptTime(err), 2.97);
  assert.equal(lastKeptTime(''), null);
  let calls = 0;
  const read = movingReader({ media: { A: new URL(import.meta.url).pathname }, cacheFile: null, scan: () => { calls++; return 1.5; } });
  assert.equal(read({ src: 'A', inSec: 1, durSec: 3 }), 1.5);
  assert.equal(read({ src: 'A', inSec: 1, durSec: 3 }), 1.5);
  assert.equal(calls, 1);
});

test('frozen-tail is a waivable rule', () => {
  assert.ok(RULES.includes('frozen-tail'));
});
