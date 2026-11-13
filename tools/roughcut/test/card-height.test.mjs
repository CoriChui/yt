// The Card scene is built on the kit like the others: with typical props (one or two lines, with or without a heading) its
// content passes frame-height, and a heading box is known to the heading layout. Needs ffmpeg and the renderer's browser.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { headingLayout } from '../../motion/lib/heading.mjs';
import { main } from '../../motion/render.mjs';
import { backdropModel, contentBox, heightVerdict } from '../lib/qa-height.mjs';
import { DEFAULT_QA } from '../lib/qa-config.mjs';

const have = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = have ? false : 'ffmpeg is not installed';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

test('the heading layout knows a Card: its lines sit below the heading band', () => {
  const l = headingLayout('Card', { heading: 'A card', lines: [{ text: 'One' }] });
  assert.equal(l.boxes.length, 1);
  assert.ok(l.boxes[0].y0 >= l.heading.y1);
  assert.deepEqual(headingLayout('Card', { lines: [{ text: 'One' }] }).boxes, []);
});

test('a Card with one or two lines fills the frame height (frame-height passes)', { skip, timeout: 300000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-card-'));
  try {
    const shots = [
      { name: 'one', composition: 'Card', props: { seconds: 3, lines: [{ text: 'One line' }] } },
      { name: 'two', composition: 'Card', props: { seconds: 3, lines: [{ text: 'One line' }, { text: 'Another line', tone: 'dim' }] } },
      { name: 'head', composition: 'Card', props: { seconds: 3, heading: 'A card', lines: [{ text: 'One line' }, { text: 'Another line', tone: 'dim' }] } },
    ];
    const listFile = path.join(dir, 'motion.json');
    fs.writeFileSync(listFile, JSON.stringify({ video: path.join(root, 'sample'), out: path.join(dir, 'out'), shots }));
    const log = console.log;
    console.log = () => {};
    try { assert.equal(await main([listFile, '--still']), true); } finally { console.log = log; }
    const { w, h } = DEFAULT_QA.height;
    const model = backdropModel(w, h);
    for (const s of shots) {
      const png = path.join(dir, 'out', `${s.name}.draft.png`);
      const raw = spawnSync('ffmpeg', ['-v', 'error', '-i', png, '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 26 }).stdout;
      const box = contentBox(new Uint8Array(raw), w, h, { model, diff: DEFAULT_QA.height.contentDiff, line: DEFAULT_QA.height.contentLine });
      const v = heightVerdict([box], DEFAULT_QA.height.minShare);
      assert.ok(v.pass, `${s.name}: the content spans ${Math.round(v.share * 100)}% of the height`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
