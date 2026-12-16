import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { frameOverruns, padMedia, padShortClips } from '../lib/pad-media.mjs';
import { probe } from '../build-timeline.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pad-test-'));
const cutOf = (file, durSec, inSec = 0) => ({ fps: 60, media: { A: file }, beats: [{ kind: 'clip', src: 'A', label: 'x', inSec, durSec }] });

test('frameOverruns counts frames past the file the way the FCPXML does', () => {
  const probes = { A: { durationSec: 2.1333 } }; // 128 frames
  assert.deepEqual(frameOverruns(cutOf('/a.mp4', 2.15), probes).over.map((o) => o.frames), [1]);
  assert.deepEqual(frameOverruns(cutOf('/a.mp4', 2.1333), probes).over, []);
  assert.deepEqual(frameOverruns(cutOf('/a.mp4', 2.2), probes).over.map((o) => o.frames), [4]);
});

test('padShortClips leaves more than 2 frames to overruns(), and pads 1 or 2 with one note', () => {
  const probes = { A: { durationSec: 2.1333 } };
  const far = padShortClips(cutOf('/a.mp4', 2.2), probes, { dir: '/x', probe: () => ({}), pad: () => assert.fail('must not pad') });
  assert.deepEqual(far.notes, []);
  const calls = [];
  const r = padShortClips(cutOf('/a.mp4', 2.1667), probes, { dir: '/x', probe: () => ({ durationSec: 2.1667 }), pad: (f, o) => { calls.push(o); return '/x/a-pad.mp4'; } });
  assert.equal(calls[0].want, 130);
  assert.equal(r.cut.media.A, '/x/a-pad.mp4');
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /padded a\.mp4 by 2 frames/);
});

test('padMedia makes a longer copy with the same size and leaves the source alone', () => {
  const dir = tmp();
  const src = path.join(dir, 'clip.mp4');
  const g = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=60:duration=2.1333', '-f', 'lavfi', '-i', 'sine=duration=2.1333', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', src], { encoding: 'utf8' });
  assert.equal(g.status, 0, g.stderr);
  const before = fs.readFileSync(src);
  const cut = cutOf(src, 2.15);
  const probes = { A: probe(src) };
  const r = padShortClips(cut, probes, { dir: path.join(dir, 'padded'), probe });
  assert.notEqual(r.cut.media.A, src);
  assert.deepEqual(fs.readFileSync(src), before);
  const p = r.probes.A;
  assert.equal(p.width, 320);
  assert.ok(p.audioChannels > 0);
  assert.deepEqual(frameOverruns(r.cut, r.probes).over, []);
  assert.equal(padMedia(src, { want: Math.round(p.durationSec * 60), fps: 60, dir: path.join(dir, 'padded') }), r.cut.media.A, 'made once');
});
