import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { buildFcpxml } from '../lib/fcpxml.mjs';
import { fileSeconds, musicBed, placeMusic, readMusic } from '../lib/music.mjs';

const media = { A: '/x/a.mp4', T: '/x/title.wav', S: '/x/sting.wav' };

test('readMusic: checks src, beat numbers and ranges; defaults the fades', () => {
  const problems = [];
  const cues = readMusic([{ src: 'T', from: 1, to: 2, gain: -8 }, { src: 'S', from: 3 }], media, 3, problems);
  assert.deepEqual(problems, []);
  assert.deepEqual(cues[0], { src: 'T', from: 1, to: 2, gain: -8, fadeIn: 0.5, fadeOut: 1, inSec: 0, underVoice: false });
  assert.equal(cues[1].to, null);
  const bad = [];
  readMusic([{ src: 'Q', from: 0 }, { src: 'T', from: 2, to: 1 }, { src: 'T', from: 1, gain: 20 }], media, 3, bad);
  assert.equal(bad.length, 4, bad.join('\n'));
  assert.deepEqual(readMusic(undefined, media, 3, []), []);
});

test('placeMusic: a cue spans its beats, a sting plays its file once, nothing runs past the end', () => {
  const beats = [10, 5, 20];
  const placed = placeMusic(
    [
      { src: 'T', from: 2, to: 3, gain: 0, fadeIn: 0.5, fadeOut: 1, inSec: 0 },
      { src: 'S', from: 2, to: null, gain: 0, fadeIn: 0.5, fadeOut: 1, inSec: 0 },
      { src: 'T', from: 3, to: null, gain: 0, fadeIn: 0.5, fadeOut: 30, inSec: 0 },
    ],
    beats,
    (src) => (src === 'S' ? 2 : 100),
  );
  assert.deepEqual([placed[0].startSec, placed[0].durSec], [10, 25]);
  assert.deepEqual([placed[1].startSec, placed[1].durSec], [10, 2]);
  assert.deepEqual([placed[2].startSec, placed[2].durSec], [15, 20], 'cut at the end of the timeline');
  assert.equal(placed[2].fadeOut, 10, 'a fade is at most half the cue');
});

test('readCut carries the music; a bad cue is reported with the other problems', () => {
  const cut = readCut({ media: { A: '/x/a.mp4', T: '/x/t.wav' }, beats: [{ label: 'one', src: 'A', in: 0, dur: 2 }], music: [{ src: 'T', from: 1 }] });
  assert.equal(cut.music.length, 1);
  assert.throws(() => readCut({ media: { A: '/x/a.mp4' }, beats: [{ label: 'one', src: 'A', in: 0, dur: 2 }], music: [{ src: 'T', from: 1 }] }), /music cue 1: src "T"/);
});

test('musicBed: renders one track as long as the timeline, with the cue where it belongs', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-test-'));
  const tone = path.join(dir, 'tone.wav');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5:sample_rate=48000', '-y', tone]);
  assert.equal(r.status, 0);
  const cut = { media: { T: tone }, music: [{ src: 'T', from: 2, to: 2, gain: 0, fadeIn: 0, fadeOut: 0, inSec: 0 }] };
  const bed = musicBed(cut, [1, 2, 1], path.join(dir, 'bed.wav'));
  assert.ok(Math.abs(fileSeconds(bed.file) - 4) < 0.01);
  const level = (ss, t) => {
    const o = spawnSync('ffmpeg', ['-v', 'info', '-ss', String(ss), '-t', String(t), '-i', bed.file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
    return Number(/max_volume: (-?[\d.]+|-inf) dB/.exec(o)?.[1] ?? -999);
  };
  assert.ok(level(0, 0.9) < -80, 'silent before its beat');
  assert.ok(level(1.1, 1.8) > -30, 'the tone under beat 2'); // lavfi's sine peaks at -18 dB, -21 once made stereo
  assert.ok(level(3.1, 0.8) < -80, 'silent after');
  const again = musicBed(cut, [1, 2, 1], path.join(dir, 'bed.wav'));
  assert.equal(again.file, bed.file);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fcpxml: the bed is an audio-only asset connected under the first clip on lane -1', () => {
  const cut = { name: 'T', fps: 60, width: 3840, height: 2160, media: { A: '/x/a.mp4' }, beats: [{ scene: 'S', label: 'one', note: '', kind: 'clip', src: 'A', inSec: 2, durSec: 3 }] };
  const probes = { A: { width: 3840, height: 2160, fps: 60, durationSec: 10, audioChannels: 2, audioRate: 48000 } };
  const { xml } = buildFcpxml(cut, probes, { file: '/x/bed.wav', sec: 3 });
  assert.match(xml, /<asset id="r4" name="bed.wav" start="0s" duration="180\/60s" hasAudio="1"/);
  assert.match(xml, /<asset-clip ref="r4" lane="-1" name="Music bed" offset="120\/60s" start="0s" duration="180\/60s" audioRole="music"\/>/);
  assert.doesNotMatch(buildFcpxml(cut, probes).xml, /Music bed/);
});

test('readMusic: underVoice is a boolean, true is kept, a string is a problem', () => {
  const ok = [];
  const [a] = readMusic([{ src: 'T', from: 1, underVoice: true }], media, 3, ok);
  assert.deepEqual(ok, []);
  assert.equal(a.underVoice, true);
  const bad = [];
  readMusic([{ src: 'T', from: 1, underVoice: 'yes' }], media, 3, bad);
  assert.equal(bad.length, 1, bad.join('\n'));
  assert.match(bad[0], /underVoice/);
});
