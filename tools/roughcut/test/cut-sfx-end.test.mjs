// The sound studio saves a cue as round3(clamp(at, 0, total)), with total the timeline's whole-frame length. When that
// total rounds up at the third decimal the cue sits a hair past the end. The cut list must still read: a cue inside the
// last frame past the end plays nothing (placeSfx drops it), so only a cue more than one frame past the end is refused.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readSfx } from '../../audio/lib/sfx.mjs';
import { readCut } from '../lib/cut.mjs';
import { timelineStarts } from '../lib/timeline.mjs';

const round3 = (x) => Math.round(x * 1000) / 1000;

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-end-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'tick.wav'), '');
  return { paths: {}, timeline: { fps: 30, width: 1920, height: 1080 }, audio: { sfx: { dir } } };
}

const cutOf = (fps, lens, at) => ({ fps, width: 320, height: 180, beats: lens.map((d, i) => ({ label: `b${i + 1}`, placeholder: d })), sfx: [{ at, file: 'tick.wav' }] });
const totalOf = (fps, lens) => timelineStarts(readCut({ ...cutOf(fps, lens, 0), sfx: undefined }, { config: { timeline: { fps, width: 320, height: 180 } } })).at(-1).end;

for (const [name, fps, lens] of [
  ['30 fps, one beat of 37.08 s', 30, [37.08]],
  ['60 fps, 37 beats of 1.02 s', 60, Array.from({ length: 37 }, () => 1.02)],
]) {
  test(`${name}: the studio's end cue (the total rounded to 3 places, a hair past it) reads, and a cue clearly past is refused`, (t) => {
    const config = setup(t);
    const total = totalOf(fps, lens);
    const at = round3(total);
    assert.ok(at > total, `the example rounds up: total ${total}, cue ${at}`);
    assert.equal(readCut(cutOf(fps, lens, at), { config }).sfx.length, 1);
    assert.throws(() => readCut(cutOf(fps, lens, round3(total + 0.1)), { config }), /after the end of the cut/);
    assert.throws(() => readCut(cutOf(fps, lens, round3(total + 1 / fps + 0.002)), { config }), /after the end of the cut/);
  });
}

test('readSfx with fps allows one frame past totalSec, and without fps none', () => {
  const run = (opts, at) => {
    const problems = [];
    readSfx([{ at, file: 'a.wav' }], { has: () => true, totalSec: 10, problems, ...opts });
    return problems;
  };
  assert.deepEqual(run({ fps: 30 }, 10.03), []);
  assert.match(run({ fps: 30 }, 10.04)[0], /after the end of the cut/);
  assert.match(run({}, 10.001)[0], /after the end of the cut/);
});
