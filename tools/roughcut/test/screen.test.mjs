// Screen or pixel-art sources: the cut list's "screens" table crops a recording to its picture and keeps its pixels sharp.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { cropFilter, cropStamp, readScreens } from '../lib/screen.mjs';

const raw = (screens, beats) => ({ media: { A: '/tmp/a.mp4', B: '/tmp/b.mp4' }, screens, beats: beats ?? [{ label: 'x', src: 'A', in: 0, dur: 2 }] });

test('readScreens keeps a crop and the sharp flag per source', () => {
  const p = [];
  const s = readScreens({ A: { crop: [904, 74, 2304, 2160], sharp: true }, B: { crop: [0, 53, 1024, 958] } }, { A: 'a', B: 'b' }, p);
  assert.deepEqual(p, []);
  assert.deepEqual(s, { A: { crop: [904, 74, 2304, 2160], sharp: true }, B: { crop: [0, 53, 1024, 958], sharp: false } });
  assert.deepEqual(readScreens(undefined, {}, []), {});
});

test('readScreens names every problem: unknown source, bad crop, odd size, bad flag', () => {
  const p = [];
  readScreens({ Z: { crop: [0, 0, 100, 100] }, A: { crop: [0, 0, 101, 100] }, B: { crop: [1, 2, 3] }, C: { sharp: 'yes' } }, { A: 'a', B: 'b', C: 'c' }, p);
  const t = p.join('\n');
  assert.match(t, /screens "Z" is not in media/);
  assert.match(t, /screens "A".*even/);
  assert.match(t, /screens "B".*crop/);
  assert.match(t, /screens "C".*sharp/);
});

test('cropFilter and cropStamp: ffmpeg crop w:h:x:y, and a stamp that changes with the crop so the clip is cut again', () => {
  assert.equal(cropFilter([904, 74, 2304, 2160]), 'crop=2304:2160:904:74');
  assert.equal(cropFilter(null), null);
  assert.equal(cropStamp(null), '');
  assert.notEqual(cropStamp([0, 0, 100, 100]), cropStamp([0, 0, 100, 102]));
});

test('readCut carries the screens, and a beat on a screen source gets an empty fx so it is rendered cropped', () => {
  const cut = readCut(raw({ A: { crop: [0, 0, 640, 480], sharp: true } }, [{ label: 'x', src: 'A', in: 0, dur: 2 }, { label: 'y', src: 'B', in: 0, dur: 2 }]));
  assert.deepEqual(cut.screens.A, { crop: [0, 0, 640, 480], sharp: true });
  assert.deepEqual(cut.beats[0].fx, {});
  assert.equal(cut.beats[1].fx, undefined);
  assert.throws(() => readCut(raw({ A: { crop: [0, 0, 641, 480] } })), /even/);
});
