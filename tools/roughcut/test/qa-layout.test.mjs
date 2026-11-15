// Layout rules from the data: card-row (a row of cards is centred and inside the safe margins) and
// real-footage-count (a cap on raw recordings of listed sources).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { cardRowProblems, checkCardRows, checkRealFootage } from '../lib/qa-layout.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, only, project, skip } from './qa-rules-helpers.mjs';

const th = { safeMargin: 0.05, centreTol: 0.008, minShare: 0.8, minCards: 3 };
const scene = { cards: 'cards', cardWidth: 800, gap: 60 };

test('a row of cards is centred by its own width and fills the safe width well enough', () => {
  assert.deepEqual(cardRowProblems(3, { ...scene, cardWidth: 1000 }, 3840, th), []);
  assert.deepEqual(cardRowProblems(4, scene, 3840, th), []);
});

test('a row that is too narrow, or too wide for the margins, says which and by how much', () => {
  const narrow = cardRowProblems(3, { ...scene, cardWidth: 400 }, 3840, th);
  assert.equal(narrow.length, 1);
  assert.match(narrow[0], /uses \d+% of the safe width \(at least 80%\)/);
  const wide = cardRowProblems(5, scene, 3840, th);
  assert.match(wide.join(' '), /starts -?\d+ px from the edge \(at least 192\)/);
  // fewer cards than minCards: the share rule is not applied
  assert.deepEqual(cardRowProblems(2, { ...scene, cardWidth: 400 }, 3840, th), []);
});

test('card rows are read from the motion shots named in config, as warnings; other scenes are left alone', () => {
  const shots = [
    { name: 'row', composition: 'Row', props: { cards: [1, 2, 3, 4, 5] } },
    { name: 'plain', composition: 'Card', props: { cards: [1, 2, 3, 4, 5] } },
  ];
  const flags = checkCardRows([{ beat: 2, shot: shots[0] }, { beat: 3, shot: shots[1] }], 3840, { ...th, scenes: { Row: scene } });
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[2, 'card-row', 'warn']]);
  assert.match(flags[0].evidence, /^row: /);
  assert.deepEqual(checkCardRows([{ beat: 2, shot: shots[0] }], 3840, { ...th, scenes: {} }), []);
});

test('raw recordings of the listed sources are capped; the rest are flagged, in beat order', () => {
  const beats = [1, 2, 3, 4, 5].map((n) => ({ n, label: `B${n}`, src: n === 5 ? 'Z' : 'A', kind: 'clip', type: 'footage' }));
  const flags = checkRealFootage(beats, { srcs: ['A'], max: 3, skipLabels: [] });
  assert.deepEqual(flags.map((f) => [f.beat, f.rule, f.severity]), [[4, 'real-footage-count', 'warn']]);
  assert.match(flags[0].evidence, /4 beats play raw recordings of A \(1, 2, 3, 4\): at most 3/);
  assert.deepEqual(checkRealFootage(beats, { srcs: [], max: 3, skipLabels: [] }), []);
  assert.deepEqual(checkRealFootage(beats, { srcs: ['A'], max: 3, skipLabels: ['^B4$'] }), []);
  assert.deepEqual(checkRealFootage(beats.map((b) => ({ ...b, type: 'graphic' })), { srcs: ['A'], max: 3, skipLabels: [] }), []);
});

test('the rule names are known to the waiver check', () => {
  for (const r of ['card-row', 'real-footage-count']) assert.ok(RULES.includes(r), r);
});

test('the gate checks card rows of the configured scene and the footage cap, as warnings', { skip, timeout: 180000 }, async () => {
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 2 },
    { scene: 'S2', label: 'Row', src: 'G', in: 0, dur: 2, type: 'graphic', evidence: 'render' },
    { scene: 'S3', label: 'Three', src: 'A', in: 2, dur: 2 },
  ];
  const motion = { shots: [{ name: 'row', beat: 'Row', composition: 'Row', props: { cards: [1, 2, 3, 4, 5] } }] };
  const video = { qa: { cardRow: { scenes: { Row: { cards: 'cards', cardWidth: 800, gap: 60 } } }, realFootage: { srcs: ['A'], max: 1 } } };
  const p = project({ video, beats: beatsList, motion });
  const r = await gate(p);
  assert.deepEqual(only(r, 'card-row').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.deepEqual(only(r, 'real-footage-count').map((f) => [f.beat, f.severity]), [[3, 'warn']]);
  assert.equal(r.ok, true);
  // off by default: no scenes, no sources
  const plain = await gate(project({ beats: beatsList, motion }));
  assert.deepEqual([...only(plain, 'card-row'), ...only(plain, 'real-footage-count')], []);
  // a waiver
  p.raw.beats[1].qa = { allow: ['card-row'], why: 'five cards bleed on purpose' };
  p.write(p.raw);
  assert.deepEqual(only(await gate(p), 'card-row'), []);
  fs.rmSync(p.root, { recursive: true, force: true });
});

