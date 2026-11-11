// The sound-off rule: a sound cue lands 0 to 100 ms after a visible change at its spot (a swish may lead by up to 150 ms).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DEFAULT_QA } from '../lib/qa-config.mjs';
import { checkSound, cuesOnPreview, judgeCue, movedPixels } from '../lib/qa-sound.mjs';
import { RULES } from '../lib/qa-waivers.mjs';
import { gate, only, project, skip, writePreview } from './qa-rules-helpers.mjs';

const FPS = DEFAULT_QA.sound.fps;
const counts = (changeAt, n = 14, big = 500) => Array.from({ length: n }, (_, i) => (changeAt.includes(i) ? big : 0));

test('the thresholds are in config qa.sound with their reasons, and the rule is a known rule name', () => {
  const s = DEFAULT_QA.sound;
  assert.equal(s.maxLagSec, 0.1);
  assert.equal(s.swishLeadSec, 0.15);
  assert.ok(s.why && s.why.maxLagSec && s.why.swishLeadSec && s.why.minPixels);
  assert.ok(RULES.includes('sound-off'));
});

test('a cue 30 ms after a change passes', () => {
  const t0 = 1;
  const j = judgeCue({ t: t0 + 5 / FPS + 0.03, t0, counts: counts([5]) });
  assert.ok(j.ok);
  assert.ok(Math.abs(j.lag - 0.03) < 1e-9);
});

test('a cue 100 ms after a change passes, 150 ms after fails', () => {
  const c = counts([4]);
  assert.ok(judgeCue({ t: 4 / FPS + 0.1, t0: 0, counts: c }).ok);
  const bad = judgeCue({ t: 4 / FPS + 0.15, t0: 0, counts: c });
  assert.ok(!bad.ok);
  assert.ok(Math.abs(bad.near - 0.15) < 1e-9);
});

test('a cue before the change fails, but a swish may lead by up to 150 ms', () => {
  const c = counts([8]);
  assert.ok(!judgeCue({ t: 8 / FPS - 0.1, t0: 0, counts: c }).ok);
  assert.ok(judgeCue({ t: 8 / FPS - 0.1, t0: 0, counts: c, swish: true }).ok);
  assert.ok(!judgeCue({ t: 8 / FPS - 0.2, t0: 0, counts: c, swish: true }).ok);
});

test('a picture that never changes fails every cue; a long move passes a late cue inside it', () => {
  assert.ok(!judgeCue({ t: 0.3, t0: 0, counts: counts([]) }).ok);
  assert.ok(judgeCue({ t: 0.3, t0: 0, counts: counts([3, 4, 5, 6, 7, 8, 9]) }).ok);
});

test('a few stray pixels (grain) do not count as a change', () => {
  assert.ok(!judgeCue({ t: 0.2, t0: 0, counts: counts([3, 4, 5], 14, 5) }).ok);
});

test('the limits come from the config passed in', () => {
  const c = counts([4]);
  assert.ok(!judgeCue({ t: 4 / FPS + 0.15, t0: 0, counts: c }).ok);
  assert.ok(judgeCue({ t: 4 / FPS + 0.15, t0: 0, counts: c, cfg: { ...DEFAULT_QA.sound, maxLagSec: 0.2 } }).ok);
});

test('movedPixels counts the pixels that moved by the step or more', () => {
  assert.equal(movedPixels(new Uint8Array([0, 0, 0, 0, 10]), new Uint8Array([7, 8, 0, 20, 10])), 2);
});

test('cuesOnPreview puts the timeline times on the preview, names the beat and marks swishes; a cue past the end is left out', () => {
  const beats = [{ n: 1, label: 'a', start: 0, end: 4, tlStart: 0 }, { n: 2, label: 'b', start: 4, end: 9, tlStart: 4 }];
  const sfx = [{ at: 5.5, file: 'tick_001.ogg' }, { at: 3.9, file: 'whoosh_a.ogg' }, { at: 20, file: 'tick_001.ogg' }];
  const c = cuesOnPreview(sfx, beats);
  assert.deepEqual(c.map((x) => [x.n, x.startSec, x.swish]), [[2, 5.5, false], [1, 3.9, true]]);
});

test('checkSound writes a sound-off flag with the nearest change', () => {
  const f = checkSound([{ n: 3, file: 'tick_001.ogg', startSec: 9, ok: false, near: -0.18, swish: false }, { n: 4, file: 'tick_002.ogg', startSec: 10, ok: true }]);
  assert.equal(f.length, 1);
  assert.equal(f[0].rule, 'sound-off');
  assert.equal(f[0].severity, 'warn');
  assert.match(f[0].evidence, /180 ms after the cue/);
});

// ---- through the gate: the cue files are sine tones made here, in a folder of their own ----
const withSfx = (cues) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-'));
  for (const f of ['tick_test.wav', 'whoosh_test.wav']) spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=800:d=0.2', path.join(dir, f)]);
  return project({ video: { audio: { sfx: { dir } } }, cut: { sfx: cues } });
};

test('gate: a cue over a picture that changes at its time passes, a cue over a still picture gets sound-off (warning)', { skip, timeout: 180000 }, async () => {
  // the picture is still for 2 s, then flashes to a different one at 2.0 s and holds
  const p = withSfx([{ at: 2.03, file: 'tick_test.wav' }]);
  writePreview(p, "split=2[a][b];[a]negate[n];[n][b]overlay=enable='gte(t,2)'");
  const ok = await gate(p);
  assert.deepEqual(only(ok, 'sound-off'), []);
  p.write({ ...p.raw, sfx: [{ at: 4.5, file: 'tick_test.wav' }] });
  const bad = await gate(p);
  assert.deepEqual(only(bad, 'sound-off').map((f) => [f.beat, f.severity]), [[2, 'warn']]);
});
