import assert from 'node:assert/strict';
import { test } from 'node:test';

import { lateElement, loudnessSteps, revealedItems, sameGraphic } from '../lib/qa-guards.mjs';

const card = (props, name = 'c1') => ({ name, composition: 'Card', props });

test('a Card whose last item appears at 5.8 s of 6 s is late', () => {
  const f = lateElement(card({ lines: [{ text: 'one', at: 0.5 }, { text: 'two', at: 5.8 }] }), { seconds: 6 });
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'late-element');
  assert.equal(f[0].severity, 'error');
  assert.match(f[0].evidence, /"two"/);
  assert.match(f[0].evidence, /5\.8 s/);
});

test('an item that has been fully on screen for the last half second is not late', () => {
  assert.deepEqual(lateElement(card({ lines: [{ text: 'one', at: 5.0 }] }), { seconds: 6 }), []);
  assert.equal(lateElement(card({ lines: [{ text: 'one', at: 5.2 }] }), { seconds: 6 }).length, 1, 'still arriving in the last half second');
});

test('lines with no "at" come in at the card start plus one step each', () => {
  // the Card scene: first line at 0.25 s, then 0.8 s apart; the fifth would come in at 3.45 s
  const lines = [1, 2, 3, 4, 5].map((n) => ({ text: `line ${n}` }));
  assert.equal(lateElement(card({ lines }), { seconds: 4 }).length, 1);
  assert.deepEqual(lateElement(card({ lines }), { seconds: 6 }), []);
  assert.deepEqual(lateElement(card({ lines, step: 0.5 }), { seconds: 4 }), [], 'the card own step is used');
});

test('items nested in the props count, an item may carry its own reveal length, and the limit is configurable', () => {
  const shot = { name: 'x', composition: 'Other', props: { rows: [{ a: 1, at: 2, dur: 1.6 }], footer: { items: [{ at: 1 }] } } };
  assert.equal(lateElement(shot, { seconds: 4 }).length, 1);
  assert.deepEqual(lateElement(shot, { seconds: 4, th: { lateElementSec: 0.3, revealSec: 0.5, cardStartSec: 0.25, cardStepSec: 0.8 } }), []);
  assert.deepEqual(lateElement({ name: 'y', composition: 'Other', props: { title: 'no items' } }, { seconds: 4 }), []);
});

const beat = (n, o = {}) => ({ n, label: `b${n}`, kind: 'clip', src: `s${n}`, b: { inSec: 0, durSec: 3 }, ...o });

test('two beats with the same composition and props are the same graphic', () => {
  const shots = new Map([[1, card({ lines: [{ text: 'same' }] }, 's1')], [2, card({ lines: [{ text: 'same' }] }, 's2')], [3, card({ lines: [{ text: 'other' }] }, 's3')]]);
  const f = sameGraphic([beat(1), beat(2), beat(3)], shots);
  assert.equal(f.length, 1);
  assert.equal(f[0].beat, 2);
  assert.equal(f[0].rule, 'same-graphic');
  assert.equal(f[0].severity, 'error');
  assert.match(f[0].evidence, /beat 1/);
});

test('the seconds a graphic runs do not make it a different graphic, and a refrain is let through', () => {
  const shots = new Map([[1, card({ lines: [{ text: 'same' }], seconds: 3 }, 's1')], [2, card({ lines: [{ text: 'same' }], seconds: 5 }, 's2')]]);
  assert.equal(sameGraphic([beat(1), beat(2)], shots).length, 1);
  assert.deepEqual(sameGraphic([beat(1), beat(2, { refrain: true })], shots), []);
});

