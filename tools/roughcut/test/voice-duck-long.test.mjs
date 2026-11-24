// The artifact-sound duck (audio.clipSound off) stays inside ffmpeg's expression limit on a long voice.
// Same kind as bug 7ab2: one between() per voice piece, and ffmpeg refuses a sum of more than 100 terms.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import { duckFilter } from '../lib/voice-mix.mjs';

test('a duck over 300 separate voice pieces is a filter ffmpeg accepts', () => {
  const places = Array.from({ length: 300 }, (_, i) => ({ at: i * 2, dur: 1.5 }));
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono:d=1', '-af', duckFilter(places, -12), '-f', 'null', '-']);
  assert.equal(r.status, 0, String(r.stderr).slice(-300));
});

test('voice pieces that touch make one duck span', () => {
  const f = duckFilter([{ at: 0, dur: 1 }, { at: 1, dur: 1 }, { at: 5, dur: 1 }], -12);
  assert.equal(f, "volume=-12dB:enable='between(t,0,2)+between(t,5,6)'");
});
