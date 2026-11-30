import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { beatLoudness, integratedLufs, masterGain, parseEbur128, predictMix, readLoudness } from '../lib/loudness.mjs';

const LOG = `[Parsed_ebur128_0 @ 0x1] t: 0.0999792  TARGET:-23 LUFS    M:-120.7 S:-120.7     I: -70.0 LUFS       LRA:   0.0 LU
[Parsed_ebur128_0 @ 0x1] t: 0.199979   TARGET:-23 LUFS    M: -18.5 S:-120.7     I: -18.5 LUFS       LRA:   0.0 LU
[Parsed_ebur128_0 @ 0x1] t: 0.299979   TARGET:-23 LUFS    M: -17.0 S:-120.7     I: -17.6 LUFS       LRA:   0.0 LU
something else
`;

test('parseEbur128 reads the momentary loudness at each time, silence as null', () => {
  const f = parseEbur128(LOG);
  assert.equal(f.length, 3);
  assert.deepEqual(f.map((x) => x.t), [0.0999792, 0.199979, 0.299979]);
  assert.deepEqual(f.map((x) => x.m), [null, -18.5, -17]);
});

test('beatLoudness is the energy mean of the momentary values in the first window of each beat, after the 0.4 s the meter needs', () => {
  const frames = [];
  for (let t = 0.1; t < 4.05; t += 0.1) frames.push({ t, m: t <= 2 ? -30 : -12 });
  const per = beatLoudness(frames, [{ start: 0, end: 2 }, { start: 2, end: 4 }], { windowSec: 1.5 });
  assert.ok(Math.abs(per[0] - -30) < 0.01, String(per[0]));
  assert.ok(Math.abs(per[1] - -12) < 0.01, String(per[1]));
  // a beat with no sound at all has no loudness to compare
  assert.deepEqual(beatLoudness([{ t: 0.5, m: null }, { t: 1, m: null }], [{ start: 0, end: 2 }], { windowSec: 3 }), [null]);
});

const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
test('readLoudness measures a made-up file: two tones 18 dB apart', { skip: !ffmpegOk }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-loud-'));
  const f = path.join(dir, 'two.wav');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-filter_complex', '[0:a]volume=-30dB[a];[1:a]volume=-12dB[b];[a][b]concat=n=2:v=0:a=1', f], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const per = beatLoudness(readLoudness(f), [{ start: 0, end: 2 }, { start: 2, end: 4 }], { windowSec: 1.5 });
  assert.ok(Math.abs(per[1] - per[0] - 18) < 1, `${per}`);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('integratedLufs gates silence and the quiet parts, as the standard does', () => {
  const at = (m, n) => Array.from({ length: n }, (_, i) => ({ t: i / 10, m }));
  assert.equal(integratedLufs(at(-16, 50)), -16);
  assert.equal(integratedLufs([...at(-16, 50), ...at(null, 50), ...at(-40, 50)]), -16);
  assert.equal(integratedLufs(at(null, 5)), null);
});

test('integratedLufs agrees with the meter on a real file', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-int-')), 'a.wav');
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=440:d=6,volume=volume=if(lt(t\\,3)\\,0.5\\,0.1):eval=frame', f]);
  const log = spawnSync('ffmpeg', ['-nostats', '-hide_banner', '-i', f, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const meter = Number(/Integrated loudness:\s+I:\s+(-?[\d.]+)/.exec(log)[1]);
  assert.ok(Math.abs(integratedLufs(readLoudness(f)) - meter) <= 0.1);
});

test('predictMix names the gain that lands on the target; a Short has no master gain', () => {
  const config = { audio: { targetLufs: -14, toleranceLu: 1, masterGainDb: 0 } };
  const p = predictMix(-16, config);
  assert.ok(!p.ok);
  assert.match(p.text, /audio\.masterGainDb 2 in video\.json/);
  const q = predictMix(-16, { audio: { ...config.audio, masterGainDb: 2 } });
  assert.ok(q.ok);
  assert.equal(q.lufs, -14);
  assert.doesNotMatch(q.text, /video\.json/);
  assert.equal(masterGain({ short: { name: 's' }, audio: { masterGainDb: 2 } }), 0);
  assert.equal(predictMix(null, config), null);
});
