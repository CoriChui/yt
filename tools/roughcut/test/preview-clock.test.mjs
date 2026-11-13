// The preview runs on the timeline's clock: a beat's picture and the voice placed on it start at the same moment,
// however many beats come before it. A beat whose length is not whole frames (dur 1.01 at 30 fps, a speed beat)
// used to come out a part of a frame long in picture but not in sound, so the voice ran early by about 1 s at beat 40.
// Measured on the finished mp4: the first frame of a white beat against the start of a tone placed on that beat.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { readCut } from '../lib/cut.mjs';
import { timelineStarts } from '../lib/timeline.mjs';
import { preview } from '../preview.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';
const ff = (args) => ffFixture(args);

/** Seconds of the first frame whose mean brightness is over 150 (the white beat), from the frames' own timestamps. */
function firstWhite(file) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-an', '-vf', 'scale=32:18,showinfo', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  for (const line of r.stderr.split('\n')) {
    const m = /pts_time:\s*([\d.]+).*?mean:\[(\d+)/.exec(line);
    if (m && Number(m[2]) > 150) return Number(m[1]);
  }
  return null;
}

/** Seconds where the tone starts: the end of the first stretch of silence. */
function toneStart(file) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-vn', '-af', 'silencedetect=n=-30dB:d=0.2', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /silence_end:\s*([\d.]+)/.exec(r.stderr);
  return m ? Number(m[1]) : null;
}

/**
 * A video folder with a dark silent clip, a white silent clip and a cut whose beats all come from the dark one, but
 * beat `mark` (1-based) comes from the white one. A tone is placed on the first frame of that beat: as the voice, or
 * with cue set as an sfx cue (a TEST FIXTURE tone in a cue folder made here) and no voice. The folder is removed after the test.
 */
function project(t, { fps, beats, mark, cue = false }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-clock-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  const dark = path.join(dir, 'dark.mp4');
  const white = path.join(dir, 'white.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=6', '-pix_fmt', 'yuv420p', dark]);
  ff(['-f', 'lavfi', '-i', 'color=c=white:s=320x180:r=30:d=6', '-pix_fmt', 'yuv420p', white]);
  const lib = path.join(dir, 'sfx');
  fs.mkdirSync(lib);
  const tone = path.join(lib, 'test-fixture-tone.wav');
  ff(['-f', 'lavfi', '-i', "aevalsrc=if(lt(t\\,0.5)\\,0.5*sin(2*PI*1000*t)\\,0):s=48000:c=stereo:d=1", tone]);
  const cut = {
    name: 'Clock', fps, width: 320, height: 180, media: { D: dark, W: white },
    beats: beats.map((b, i) => ({ label: `b${i + 1}`, src: i + 1 === mark ? 'W' : 'D', in: 0, ...b })),
  };
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') }, audio: { sfx: { dir: lib } } }));
  const config = loadConfig(root).config;
  const startFrame = timelineStarts(readCut(cut, { config }))[mark - 1].startFrame;
  if (cue) cut.sfx = [{ at: startFrame / fps, file: 'test-fixture-tone.wav', gain: 0 }];
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(cut));
  const voiceOverride = cue ? null : { file: tone, pieces: [{ beat: mark, srcFrame: 0, durFrames: Math.round(fps / 2), startFrame }], warnings: [] };
  return { ctx: { root, config, file, raw: cut }, voiceOverride, timelineSec: startFrame / fps };
}

/** Builds the preview and returns where the white beat and the tone start in it. */
function measure(p) {
  const r = preview(p.ctx, { height: 180, voiceOverride: p.voiceOverride });
  return { r, picture: firstWhite(r.dest), sound: toneStart(r.dest) };
}

test('40 beats of 1.01 s at 30 fps: the voice on beat 38 starts on its picture, within a frame', { skip, timeout: 300000 }, (t) => {
  const p = project(t, { fps: 30, beats: Array.from({ length: 40 }, () => ({ dur: 1.01 })), mark: 38 });
  const { r, picture, sound } = measure(p);
  assert.ok(picture !== null && sound !== null, `found picture ${picture} and sound ${sound}`);
  assert.ok(Math.abs(sound - picture) <= 1 / 30 + 1e-3, `tone at ${sound} s, white frame at ${picture} s`);
  // and both sit where Resolve has the beat
  assert.ok(Math.abs(picture - p.timelineSec) <= 1 / 30 + 1e-3, `white frame at ${picture} s, timeline beat at ${p.timelineSec} s`);
  assert.equal(r.partStarts[37], p.timelineSec);
});

test('speed beats (dur 2.0 at speed 1.5) between odd-length beats keep picture and voice together', { skip, timeout: 300000 }, (t) => {
  const beats = Array.from({ length: 24 }, (_, i) => (i % 2 ? { dur: 1.01 } : { dur: 2.0, speed: 1.5 }));
  const p = project(t, { fps: 30, beats, mark: 23 });
  const { picture, sound } = measure(p);
  assert.ok(picture !== null && sound !== null, `found picture ${picture} and sound ${sound}`);
  assert.ok(Math.abs(sound - picture) <= 1 / 30 + 1e-3, `tone at ${sound} s, white frame at ${picture} s`);
  assert.ok(Math.abs(picture - p.timelineSec) <= 1 / 30 + 1e-3, `white frame at ${picture} s, timeline beat at ${p.timelineSec} s`);
});

test('a 60 fps cut with odd-frame beats: the 30 fps preview stays on the timeline clock', { skip, timeout: 300000 }, (t) => {
  // 1.02 s at 60 fps is 61 frames: half a preview frame left over per beat, so a beat edge is at most 1/60 s off the timeline
  const p = project(t, { fps: 60, beats: Array.from({ length: 40 }, () => ({ dur: 1.02 })), mark: 38 });
  const { picture, sound } = measure(p);
  assert.ok(picture !== null && sound !== null, `found picture ${picture} and sound ${sound}`);
  assert.ok(Math.abs(sound - picture) <= 1 / 60 + 1e-3, `tone at ${sound} s, white frame at ${picture} s`);
  assert.ok(Math.abs(picture - p.timelineSec) <= 1 / 60 + 1e-3, `white frame at ${picture} s, timeline beat at ${p.timelineSec} s`);
});

test('an sfx cue at a beat start on the timeline plays on the first frame of that beat in the preview', { skip, timeout: 300000 }, (t) => {
  const p = project(t, { fps: 30, beats: Array.from({ length: 40 }, () => ({ dur: 1.01 })), mark: 38, cue: true });
  const { r, picture, sound } = measure(p);
  assert.equal(r.sfx, 1);
  assert.ok(picture !== null && sound !== null, `found picture ${picture} and sound ${sound}`);
  assert.ok(Math.abs(sound - picture) <= 1 / 30 + 1e-3, `cue at ${sound} s, white frame at ${picture} s`);
  assert.ok(Math.abs(picture - p.timelineSec) <= 1 / 30 + 1e-3, `white frame at ${picture} s, timeline beat at ${p.timelineSec} s`);
});
