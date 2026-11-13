// A preview made before the frame clock (parts cut to durSec/speed) carries the right cut hash but drifts from the
// timeline by up to about 1 s. Every step that picks a preview to time things against refuses one whose stamp has no
// clock: 'frames', and takes one that has it. The cut hash itself is unchanged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { previewProblem } from '../../meme/lib/page.mjs';
import { builtPreview } from '../../storyboard/lib/built.mjs';
import { draftState } from '../../storyboard/lib/draft.mjs';
import { readCut } from '../lib/cut.mjs';
import { cutStampOf, stampPath } from '../lib/stamp.mjs';
import { findPreview } from '../review.mjs';
import { pickPreview } from '../sketch.mjs';

/** A video folder with a cut list and a preview file at <output>/preview/cut.mp4 whose stamp is old-style or new. */
function project(t, { clock }) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-old-clock-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(root, 'Movies') } }));
  const raw = { name: 'Old clock', fps: 30, width: 320, height: 180, beats: [{ label: 'One', placeholder: 1.01 }, { label: 'Two', placeholder: 2 }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  const config = loadConfig(root).config;
  const dir = path.join(config.paths.output, 'preview');
  fs.mkdirSync(dir, { recursive: true });
  const video = path.join(dir, 'cut.mp4');
  fs.writeFileSync(video, 'not a real video');
  const cutHash = cutStampOf({ raw, file, root });
  // written by hand: old-style is exactly what writeStamp left before the frame clock
  fs.writeFileSync(stampPath(video), JSON.stringify({ cutHash, cut: 'cut.json', at: '2026-11-01T00:00:00.000Z', ...(clock ? { clock } : {}) }) + '\n');
  return { root, config, file, raw, video, cutHash };
}

// [name, check (p) => the reason or null, the message an old-clock preview gets (null: the check gives its own short reason)]
for (const [name, check, message] of [
  ['review findPreview', (p) => {
    try {
      return findPreview(p) === p.video ? null : 'not picked';
    } catch (e) {
      return e.message;
    }
  }, () => 'the preview was built on the old clock; rebuild it with yt build'],
  ['sketch pickPreview', (p) => {
    try {
      return pickPreview([p.video], p.cutHash) === p.video ? null : 'not picked';
    } catch (e) {
      return e.message;
    }
  }, () => 'the preview cut.mp4 was built on the old clock; rebuild it with yt build'],
  ['storyboard builtPreview', (p) => builtPreview(p).problem ?? null, () => 'cut.mp4 was built on the old clock; rebuild it with yt cut preview'],
  // the meme preview is made by yt cut preview on the meme cut, not by yt build: the message names that command
  ['meme page previewProblem', (p) => previewProblem({ previewFile: p.video, cutFile: p.file, root: p.root }), (p) => `the meme preview ${p.video} was built on the old clock; rebuild it with yt cut preview ${p.file}`],
  ['storyboard draftState', (p) => {
    const totalSec = 3;
    const s = draftState({ video: p.video, cutHash: p.cutHash }, { raw: p.raw, file: p.file, root: p.root, totalSec, readSeconds: () => totalSec });
    return s.ok ? null : s.why;
  }, null],
]) {
  test(`${name}: a preview stamped without the frame clock is refused, one with it is taken`, (t) => {
    const p = project(t, { clock: null });
    const old = check(p);
    assert.ok(old, 'the old-clock preview is refused');
    if (message) assert.equal(old, message(p));
    assert.equal(check(project(t, { clock: 'frames' })), null);
  });
}

test('the cut hash is the same as before: the clock lives beside it, not in it', (t) => {
  const p = project(t, { clock: 'frames' });
  const s = JSON.parse(fs.readFileSync(stampPath(p.video), 'utf8'));
  assert.equal(s.cutHash, cutStampOf({ raw: p.raw, file: p.file, root: p.root }));
  assert.ok(readCut(p.raw, { config: p.config }));
});
