// heading-overlap: the heading of a designed shot must not overlap its content box. From layout data (props), not pixels.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HEADING, headingBox } from '../../motion/lib/heading.mjs';
import { checkHeadingOverlap, overlapOf } from '../lib/qa-heading.mjs';

const shot = (composition, props) => ({ name: `${composition}-1`, composition, props });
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
