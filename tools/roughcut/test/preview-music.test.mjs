// The preview's music bed ducks under the voice (the one envelope), and musicBed:false leaves the bed out.
// Sounds are TEST FIXTURES (sine tones made here), never library tracks.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { writeSource } from '../../audio/lib/source.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { cutStamp } from '../lib/stamp.mjs';
import { readStamp } from '../lib/stamp.mjs';
import { preview } from '../preview.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

function levelBetween(file, from, to) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(r.stderr);
  return m && m[1] !== '-inf' ? Number(m[1]) : -91;
}

const say = (text, t0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.4).toFixed(3), end: +(t0 + i * 0.4 + 0.3).toFixed(3) }));

function project(over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-music-'));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'Movies');
  fs.mkdirSync(path.join(out, 'v', 'audio'), { recursive: true });
  fs.mkdirSync(path.join(out, 'v', 'memes'), { recursive: true });
  fs.mkdirSync(root);
  const ff = (args) => ffFixture(args);
  const clip = path.join(dir, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=10', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '10', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const voice = path.join(out, 'v', 'audio', 'take1.wav');
  ff(['-f', 'lavfi', '-i', "aevalsrc=if(between(t\\,5\\,6.4)\\,0.5*sin(2*PI*1000*t)\\,0):s=48000:d=9", voice]);
  const music = path.join(dir, 'music.wav');
  ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=50:sample_rate=48000', music]);
  ff(['-f', 'lavfi', '-i', 'sine=frequency=900:duration=0.3:sample_rate=48000', '-af', 'volume=7', path.join(out, 'v', 'memes', 'test-fixture-meme.wav')]);
  const cut = {
    name: 'Music preview', fps: 30, width: 320, height: 180, media: { A: clip, M: music },
    beats: [{ label: 'Quiet', src: 'A', in: 0, dur: 2 }, { label: 'Said', src: 'A', in: 4, dur: 2, voice: 'one two three' }, { label: 'After', src: 'A', in: 6, dur: 4 }],
    music: [{ src: 'M', from: 1, to: 3, gain: -6, fadeIn: 0, fadeOut: 0 }],
    sfx: [{ at: 1.5, file: 'test-fixture-meme.wav', gain: 0, meme: 'fixture-meme' }],
    ...over,
  };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(cut));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, voice: { file: voice } }));
  fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(say('one two three', 5.0)));
  writeSource(path.join(dir, 'w.json'), voice);
  const t = spawnSync(process.execPath, [yt, 'audio', 'retime', path.join(dir, 'w.json'), '--write'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  return { dir, root, out, file, ctx: () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) }) };
}

test('the preview bed is held under the voice (no underVoice); musicBed:false leaves the bed out and keeps the voice and the meme sound', { skip, timeout: 180000 }, () => {
  const p = project();
  const full = preview(p.ctx());
  assert.equal(full.music, 1);
  const clear = levelBetween(full.dest, 0.3, 1.0);
  const bare = path.join(p.out, 'v', 'preview', 'cut-nomusic.mp4');
  const r = preview(p.ctx(), { musicBed: false, out: bare });
  assert.equal(r.music, 0);
  assert.ok(levelBetween(bare, 0.3, 1.0) < -50, 'no music where the bed would play');
  assert.ok(levelBetween(bare, 1.45, 1.65) > -50, 'the meme sound is still there');
  assert.ok(levelBetween(bare, 2.3, 3.5) > -20, 'the voice is still there');
  // a cue without underVoice is held at the floor under the voice: the music adds nothing to the spoken window
  assert.ok(Math.abs(levelBetween(full.dest, 2.4, 3.2) - levelBetween(bare, 2.4, 3.2)) < 1, 'music is held silent under speech');
  assert.equal(readStamp(bare).cutHash, readStamp(full.dest).cutHash, 'the same cut fingerprint');
  assert.equal(readStamp(bare).cutHash, cutStamp(JSON.parse(fs.readFileSync(p.file, 'utf8'))));
  assert.ok(levelBetween(full.dest, 0.3, 1.0) > -30, 'the normal preview keeps its bed');
});

test('a draft voice counts each piece as one stretch of speech for the music', { skip, timeout: 180000 }, () => {
  const p = project();
  // beat 2 starts at 2 s (frame 60); the piece plays from 0.5 s into it for 1 s
  const pieces = [{ beat: 2, srcFrame: 0, durFrames: 30, startFrame: 75 }];
  preview(p.ctx(), { run: () => {}, voiceOverride: { file: path.join(p.out, 'v', 'audio', 'take1.wav'), pieces } });
  const stamp = JSON.parse(fs.readFileSync(path.join(p.out, 'v', 'preview', 'parts', 'music-bed.wav.json'), 'utf8'));
  assert.deepEqual(stamp[2], [{ start: 2.5, end: 3.5 }]);
});

test('the duck lines up with the voice when beats are not whole frames (40 beats of 1.01 s at 30 fps)', { skip, timeout: 180000 }, () => {
  const beats = Array.from({ length: 40 }, (_, i) => ({ label: `b${i + 1}`, src: 'A', in: 0, dur: 1.01, ...(i === 37 ? { voice: 'one two three' } : {}) }));
  const p = project({ beats, music: [{ src: 'M', from: 1, to: 40, gain: -6, fadeIn: 0, fadeOut: 0 }], sfx: [] });
  // the voice line is beat 38; its first word is 1 frame plus 0.2333 s into the beat, which starts after 37 preview beats of
  // 1.01 s (the timeline's beats are 30 frames each, so on the timeline clock the word would be 0.37 s early)
  const word = 37 * 1.01 + 1 / 30 + (5.0 - 143 / 30);
  const r = preview(p.ctx());
  const bed = path.join(p.out, 'v', 'preview', 'parts', 'music-bed.wav');
  // the bed is a sine cue held at the floor under speech: it drops out where the duck starts (about 0.03 s before the word)
  const sd = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-i', bed, '-af', 'silencedetect=n=-50dB:d=0.3', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const start = Number(/silence_start: ([\d.]+)/.exec(sd)?.[1]);
  assert.ok(Math.abs(start - word) <= 1 / 30 + 0.04, `the duck is down at ${start}, the voice word is at ${word}`);
  assert.equal(r.voice, 1);
});

test('musicBed:false without out writes <cut>-nomusic.mp4 and leaves the normal preview alone', { skip, timeout: 180000 }, () => {
  const p = project();
  const full = preview(p.ctx());
  const before = fs.statSync(full.dest).mtimeMs;
  const bare = preview(p.ctx(), { musicBed: false });
  assert.equal(path.basename(bare.dest), 'cut-nomusic.mp4');
  assert.notEqual(bare.dest, full.dest);
  assert.equal(fs.statSync(full.dest).mtimeMs, before);
  assert.ok(levelBetween(full.dest, 0.3, 1.0) > -30);
});
