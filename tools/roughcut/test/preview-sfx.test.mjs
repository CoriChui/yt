// The preview mixes the cut list's sound cues in at their timeline time, at least audio.sfx.maxBelowVoiceDb under
// the voice's peak. The sounds are TEST FIXTURES (sine tones made here), never library sounds.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { peakDb } from '../../audio/lib/sfx.mjs';
import { writeSource } from '../../audio/lib/source.mjs';
import { preview } from '../preview.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const skip = spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg';

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

/** Peak (dB) of a file's sound between two seconds; -91 is silence. */
function peakBetween(file, from, to) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(r.stderr);
  return m && m[1] !== '-inf' ? Number(m[1]) : -91;
}

const say = (text, t0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.4).toFixed(3), end: +(t0 + i * 0.4 + 0.3).toFixed(3) }));

test('the preview mixes a cue at its time, under the voice peak, and is silent elsewhere', { skip, timeout: 120000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-sfx-'));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'Movies');
  const lib = path.join(dir, 'sfx');
  fs.mkdirSync(path.join(out, 'v', 'audio'), { recursive: true });
  fs.mkdirSync(lib);
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=10', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '10', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  // TEST FIXTURE voice: a 1 kHz tone at 5.0 to 6.4 s, peak 0.5 (-6 dB)
  const voice = path.join(out, 'v', 'audio', 'take1.wav');
  ff(['-f', 'lavfi', '-i', "aevalsrc=if(between(t\\,5\\,6.4)\\,0.5*sin(2*PI*1000*t)\\,0):s=48000:d=9", voice]);
  // TEST FIXTURE cue: a 600 Hz tone, 0.3 s, near full scale
  ff(['-f', 'lavfi', '-i', 'sine=frequency=600:duration=0.3:sample_rate=48000', '-af', 'volume=7', path.join(lib, 'test-fixture-tone.wav')]);
  const cut = {
    name: 'Cue preview', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [{ label: 'Quiet', src: 'A', in: 0, dur: 2 }, { label: 'Said', src: 'A', in: 4, dur: 2, voice: 'one two three' }],
    sfx: [{ at: 1, file: 'test-fixture-tone.wav', gain: 0 }],
  };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(cut));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, voice: { file: voice }, audio: { sfx: { dir: lib } } }));
  fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(say('one two three', 5.0)));
  writeSource(path.join(dir, 'w.json'), voice);
  const t = spawnSync(process.execPath, [yt, 'audio', 'retime', path.join(dir, 'w.json'), '--write'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  assert.equal(t.status, 0, t.stdout + t.stderr);

  const r = preview({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  assert.equal(r.sfx, 1);
  assert.equal(r.voice, 1);
  const cue = peakBetween(r.dest, 0.95, 1.4);
  const spoken = peakBetween(r.dest, 2.3, 3.5);
  assert.ok(cue > -60, `the cue is heard, got ${cue} dB`);
  assert.ok(cue <= spoken - 12 + 0.7, `cue ${cue} dB must be 12 dB under the voice ${spoken} dB`);
  assert.ok(peakBetween(r.dest, 0.1, 0.9) < -80, 'silence before the cue');
  assert.ok(peakDb(voice) > -7);
  assert.ok(r.warnings.some((w) => /turned down/.test(w)));
});

test('preview segment key changes with the meme gain', { skip, timeout: 120000 }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-meme-'));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'Movies');
  fs.mkdirSync(path.join(out, 'v', 'audio'), { recursive: true });
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=4:sample_rate=48000', '-af', 'volume=7', '-t', '4', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const cut = { name: 'Meme', fps: 30, width: 320, height: 180, media: { A: clip }, beats: [{ label: 'Meme', src: 'A', in: 0, dur: 2, meme: 'wow' }, { label: 'Said', src: 'A', in: 2, dur: 2, voice: 'one two three' }] };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(cut));
  const run = (level) => {
    const voice = path.join(out, 'v', 'audio', `take-${level}.wav`);
    ff(['-f', 'lavfi', '-i', 'sine=frequency=1000:duration=3:sample_rate=48000', '-af', `volume=${level}`, voice]);
    fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, voice: { file: voice } }));
    fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(say('one two three', 1)));
    writeSource(path.join(dir, 'w.json'), voice);
    const t = spawnSync(process.execPath, [yt, 'audio', 'retime', path.join(dir, 'w.json'), '--write'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
    assert.equal(t.status, 0, t.stdout + t.stderr);
    return preview({ root, config: loadConfig(root).config, file, raw: cut });
  };
  const parts = path.join(out, 'v', 'preview', 'parts');
  const a = run(4);
  const first = fs.readdirSync(parts).filter((f) => f.endsWith('.mp4') && f !== 'joined.mp4').sort();
  assert.ok(a.warnings.some((w) => /meme wow/.test(w)), a.warnings.join('|'));
  const b = run(1);
  const second = fs.readdirSync(parts).filter((f) => f.endsWith('.mp4') && f !== 'joined.mp4').sort();
  assert.ok(second.length > first.length, 'a different voice peak gives a different meme gain and a new segment');
});
