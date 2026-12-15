import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkGameClock, momentOf, parseClock } from '../lib/qa-game-clock.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const b = (n, o = {}) => ({ n, kind: 'clip', footage: true, src: `R9${n % 2 ? 'C' : 'G'}`, durSec: 3, speed: 1, start: n * 4, clock: null, round: 9, cam: null, ...o });

test('parseClock reads M:SS, decimals and seconds', () => {
  assert.equal(parseClock('12:49'), 769);
  assert.equal(parseClock('3:30.5'), 210.5);
  assert.equal(parseClock(95), 95);
  assert.equal(parseClock('x'), null);
  assert.equal(parseClock(undefined), null);
});

test('momentOf reads clock, round and camera from a label and a source key', () => {
  const m = momentOf({ label: 'Dogs m-r9-29: Blue bites the refinery (8:41, Blue cam)', src: 'R9Cz69' });
  assert.deepEqual(m, { clock: 521, round: 9, cam: 'blue' });
  assert.deepEqual(momentOf({ label: 'Opening', src: 'R14G' }), { clock: null, round: 14, cam: 'g' });
  assert.deepEqual(momentOf({ label: 'x', src: 'CARD_1', gameClock: '1:00', round: 5, cam: 'blue' }), { clock: 60, round: 5, cam: 'blue' });
});

test('two neighbours showing the same game moment from two cameras warn', () => {
  const out = checkGameClock([b(1, { clock: 769, cam: 'blue' }), b(2, { clock: 770, cam: 'red' })]);
  assert.equal(out.length, 1);
  assert.equal(out[0].rule, 'same-game-moment');
  assert.equal(out[0].beat, 2);
  assert.match(out[0].evidence, /beat 1 \(game 12:49\) and beat 2 \(game 12:50\)/);
});

test('the same camera, a later moment and a different round pass', () => {
  assert.equal(checkGameClock([b(1, { clock: 100, cam: 'blue' }), b(3, { clock: 101, cam: 'blue', src: 'R9C' })]).length, 0);
  assert.equal(checkGameClock([b(1, { clock: 100, cam: 'blue' }), b(2, { clock: 110, cam: 'red' })]).length, 0);
  assert.equal(checkGameClock([b(1, { clock: 100, cam: 'blue' }), b(2, { clock: 100, cam: 'red', round: 10 })]).length, 0);
});

test('a clock that steps back inside a round warns (3:45 then 3:30)', () => {
  const out = checkGameClock([b(1, { clock: 225, cam: 'blue', src: 'R9C' }), b(3, { clock: 210, cam: 'blue', src: 'R9C' }), b(5, { clock: 214, cam: 'blue', src: 'R9C' })]);
  assert.equal(out.length, 1);
  assert.equal(out[0].rule, 'clock-step-back');
  assert.match(out[0].evidence, /steps back 15 s/);
});

test('refrain, cards, unknown clocks and non-adjacent beats are let through', () => {
  assert.equal(checkGameClock([b(1, { clock: 225 }), b(2, { clock: 100, refrain: true })]).length, 0);
  assert.equal(checkGameClock([b(1, { clock: 225 }), b(2, { clock: 100, footage: false })]).length, 0);
  assert.equal(checkGameClock([b(1, { clock: 225 }), b(2)]).length, 0);
  assert.equal(checkGameClock([b(1, { clock: 225 }), b(2, { kind: 'placeholder', clock: 100 })]).length, 0);
});

test('the rules can be waived', () => {
  for (const r of ['same-game-moment', 'clock-step-back']) assert.ok(RULES.includes(r));
});