test('HyperFrames: card-row reads a HyperFrames shot like a Remotion one (a flagged row, and a clean one that passes)', () => {
  const hf = (cards) => ({ name: 'row', composition: 'Row', engine: 'hyperframes', props: { cards } });
  const cfg = { ...th, scenes: { Row: scene } };
  assert.deepEqual(checkCardRows([{ beat: 2, shot: hf([1, 2, 3, 4, 5]) }], 3840, cfg).map((f) => [f.beat, f.rule, f.severity]), [[2, 'card-row', 'warn']]);
  assert.deepEqual(checkCardRows([{ beat: 2, shot: hf([1, 2, 3, 4]) }], 3840, cfg), []);
});

test('HyperFrames: the gate checks card-row and heading-overlap on a HyperFrames beat', { skip, timeout: 180000 }, async () => {
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 2 },
    { scene: 'S2', label: 'Row', src: 'G', in: 0, dur: 2, type: 'graphic', evidence: 'render' },
    { scene: 'S3', label: 'Head', src: 'G', in: 2, dur: 2, type: 'graphic', evidence: 'render' },
  ];
  const long = 'STAND-IN ILLUSTRATION OF A LONG RUN OF TEXT THAT CANNOT FIT ONE ROW IN THE FACE OF THE LOOK';
  const motion = { shots: [
    { name: 'row', beat: 'Row', composition: 'Row', engine: 'hyperframes', props: { cards: [1, 2, 3, 4, 5] } },
    { name: 'head', beat: 'Head', composition: 'Card', engine: 'hyperframes', props: { heading: long, lines: [{ text: 'one' }] } },
  ] };
  const video = { qa: { cardRow: { scenes: { Row: { cards: 'cards', cardWidth: 800, gap: 60 } } } } };
  const r = await gate(project({ video, beats: beatsList, motion }));
  assert.deepEqual(only(r, 'card-row').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
  assert.deepEqual(only(r, 'heading-overlap').map((f) => [f.beat, f.severity]), [[3, 'error']]);
  assert.match(only(r, 'heading-overlap')[0].evidence, /wraps to 2 rows/);
});

test('HyperFrames: a 90 character heading wraps in the look Martian Mono even shrunk, and the gate flags it through the shot view; a 60 character one shrinks to one row and is not flagged', { skip, timeout: 180000 }, async () => {
  const heading = 'a heading of ninety characters that runs on and on, past even the smallest size it may shrink to';
  const beatsList = [
    { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 2 },
    { scene: 'S2', label: 'Head', src: 'G', in: 0, dur: 2, type: 'graphic', evidence: 'render' },
  ];
  const motion = { shots: [{ name: 'head', beat: 'Head', composition: 'Card', engine: 'hyperframes', props: { heading, lines: [{ text: 'one' }] } }] };
  const r = await gate(project({ beats: beatsList, motion }));
  assert.deepEqual(only(r, 'heading-overlap').map((f) => [f.beat, f.severity]), [[2, 'error']]);
  assert.match(only(r, 'heading-overlap')[0].evidence, /wraps to 2 rows/);
  // a 60 character heading shrinks to one row on HyperFrames: nothing to flag
  const sixty = { shots: [{ ...motion.shots[0], props: { heading: 'a heading of sixty characters in a row, just under the limit', lines: [{ text: 'one' }] } }] };
  assert.deepEqual(only(await gate(project({ beats: beatsList, motion: sixty })), 'heading-overlap'), []);
  // the same heading on a Remotion shot is not flagged: its scenes draw one row
  const remotion = { shots: [{ ...motion.shots[0], engine: 'remotion' }] };
  assert.deepEqual(only(await gate(project({ beats: beatsList, motion: remotion })), 'heading-overlap'), []);
});
