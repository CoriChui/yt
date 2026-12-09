import assert from 'node:assert/strict';
import { test } from 'node:test';

import { fixFilter, judge, limitFor, parseLoudnorm } from '../lib/loudness.mjs';

// Real ffmpeg 8.1 stderr tail from: ffmpeg -i voice.wav -af loudnorm=I=-14:TP=-1:LRA=11:print_format=json -f null -
const STDERR = `  Stream #0:0: Audio: pcm_s16le, 22050 Hz, mono, s16, 352 kb/s
      encoder         : Lavc62.28.100 pcm_s16le
[Parsed_loudnorm_0 @ 0x8e0c0cfc0] 
{
	"input_i" : "-15.92",
	"input_tp" : "-1.53",
	"input_lra" : "1.20",
	"input_thresh" : "-25.95",
	"output_i" : "-13.95",
	"output_tp" : "-1.00",
	"output_lra" : "1.70",
	"output_thresh" : "-23.98",
	"normalization_type" : "dynamic",
	"target_offset" : "-0.05"
}
[out#0/null @ 0x8e0c0c840] video:0KiB audio:4642KiB subtitle:0KiB other streams:0KiB global headers:0KiB muxing overhead: unknown
size=N/A time=00:00:12.40 bitrate=N/A speed=84.9x elapsed=0:00:00.14`;

test('parseLoudnorm reads the measurement block from ffmpeg output', () => {
  assert.deepEqual(parseLoudnorm(STDERR), { i: -15.92, tp: -1.53, lra: 1.2, thresh: -25.95, offset: -0.05 });
});

test('parseLoudnorm throws when there is no JSON or a value is bad', () => {
  assert.throws(() => parseLoudnorm('nothing here'), /no loudnorm JSON/);
  assert.throws(() => parseLoudnorm('{ "input_i" : "-inf", "input_tp": "0", "input_lra": "0", "input_thresh": "0", "target_offset": "0" }'), /bad value/);
});

test('judge: within 1 LU and under the peak ceiling passes', () => {
  assert.equal(judge({ i: -14.8, tp: -1.2 }).pass, true);
  assert.equal(judge({ i: -15.92, tp: -1.53 }).pass, false);
  assert.equal(judge({ i: -15.92, tp: -1.53 }).delta, -1.9);
  assert.equal(judge({ i: -14, tp: -0.5 }).peakOk, false);
  assert.equal(judge({ i: -16.2, tp: -3 }, -16, -1).pass, true);
});

test('fixFilter feeds the measurement back in', () => {
  const f = fixFilter(parseLoudnorm(STDERR));
  assert.match(f, /measured_I=-15.92/);
  assert.match(f, /measured_TP=-1.53/);
  assert.match(f, /offset=-0.05/);
  assert.match(f, /linear=true/);
});

test('the fix aims below the true-peak ceiling, since the filter can overshoot it slightly', () => {
  const f = fixFilter(parseLoudnorm(STDERR), -14, -1, 11, 0.5);
  assert.match(f, /:TP=-1\.5:/);
  assert.match(fixFilter(parseLoudnorm(STDERR)), /:TP=-1\.5:/, 'the margin defaults to 0.5 dB');
});

test('a take whose gain would push its peaks over the ceiling gets a limiter before the linear gain', () => {
  const hot = { i: -18.9, tp: -0.4, lra: 2.8, thresh: -29, offset: 0 };
  const limit = limitFor(hot, -14, -1, 0.5);
  // gain +4.9 dB, peaks must end at -1.5 dBTP with 1 dB slack: limit at -7.4 dBFS
  assert.ok(Math.abs(20 * Math.log10(limit) - -7.4) < 0.01, String(limit));
  assert.match(fixFilter(hot), /^alimiter=limit=0\.4\d+:level=0:attack=5:release=50,loudnorm=/);
  const calm = { i: -18.9, tp: -8, lra: 2.8, thresh: -29, offset: 0 };
  assert.equal(limitFor(calm, -14, -1, 0.5), null);
  assert.match(fixFilter(calm), /^loudnorm=/);
});