test('footage is the same when src, in and fx match', () => {
  const clip = (n, o = {}) => ({ n, label: `b${n}`, kind: 'clip', src: 'A', fx: o.fx, b: { inSec: o.inSec ?? 10, durSec: o.dur ?? 2 }, refrain: o.refrain });
  assert.equal(sameGraphic([clip(1), clip(2, { dur: 4 })], new Map()).length, 1, 'a different length is the same picture');
  assert.deepEqual(sameGraphic([clip(1), clip(2, { inSec: 11 })], new Map()), []);
  assert.deepEqual(sameGraphic([clip(1), clip(2, { fx: { zoom: true, target: 'x' } })], new Map()), []);
  assert.equal(sameGraphic([clip(1, { fx: { target: 'x', zoom: true } }), clip(2, { fx: { zoom: true, target: 'x' } })], new Map()).length, 1, 'key order does not matter');
  assert.deepEqual(sameGraphic([clip(1), { n: 2, label: 'slate', kind: 'placeholder' }, { n: 3, label: 'slate', kind: 'placeholder' }], new Map()), [], 'placeholders are not graphics');
});

test('with no limit set only the largest step warns, once; a 9 LU step fails at 6', () => {
  const lufs = [-20, -29, -30, null, -20];
  // no limit picked yet (loudness.maxStepLu null): one warning naming the largest step, so a long cut is not buried in notes
  const warn = loudnessSteps(lufs, null);
  assert.deepEqual(warn.map((s) => [s.beat, s.severity, Math.round(s.step)]), [[2, 'warn', -9]]);
  assert.deepEqual(loudnessSteps([-20, -20.05], null), [], 'no step, no warning');
  const strict = loudnessSteps(lufs, 6);
  assert.deepEqual(strict.map((s) => [s.beat, s.severity]), [[2, 'error']]);
  assert.deepEqual(loudnessSteps(lufs, 9.5), [], 'inside the limit nothing is reported');
  assert.deepEqual(loudnessSteps([-20, -26], 6), [], 'a step of exactly the limit is let through');
});

// Small gray frames as the QA gate reads them: 30 fps, 16x9, a block of `px` pixels turned white from frame `from` on.
function grayClip({ seconds = 3, fps = 30, w = 16, h = 9, blocks = [] } = {}) {
  const n = w * h;
  const count = Math.round(seconds * fps);
  const buf = new Uint8Array(n * count).fill(40);
  for (let k = 0; k < count; k++) for (const bl of blocks) if (k >= bl.from && k < (bl.to ?? count)) for (let i = bl.at; i < bl.at + bl.px; i++) buf[k * n + i] = 230;
  return { buf, n, count, fps, w, h };
}

test('footage: a new element that appears in the last half second of the beat is flagged as a warning', async () => {
  const { lateFootage } = await import('../lib/qa-guards.mjs');
  // the beat runs 0 to 3 s; at 2.8 s a block of 20 of 144 pixels appears
  const g = grayClip({ blocks: [{ at: 30, px: 20, from: 84 }] });
  const f = lateFootage(g, { start: 0, end: 3 });
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'late-element');
  assert.equal(f[0].severity, 'warn');
  assert.ok(Math.abs(f[0].t - 2.8) < 0.05, String(f[0].t));
  assert.match(f[0].evidence, /last 0\.5 s/);
});

test('footage: an element that came in earlier, a tiny change, or a picture moving all along is not a late element', async () => {
  const { lateFootage } = await import('../lib/qa-guards.mjs');
  assert.deepEqual(lateFootage(grayClip({ blocks: [{ at: 30, px: 20, from: 45 }] }), { start: 0, end: 3 }), [], 'in at 1.5 s');
  assert.deepEqual(lateFootage(grayClip({ blocks: [{ at: 30, px: 2, from: 84 }] }), { start: 0, end: 3 }), [], 'two pixels');
  // a scroll: a different block lights up every few frames from the start
  const moving = Array.from({ length: 30 }, (_, i) => ({ at: (i * 7) % 120, px: 20, from: i * 3, to: i * 3 + 3 }));
  assert.deepEqual(lateFootage(grayClip({ blocks: moving }), { start: 0, end: 3 }), [], 'busy all along');
  // a beat later in the preview: only its own frames count
  const two = grayClip({ seconds: 6, blocks: [{ at: 30, px: 20, from: 174 }] });
  assert.equal(lateFootage(two, { start: 3, end: 6 }).length, 1);
  assert.deepEqual(lateFootage(two, { start: 0, end: 3 }), []);
});

