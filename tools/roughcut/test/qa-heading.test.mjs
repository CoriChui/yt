// heading-overlap: the heading of a designed shot must not overlap its content box. From layout data (props), not pixels.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HEADING, headingBox } from '../../motion/lib/heading.mjs';
import { checkHeadingOverlap, overlapOf } from '../lib/qa-heading.mjs';

// these shots are Remotion shots (an explicit engine: a shot with none is HyperFrames); the HyperFrames heading is tested in qa-layout.test.mjs
const shot = (composition, props) => ({ name: `${composition}-1`, composition, engine: 'remotion', props });
const item = (composition, props, beat = 1) => ({ beat, shot: shot(composition, props) });

test('the heading box is read from the same numbers the scene draws', () => {
  assert.equal(headingBox('ILLUSTRATION').y0, HEADING.top);
  assert.equal(headingBox(''), null);
  assert.equal(headingBox(undefined), null);
});

test('overlapOf: boxes that touch or sit apart do not overlap, an overlap says by how much', () => {
  assert.equal(overlapOf({ y0: 0, y1: 100 }, { y0: 100, y1: 200 }), 0);
  assert.equal(overlapOf({ y0: 56, y1: 99 }, { y0: 50, y1: 900 }), 43);
});

test('every kit scene with a heading keeps its content below the heading', () => {
  const items = [
    item('Picture', { image: 'a.png', fit: 'contain', heading: 'Illustration' }),
    item('Picture', { image: 'a.png', fit: 'cover', heading: 'Illustration' }),
    item('Lines', { lines: [{ text: 'one' }, { text: 'two' }], heading: 'Illustration' }),
    item('Deck', { cards: [{ title: 'a' }, { title: 'b' }, { title: 'c' }], heading: 'Illustration' }),
    item('Notes', { pages: [{ lines: ['x'] }], heading: 'Illustration' }),
    item('Notes', { pages: [{ lines: ['x'] }, { lines: ['y'] }], heading: 'Illustration' }),
    item('Doodle', { pop: { image: 'd.png', x: 0.5, y: 0.5, h: 0.5, tilt: 0, at: 0, hold: 3 }, heading: 'Illustration' }),
    // a doodle that props put on the heading is moved clear by the scene
    item('Doodle', { pop: { image: 'd.png', x: 0.5, y: 0.1, h: 0.3, tilt: 0, at: 0, hold: 3 }, heading: 'Illustration' }),
  ];
  assert.deepEqual(checkHeadingOverlap(items), []);
});

test('a shot without a heading, or a scene that takes none, is not checked', () => {
  assert.deepEqual(checkHeadingOverlap([item('Picture', { image: 'a.png', fit: 'contain' }), item('Quote', { text: 'hi', heading: 'x' })]), []);
});

test('layout data that puts content on the heading is an error that names the beat and the overlap', () => {
  const bad = { heading: { y0: 56, y1: 99 }, boxes: [{ what: 'picture', y0: 43, y1: 1037 }] };
  const flags = checkHeadingOverlap([item('Picture', { image: 'a.png', heading: 'Illustration' }, 4)], { layoutOf: () => bad });
  assert.equal(flags.length, 1);
  assert.deepEqual([flags[0].beat, flags[0].rule, flags[0].severity], [4, 'heading-overlap', 'error']);
  assert.match(flags[0].evidence, /43 px/);
  assert.match(flags[0].evidence, /picture/);
});

test('the old picture layout (a contained picture at 92 percent of the height) fails', () => {
  const old = { heading: headingBox('Illustration'), boxes: [{ what: 'picture', y0: 43.2, y1: 1036.8 }] };
  assert.equal(checkHeadingOverlap([item('Picture', { image: 'a.png', fit: 'contain', heading: 'Illustration' })], { layoutOf: () => old }).length, 1);
});

test('a contained picture with a heading is placed inside the band below it, for any picture shape', async () => {
  const { backdropOf, shotBox } = await import('../../motion/lib/backdrop.mjs');
  const { contentArea } = await import('../../motion/lib/heading.mjs');
  const a = contentArea('Illustration');
  const hb = headingBox('Illustration');
  for (const [w, h] of [[1920, 1080], [1000, 1800], [3000, 600]]) {
    const box = shotBox(backdropOf(), 1920, 1080, w, h, a);
    assert.ok(box.y >= hb.y1, `${w}x${h} starts at ${box.y}`);
    assert.ok(box.y + box.h <= a.y1 + 0.001);
  }
});

// ---- the same rule on HyperFrames shots: the heading is measured in the shot's own face ----

const MARTIAN = { font: "'Martian Mono', monospace", mono: "'Martian Mono', monospace" };
const hfItem = (composition, props, beat = 1, look = MARTIAN) => ({ beat, shot: { name: `${composition}-hf`, composition, engine: 'hyperframes', props, look } });
const KITS = (heading) => [
  ['Picture', { image: 'a.png', fit: 'contain', heading }],
  ['Picture', { image: 'a.png', fit: 'cover', heading }],
  ['Card', { lines: [{ text: 'one' }, { text: 'two' }], heading }],
  ['Lines', { lines: [{ text: 'one' }, { text: 'two' }], heading }],
  ['Deck', { cards: [{ title: 'a' }, { title: 'b' }, { title: 'c' }], heading }],
  ['Notes', { pages: [{ lines: ['x'] }, { lines: ['y'] }], heading }],
];
const DOODLE = (heading) => ['Doodle', { pop: { image: 'd.png', x: 0.5, y: 0.1, h: 0.3, tilt: 0, at: 0, hold: 3 }, heading }];

test('HyperFrames: every kit scene with a one-row heading keeps its content below it', () => {
  assert.deepEqual(checkHeadingOverlap([...KITS('Illustration'), DOODLE('Illustration')].map(([c, p], i) => hfItem(c, p, i + 1))), []);
});

test('HyperFrames: a heading that wraps to two rows in Martian Mono runs into the content, and the flag says so', () => {
  const long = 'STAND-IN ILLUSTRATION OF A LONG RUN OF TEXT THAT CANNOT FIT ONE ROW IN THE FACE OF THE LOOK';
  const flags = checkHeadingOverlap(KITS(long).map(([c, p], i) => hfItem(c, p, i + 1)));
  assert.equal(flags.length, KITS(long).length, JSON.stringify(flags.map((f) => f.evidence)));
  assert.ok(flags.every((f) => f.rule === 'heading-overlap' && f.severity === 'error' && /wraps to 2 rows/.test(f.evidence)));
  // the Doodle card is centred in the room under the heading, which a two-row heading does not reach
  assert.deepEqual(checkHeadingOverlap([hfItem(...DOODLE(long))]), []);
});

test('HyperFrames: the shot face decides the rows: 60 characters fit one row in Inter and wrap in Martian Mono', () => {
  const heading = 'a heading of sixty characters in a row, just under the limit';
  const props = { lines: [{ text: 'x' }], heading };
  assert.equal(checkHeadingOverlap([hfItem('Card', props, 1, { font: 'Inter, sans-serif' })]).length, 0);
  assert.equal(checkHeadingOverlap([hfItem('Card', props, 1, MARTIAN)]).length, 1);
});

test('HyperFrames: a shot is measured by its own scene layout, not by an injected Remotion layout source', () => {
  const bad = { heading: { y0: 56, y1: 99 }, boxes: [{ what: 'picture', y0: 43, y1: 1037 }] };
  assert.deepEqual(checkHeadingOverlap([hfItem('Picture', { image: 'a.png', heading: 'Illustration' })], { layoutOf: () => bad }), []);
});
