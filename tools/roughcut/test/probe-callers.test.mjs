// The ffprobe callers share one cache: two checks on the same file spawn one ffprobe.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { probeCacheStats, resetProbeCache, setProbeCacheDir } from '../../core/lib/probe-cache.mjs';
import { fileSeconds } from '../lib/music.mjs';
import { probeTags } from '../lib/qa-colour.mjs';
import { probe } from '../build-timeline.mjs';
import { probeAudio } from '../lib/voice-mix.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('lint, timeline and colour checks probe a file once', { skip: !hasFfmpeg }, () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-callers-'));
  const f = path.join(d, 'a.mp4');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=d=1', '-f', 'lavfi', '-i', 'color=c=red:s=64x48:r=25:d=1', '-shortest', '-pix_fmt', 'yuv420p', f]);
  resetProbeCache(); setProbeCacheDir(null);
  assert.ok(Math.abs(fileSeconds(f) - 1) < 0.1);
  assert.equal(probeTags(f).pix_fmt, 'yuv420p');
  assert.equal(probe(f).width, 64);
  assert.equal(probeAudio(f).channels >= 1, true);
  assert.equal(probeCacheStats().spawned, 1);
});