test('the Lines scene reveals like a Card: a line with no "at" comes in at 0.25 s plus one step each', () => {
  const lines = [1, 2, 3, 4, 5].map((n) => ({ text: `line ${n}` }));
  const lns = (props) => ({ name: 'l1', composition: 'Lines', props });
  assert.equal(lateElement(lns({ lines }), { seconds: 4 }).length, 1);
  assert.deepEqual(lateElement(lns({ lines }), { seconds: 6 }), []);
});

test('Deck cards and Notes sheets with no "at" come in on their default times; the first card is there from the start', () => {
  const deck = (props) => ({ name: 'd1', composition: 'Deck', props });
  const cards = [{ title: 'a' }, { title: 'b' }, { title: 'c' }];
  // the third card comes forward at 0.8 + 2 * 1.6 = 4.0 s
  assert.equal(lateElement(deck({ cards }), { seconds: 4.2 }).length, 1);
  assert.deepEqual(lateElement(deck({ cards }), { seconds: 6 }), []);
  assert.deepEqual(lateElement(deck({ cards, step: 1 }), { seconds: 4 }), [], 'the deck own step is used');
  const notes = (props) => ({ name: 'n1', composition: 'Notes', props });
  const pages = [{ lines: ['x'] }, { lines: ['y'] }];
  assert.equal(lateElement(notes({ pages }), { seconds: 1.4 }).length, 1);
  assert.deepEqual(lateElement(notes({ pages }), { seconds: 3 }), []);
  assert.deepEqual(lateElement(notes({ pages: [{ lines: ['x'], at: 0.2 }, { lines: ['y'], at: 0.5 }] }), { seconds: 3 }), []);
});

// ---- HyperFrames shots: the reveal times are the scene's own ----

const hf = (composition, props, extra = {}) => ({ name: 'h1', composition, engine: 'hyperframes', props, ...extra });

test('HyperFrames Lines with voice times: late-element reads the voice start, not 0.25 plus a step', () => {
  const times = [{ word: 'alpha', at: 0.5 }, { word: 'beta', at: 3.2 }];
  const props = { lines: [{ text: 'alpha' }, { text: 'beta' }], times };
  const on = lateElement(hf('Lines', props), { seconds: 4 });
  assert.equal(on.length, 1, 'the second line starts near 3.2 s of a 4 s shot');
  assert.match(on[0].evidence, /"beta" comes in at 3\.\d s/);
  assert.equal(revealedItems({ composition: 'Lines', props: { lines: props.lines } }, {})[1].at, 1.05, 'without the scene timing the QA step applies');
  assert.deepEqual(lateElement(hf('Lines', props), { seconds: 6 }), [], 'a clean one passes');
});

test('HyperFrames Deck: the first card has no reveal time and a pushed card is read at its pushed time', () => {
  const items = revealedItems(hf('Deck', { cards: [{ title: 'a' }, { title: 'b', at: 3 }, { title: 'c', at: 2 }] }), {});
  assert.deepEqual(items.map((i) => i.text), ['b', 'c']);
  assert.ok(items[1].at > items[0].at);
});

test('Notes and Card read the scene schedule', () => {
  assert.deepEqual(revealedItems(hf('Notes', { pages: [{ lines: ['x'] }, { lines: ['y'] }] }), {}).map((i) => i.at), [0.2, 1.0]);
  const lines = [{ text: 'a' }, { text: 'b' }];
  assert.deepEqual(revealedItems(hf('Card', { lines, step: 1 }), {}).map((i) => i.at), [0.25, 1.25]);
});

// ---- the voice says a word late ----

const LATE = [{ word: 'one', at: 0.5 }, { word: 'two', at: 1 }, { word: 'three', at: 3.8 }];
const EARLY = [{ word: 'one', at: 0.5 }, { word: 'two', at: 1 }, { word: 'three', at: 1.4 }];

