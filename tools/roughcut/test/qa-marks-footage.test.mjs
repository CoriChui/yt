import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkMarksFootage, trackedMarks, trackAt } from '../lib/qa-marks-footage.mjs';
import { DEFAULT_QA } from '../lib/qa-config.mjs';

// A 4 s clip, 1920 by 1080: a still grey field with a 120 px white square walking left to right (x = 300 + 300 t, y = 540).
function clip() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-marks-footage-'));
  const file = path.join(dir, 'plate.mp4');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x505050:s=1920x1080:r=25:d=4', '-f', 'lavfi', '-i', 'color=c=white:s=120x120:r=25:d=4',
    '-filter_complex', "[0][1]overlay=x='240+300*t':y=480", '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}

const rows = (f) => Array.from({ length: 41 }, (_, k) => { const t = k / 10; return [t, ...f(t), 130, 130]; });
const walking = rows((t) => [300 + 300 * t, 540]);
const frozen = rows(() => [300, 540]); // the box stays where the square was at 0 s (the 2026-12-11 freeze)
const shot = (events) => ({ beat: 1, shot: { name: 's1', composition: 'R1Story', props: { video: CLIP, events } } });
const CLIP = clip();

test('a bracket that follows its sprite passes', () => {
  assert.deepEqual(checkMarksFootage([shot([{ k: 'brackets', t: 0, end: 4, track: walking }])]), []);
});

test('a bracket frozen on an empty patch fails as mark-off-sprite', () => {
  const f = checkMarksFootage([shot([{ k: 'brackets', t: 0, end: 4, track: walking }, { k: 'brackets', t: 0, end: 4, track: frozen, meta: { ids: [2175] } }])]);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'mark-off-sprite');
  assert.equal(f[0].severity, 'error');
  assert.equal(f[0].marks.length, 1);
  assert.match(f[0].evidence, /events\[1\] \(ids 2175\)/);
});

test('still rings, still-declared marks and short marks are not judged', () => {
  const th = DEFAULT_QA.marksFootage;
  const m = trackedMarks({ events: [
    { k: 'ring', t: 0, end: 4, track: frozen },
    { k: 'brackets', t: 0, end: 4, track: frozen, meta: { still: true } },
    { k: 'brackets', t: 0, end: 0.5, track: frozen },
    { k: 'ring', t: 0, end: 4, track: walking },
  ] }, th);
  assert.deepEqual(m.map((x) => x.i), [3]);
});

test('trackAt is linear between rows and holds at the ends', () => {
  const r = [[1, 0, 0, 10, 10], [2, 100, 50, 10, 10]];
  assert.deepEqual(trackAt(r, 0), [0, 0, 10, 10]);
  assert.deepEqual(trackAt(r, 1.5), [50, 25, 10, 10]);
  assert.deepEqual(trackAt(r, 3), [100, 50, 10, 10]);
});
