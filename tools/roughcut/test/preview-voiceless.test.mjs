// preview() with voiceless: true leaves the voice track out altogether (what the voice booth plays), writes <cut>-novoice.mp4, and
// stamps it voiceless. It never reads voice.file, so a recording that is not timed yet does not stop it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { preview } from '../preview.mjs';
import { readStamp } from '../lib/stamp.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

function project() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-novoice-')));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '6', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  fs.utimesSync(clip, new Date('2026-01-01T00:00:00Z'), new Date('2026-01-01T00:00:00Z'));
  const raw = { name: 'V', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2, voice: 'Hello there.' }, { label: 'Two', src: 'A', in: 2, dur: 2 }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  // voice.file points at a recording that does not exist and was never timed: a normal preview would stop on it
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, voice: { file: path.join(dir, 'nope.wav') } }));
  return { dir, root, file, raw, config: loadConfig(root).config };
}

test('voiceless: no voice plan is read, the file is <cut>-novoice.mp4, and the stamp says voiceless', { skip, timeout: 120000 }, () => {
  const p = project();
  const ctx = { root: p.root, config: p.config, file: p.file, raw: p.raw };
  assert.throws(() => preview(ctx, { run: () => {} }), /not timed yet/);
  const calls = [];
  const r = preview(ctx, { voiceless: true, run: (args) => calls.push(args) });
  assert.equal(path.basename(r.dest), 'cut-novoice.mp4');
  assert.equal(r.voice, 0);
  assert.equal(readStamp(r.dest).voiceless, true);
  assert.ok(!calls.some((a) => a.some((x) => String(x).includes('nope.wav'))), 'the voice file is not an input');
  // a normal preview is not marked
  const n = preview(ctx, { voiceless: false, voiceOverride: { file: null, pieces: [] }, run: () => {} });
  assert.equal(readStamp(n.dest).voiceless, undefined);
  fs.rmSync(p.dir, { recursive: true });
});
