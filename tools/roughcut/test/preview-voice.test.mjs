// The preview plays the recorded voice where the timeline has it (beat start plus voiceAt), with the
// artifact's own sound lowered under it, and is unchanged when the video has no voice yet.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { writeSource } from '../../audio/lib/source.mjs';
import { duckFilter, voiceMixArgs } from '../lib/voice-mix.mjs';
import { cutStampOf, readStamp } from '../lib/stamp.mjs';
import { preview } from '../preview.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !ffmpegOk && 'no ffmpeg';

const ff = (args) => ffFixture(args);

/** Mean volume (dB) of a file's sound between two seconds; -91 is silence. */
function meanDb(file, from, to) {
  const r = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(r.stderr);
  return m && m[1] !== '-inf' ? Number(m[1]) : -91;
}

/** Words read at a steady pace from t0, one every 0.4 s, each 0.3 s long. */
const say = (text, t0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.4).toFixed(3), end: +(t0 + i * 0.4 + 0.3).toFixed(3) }));

/**
 * A video folder with a silent clip and a two-beat cut (2 s each); the second beat has a voice line.
 * The recording is silent except for a tone at 5.0 to 6.4 s, where the line's words are.
 */
function project({ withVoice, clipTone = false, silentVoice = false, video = {} }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-prev-voice-'));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'Movies');
  fs.mkdirSync(path.join(out, 'v', 'audio'), { recursive: true });
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=10', '-f', 'lavfi', '-i', clipTone ? 'sine=f=440:r=48000:d=10' : 'anullsrc=r=48000:cl=stereo', '-t', '10', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const voice = path.join(out, 'v', 'audio', 'take1.wav');
  ff(['-f', 'lavfi', '-i', silentVoice ? 'anullsrc=r=48000:cl=mono:d=9' : "aevalsrc=if(between(t\\,5\\,6.4)\\,0.5*sin(2*PI*1000*t)\\,0):s=48000:d=9", ...(silentVoice ? ['-t', '9'] : []), voice]);
  const cut = {
    name: 'Voice preview', fps: 30, width: 320, height: 180, media: { A: clip },
    beats: [
      { label: 'Quiet', src: 'A', in: 0, dur: 2 },
      { label: 'Said', src: 'A', in: 4, dur: 2, voice: 'one two three' },
    ],
  };
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify(cut));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: out }, ...(withVoice ? { voice: { file: voice } } : {}), ...video }));
  if (withVoice) {
    fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(say('one two three', 5.0)));
    writeSource(path.join(dir, 'w.json'), voice);
    const r = spawnSync(process.execPath, [yt, 'audio', 'retime', path.join(dir, 'w.json'), '--write'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  const file = path.join(root, 'cut.json');
  return { root, ctx: () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) }) };
}

test('the preview plays the voice at the beat start plus voiceAt, cut from where the line is in the recording', { skip, timeout: 120000 }, () => {
  const p = project({ withVoice: true });
  const r = preview(p.ctx());
  assert.equal(r.voice, 1);
  // beat 2 starts at 2.0 s; the piece starts lead (0.25) before the first word, which lands at 2.0 + voiceAt (0.25)
  assert.ok(meanDb(r.dest, 0.1, 1.9) < -80, `silence before the line, got ${meanDb(r.dest, 0.1, 1.9)} dB`);
  assert.ok(meanDb(r.dest, 2.4, 3.4) > -30, `the voice during the line, got ${meanDb(r.dest, 2.4, 3.4)} dB`);
});

test('the preview is stamped with the cut list it was made from', { skip, timeout: 120000 }, () => {
  const p = project({ withVoice: false });
  const ctx = p.ctx();
  const r = preview(ctx);
  assert.equal(readStamp(r.dest).cutHash, cutStampOf({ raw: ctx.raw, file: ctx.file, root: ctx.root }));
});

test('without a voice file the preview is the clips alone', { skip, timeout: 120000 }, () => {
  const p = project({ withVoice: false });
  const r = preview(p.ctx());
  assert.equal(r.voice, 0);
  assert.ok(meanDb(r.dest, 0.1, 3.9) < -80);
});

test('the voice mix delays each piece to its preview time and lowers the clips under it', () => {
  const pieces = [{ beat: 2, srcFrame: 143, durFrames: 51, startFrame: 60 }];
  const args = voiceMixArgs({ joined: '/p/joined.mp4', voice: '/v/take.wav', pieces, fps: 30, previewStarts: [0, 2.01], timelineStarts: [0, 60], duckDb: -12, out: '/p/out.mp4' });
  const fc = args[args.indexOf('-filter_complex') + 1];
  // from 143/30 s of the recording, 51 frames long, at the preview's beat 2 start (2.01 s) plus 0 frames into the beat
  assert.match(fc, /\[s0\]atrim=start=4\.766667:duration=1\.7,asetpts=PTS-STARTPTS,adelay=2010:all=1/);
  assert.match(fc, /\[0:a\]volume=-12dB:enable='between\(t,2\.01,3\.71\)'\[art\]/);
  assert.match(fc, /amix=inputs=2:normalize=0:duration=first/);
  assert.equal(duckFilter([], -12), 'anull');
  // a music bed with no voice is the second input
  const bedOnly = voiceMixArgs({ joined: '/p/j.mp4', voice: null, pieces: [], fps: 30, previewStarts: [0], timelineStarts: [0], duckDb: -12, out: '/p/o.mp4', bed: '/p/bed.wav' });
  assert.deepEqual(bedOnly.filter((a, i) => bedOnly[i - 1] === '-i'), ['/p/j.mp4', '/p/bed.wav']);
  assert.match(bedOnly[bedOnly.indexOf('-filter_complex') + 1], /^\[0:a\]anull\[art\];\[art\]\[1:a\]amix=inputs=2/);
});

test('the clip sound follows the one envelope: 12 dB down under the words, full before them', { skip, timeout: 120000 }, () => {
  // a silent voice, so the level heard is the clip's tone alone; the words sit at 2.25 to 3.05 s on the timeline
  const p = project({ withVoice: true, clipTone: true, silentVoice: true });
  const r = preview(p.ctx());
  const before = meanDb(r.dest, 0.3, 1.5);
  const under = meanDb(r.dest, 2.4, 2.9);
  assert.ok(Math.abs(before - under - 12) < 1, `before ${before} dB, under the words ${under} dB`);
});

test('with audio.clipSound off the preview keeps the old switch over the whole voice piece', { skip, timeout: 180000 }, () => {
  const off = preview(project({ withVoice: true, clipTone: true, silentVoice: true, video: { audio: { clipSound: { enabled: false } } } }).ctx());
  const on = preview(project({ withVoice: true, clipTone: true, silentVoice: true }).ctx());
  // the piece starts lead (0.25 s) before the first word, at 2.0 s: the old switch is fully down from there, while the
  // envelope ramps down from 2.02 s to the word's lead at 2.17 s, so at 2.1 s it is still on the way down
  const full = meanDb(off.dest, 0.3, 1.5);
  const offRamp = meanDb(off.dest, 2.1, 2.16);
  const onRamp = meanDb(on.dest, 2.1, 2.16);
  assert.ok(Math.abs(full - offRamp - 12) < 1, `off: full ${full} dB, at 2.1 s ${offRamp} dB`);
  assert.ok(onRamp - offRamp > 2, `on: at 2.1 s ${onRamp} dB, off ${offRamp} dB`);
});