test('a late final voice word is a late element for a Quote and a Lines', () => {
  const quote = (times, engine) => ({ name: 'q', composition: 'Quote', ...(engine ? { engine } : {}), props: { text: 'one two three', times } });
  const lines = (times, engine) => ({ name: 'l', composition: 'Lines', ...(engine ? { engine } : {}), props: { lines: [{ text: 'one two three' }], times } });
  for (const make of [quote, lines]) {
    assert.equal(lateElement(make(LATE), { seconds: 4 }).length >= 1, true, 'with no engine written');
    const on = lateElement(make(LATE, 'hyperframes'), { seconds: 4 });
    assert.ok(on.length >= 1, `${make(LATE).composition}: ${JSON.stringify(on)}`);
    assert.match(on[0].evidence, /"three"/);
    assert.deepEqual(lateElement(make(EARLY, 'hyperframes'), { seconds: 4 }), [], 'a clean one passes');
  }
});

test('times on the shot (the word-times file) count for HyperFrames, not only props.times', () => {
  const shot = { name: 'q', composition: 'Quote', engine: 'hyperframes', times: LATE, props: { text: 'one two three' } };
  assert.ok(lateElement(shot, { seconds: 4 }).length >= 1);
});

test('a null entry in lines, cards or pages does not stop the QA run on a HyperFrames shot', () => {
  const run = (composition, props) => revealedItems({ name: 'n', composition, engine: 'hyperframes', props }, {});
  assert.doesNotThrow(() => run('Notes', { pages: [null, { lines: ['a'] }] }));
  assert.doesNotThrow(() => run('Card', { lines: [null, { text: 'a' }] }));
  assert.doesNotThrow(() => run('Lines', { lines: [null, { text: 'a' }], times: LATE }));
  assert.doesNotThrow(() => run('Deck', { cards: [null, { title: 'a' }, { title: 'b' }] }));
  assert.deepEqual(run('Notes', { pages: [null, { lines: ['a'] }] }).map((i) => i.text), ['sheet 2']);
});

test('isHf: a shot with no engine, hyperframes or the retired remotion is a HyperFrames shot, only an unknown engine is not', async () => {
  const { isHf } = await import('../lib/qa-guards.mjs');
  assert.equal(isHf({ composition: 'Card' }), true);
  assert.equal(isHf({ composition: 'Card', engine: 'hyperframes' }), true);
  assert.equal(isHf({ composition: 'Card', engine: 'remotion' }), true);
  assert.equal(isHf({ composition: 'Card', engine: 'blender' }), false);
});

// the 06 devices (F marks, a leader's value, the owner's cursor) have their own times, which QA reads from the scene
test('late-element sees a leader value, F marks and the owner cursor that land in the last half second', () => {
  const lines = (props) => ({ name: 'l1', composition: 'Lines', props });
  const late = lateElement(lines({ lines: [{ text: 'tries', value: '9', at: 5.4 }] }), { seconds: 6 });
  assert.deepEqual(late.map((f) => f.evidence.split('"')[1]), ['tries', '9'], 'the line and its value, which snaps in at 5.75 s');
  const fRow = lateElement(lines({ lines: [{ fails: 9, at: 4.9 }] }), { seconds: 6 });
  assert.ok(fRow.length >= 1 && fRow.every((f) => f.evidence.startsWith('"F"')), 'the last F marks are late');
  const cursor = lateElement(card({ lines: [{ text: 'ship it now', at: 5.2 }], ownerMark: true }), { seconds: 6 });
  assert.ok(cursor.some((f) => f.evidence.startsWith('"owner mark"')));
});

test('one-stagger leaves an F row alone (a designed device) and still reads the rest of the shot', async () => {
  const { shotStaggerSets } = await import('../lib/qa-guards.mjs');
  const fRow = { name: 'l1', composition: 'Lines', props: { lines: [{ fails: 9, at: 1 }, { text: 'tries', value: '9', at: 2 }] } };
  assert.deepEqual(shotStaggerSets(fRow, { min: 7 }), []);
  // the marks still count for late-element
  assert.ok(lateElement({ ...fRow, props: { lines: [{ fails: 9, at: 5.2 }] } }, { seconds: 6 }).some((f) => f.evidence.startsWith('"F"')));
  // seven lines at one equal gap are still a set
  const crowd = { name: 'c', composition: 'Card', props: { lines: Array.from({ length: 7 }, (_, i) => ({ text: `l${i}`, at: i * 0.3 })), ownerMark: true } };
  assert.deepEqual(shotStaggerSets(crowd, { min: 7 }).map((x) => x.path), ['lines']);
});
