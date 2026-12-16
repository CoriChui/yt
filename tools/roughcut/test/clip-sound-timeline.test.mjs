// yt cut timeline with the clip's own sound ducked under the voice (W9). The goldens were written by the code before W9
// (YT_WRITE_GOLDEN=1 writes them again): a cut with no voice, a cut with clip sound off, and an old cut whose voice only
// sits over a muted clip and a placeholder must keep exactly that FCPXML. Tiny generated fixtures only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { writeSource } from '../../audio/lib/source.mjs';
import { expandHome, loadConfig } from '../../core/lib/project.mjs';
import { ffFixture } from '../../core/test/ff-fixture.mjs';
import { runTimeline } from '../build-timeline.mjs';
import { probePaths } from '../lib/probe-music.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const goldens = path.join(here, 'fixtures', 'clip-sound');
const has = (bin) => ['-version', '--version', '-v'].some((f) => spawnSync(bin, [f]).status === 0);
const dtd = expandHome(loadConfig(null).config.fcpxml.dtd.file);
const skip = (!has('ffmpeg') && 'no ffmpeg') || ((!fs.existsSync(dtd) || !has('xmllint')) && 'no DTD or xmllint (run ./install)');

/** Words read at a steady pace from t0, one every 0.4 s, each 0.3 s long. */
const say = (text, t0) => text.split(' ').map((word, i) => ({ word, start: +(t0 + i * 0.4).toFixed(3), end: +(t0 + i * 0.4 + 0.3).toFixed(3) }));

/**
 * A video folder: a clip with a 440 Hz tone (A), the same picture with no audio stream (S), and a voice recording whose
 * lines are `lines` ([text, recording second]) for the beats with a voice line, timed with yt audio retime when voiced.
 */
function project({ beats, lines = [], voiced = true, video = {} }) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clip-tl-')));
  const root = path.join(dir, 'video');
  const movies = path.join(dir, 'Movies');
  fs.mkdirSync(path.join(movies, 'v', 'audio'), { recursive: true });
  fs.mkdirSync(root);
  const clip = path.join(dir, 'clip.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x202030:s=320x180:r=30:d=20', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=20', '-shortest', '-pix_fmt', 'yuv420p', '-c:a', 'aac', clip]);
  const still = path.join(dir, 'still.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x302020:s=320x180:r=30:d=20', '-pix_fmt', 'yuv420p', still]);
  const voice = path.join(movies, 'v', 'audio', 'take1.wav');
  ffFixture(['-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=12', voice]);
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify({ name: 'Clip sound', fps: 30, width: 320, height: 180, media: { A: clip, S: still }, beats }));
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: movies }, ...(voiced ? { voice: { file: voice } } : {}), ...video }));
  if (voiced) {
    fs.writeFileSync(path.join(dir, 'w.json'), JSON.stringify(lines.flatMap(([text, at]) => say(text, at))));
    writeSource(path.join(dir, 'w.json'), voice);
    const r = spawnSync(process.execPath, [yt, 'audio', 'retime', path.join(dir, 'w.json'), '--write'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  }
  const file = path.join(root, 'cut.json');
  const build = (opts = {}) => {
    const logs = [];
    const log = console.log;
    console.log = (...a) => logs.push(a.join(' '));
    try {
      const res = runTimeline({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) }, { gaps: true, ...opts });
      return { ...res, xml: fs.readFileSync(res.fcpxml, 'utf8'), out: logs.join('\n') };
    } finally {
      console.log = log;
    }
  };
  return { dir, root, file, movies, build };
}

/** The FCPXML with the temp folder and the content hashes in file names made fixed. */
// the voice sits in a per-build clips-<MMDD-HHMM> folder now (stable.mjs); the golden keeps the path without it
const norm = (xml, dir) => xml.split(dir).join('/TMP').replace(/clips-\d{4}-\d{4}\//g, '').replace(/-[0-9a-f]{8,16}(?=\.)/g, '-HASH');

function golden(name, xml) {
  const f = path.join(goldens, `${name}.fcpxml`);
  if (process.env.YT_WRITE_GOLDEN === '1') {
    fs.mkdirSync(goldens, { recursive: true });
    fs.writeFileSync(f, xml);
  }
  assert.equal(xml, fs.readFileSync(f, 'utf8'), `${name} differs from the FCPXML before clip sound`);
}

const BEATS = [
  { label: 'Quiet', src: 'A', in: 0, dur: 2 },
  { label: 'Said', src: 'A', in: 3, dur: 3, voice: 'one two three' },
  { label: 'Muted', src: 'A', in: 7, dur: 2, mute: true },
];

test('a cut with no voice builds the FCPXML it built before clip sound', { skip, timeout: 120000 }, () => {
  const p = project({ beats: BEATS, voiced: false });
  golden('no-voice', norm(p.build().xml, p.dir));
  assert.ok(!fs.existsSync(path.join(p.movies, 'v', 'build', 'clip-sound')));
});

test('with audio.clipSound off the FCPXML is the one before clip sound', { skip, timeout: 120000 }, () => {
  const p = project({ beats: BEATS, lines: [['one two three', 2]], video: { audio: { clipSound: { enabled: false } } } });
  golden('clip-sound-off', norm(p.build().xml, p.dir));
  assert.ok(!fs.existsSync(path.join(p.movies, 'v', 'build', 'clip-sound')));
});

test('an old cut whose voice only sits over a muted clip and a placeholder builds as before', { skip, timeout: 120000 }, () => {
  const beats = [
    { label: 'Quiet', src: 'A', in: 0, dur: 2 },
    { label: 'Muted', src: 'A', in: 3, dur: 3, mute: true, voice: 'one two' },
    { label: 'Card', placeholder: 3, voice: 'three four' },
    { label: 'End', src: 'A', in: 10, dur: 2 },
  ];
  const p = project({ beats, lines: [['one two', 2], ['three four', 6]] });
  golden('voice-off-clips', norm(p.build().xml, p.dir));
  assert.ok(!fs.existsSync(path.join(p.movies, 'v', 'build', 'clip-sound')));
});

/** The spine element of a beat (by its name) and the clips connected to it. */
const element = (xml, name) => new RegExp(`<asset-clip ref="(r\\d+)" name="${name}"[^>]*>([\\s\\S]*?)\\n {12}</asset-clip>`).exec(xml);
const assetName = (xml, id) => new RegExp(`<asset id="${id}" name="([^"]+)"`).exec(xml)[1];

// beat 2 is voiced and ducked; the muted, meme, silent-source and sped beats are voiced too; beat 1 is quiet
const MIXED = [
  { label: 'Quiet', src: 'A', in: 0, dur: 2 },
  { label: 'Said', src: 'A', in: 3, dur: 3, voice: 'one two three' },
  { label: 'Muted', src: 'A', in: 7, dur: 2, mute: true, voice: 'four five' },
  { label: 'Silent', src: 'S', in: 0, dur: 2, voice: 'six seven' },
  { label: 'Fast', src: 'A', in: 10, dur: 3, speed: 1.5, voice: 'eight nine' },
];
const MIXED_LINES = [['one two three', 1], ['four five', 3], ['six seven', 5], ['eight nine', 7]];

test('a voiced clip beat plays its silent copy and its sound sits ducked on lane -5; the others keep their own', { skip, timeout: 180000 }, () => {
  const p = project({ beats: MIXED, lines: MIXED_LINES });
  const r = p.build();
  const said = element(r.xml, 'Said');
  assert.match(assetName(r.xml, said[1]), /^clip-nosound-[0-9a-f]{8}\.mp4$/);
  // beat 2 starts at frame 60, its clip at source frame 90: the clip sound hangs at the beat start, from 0, the beat long
  const sound = /<asset-clip ref="(r\d+)" lane="-5" name="Clip sound beat 2" offset="90\/30s" start="0s" duration="90\/30s" audioRole="effects"\/>/.exec(said[2]);
  assert.ok(sound, said[2]);
  assert.match(assetName(r.xml, sound[1]), /^clip-[0-9a-f]{16}\.wav$/);
  const baked = path.join(p.movies, 'v', 'build', 'clip-sound');
  assert.ok(fs.readdirSync(baked).some((f) => f === assetName(r.xml, sound[1])));
  // the quiet beat and the silent-source beat keep their own clips; the muted beat its old silent copy with -96 dB
  assert.equal(assetName(r.xml, element(r.xml, 'Quiet')[1]), 'clip.mp4');
  assert.equal(assetName(r.xml, element(r.xml, 'Silent')[1]), 'still.mp4');
  assert.match(element(r.xml, 'Muted')[2], /adjust-volume amount="-96dB"/);
  // the sped beat bakes from its retimed file
  const fast = element(r.xml, 'Fast');
  assert.match(fast[2], /name="Clip sound beat 5"/);
  assert.equal((r.xml.match(/lane="-5"/g) || []).length, 2, 'beats 2 and 5 only');
  assert.match(r.out, /clip sound: 2 beats ducked under the voice \(baked, -12 dB\)/);
  // the Resolve hand-off lists them for the hook audio check
  const listed = /clipSoundFiles = \{ ([^}]*) \},/.exec(fs.readFileSync(r.handoff, 'utf8'))?.[1] ?? '';
  assert.deepEqual(listed.split(', ').map((s) => JSON.parse(s)).sort(), fs.readdirSync(baked).sort());
});

test('a second build renders no clip sound; a changed line time renders only that beat again', { skip, timeout: 180000 }, () => {
  const p = project({ beats: MIXED, lines: MIXED_LINES });
  p.build();
  const baked = path.join(p.movies, 'v', 'build', 'clip-sound');
  const first = new Map(fs.readdirSync(baked).map((f) => [f, fs.statSync(path.join(baked, f)).mtimeMs]));
  p.build();
  assert.deepEqual(new Map(fs.readdirSync(baked).map((f) => [f, fs.statSync(path.join(baked, f)).mtimeMs])), first, 'nothing rendered again');
  const raw = JSON.parse(fs.readFileSync(p.file, 'utf8'));
  raw.beats[1].voiceAt = 0.6;
  fs.writeFileSync(p.file, JSON.stringify(raw));
  p.build();
  const now = fs.readdirSync(baked);
  assert.equal(now.length, first.size + 1, 'one new file');
  for (const [f, t] of first) assert.equal(fs.statSync(path.join(baked, f)).mtimeMs, t, `${f} untouched`);
});

test('with keyframes asked for and a passing probe, clip sound is still baked and the build says so once', { skip, timeout: 180000 }, () => {
  const p = project({ beats: MIXED.slice(0, 2), lines: MIXED_LINES.slice(0, 1), video: { audio: { music: { resolveVolume: 'keyframes' } } } });
  const f = probePaths(loadConfig(p.root).config).result;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ usable: true, valueForm: 'db' }));
  const r = p.build();
  assert.equal((r.out.match(/clip sound: keyframes are not built for clip sound yet/g) || []).length, 1, r.out);
  assert.match(r.out, /clip sound: 1 beats ducked under the voice \(baked, -12 dB\)/);
});

test('a beat with its own level is baked without a voice, and beats with none keep their own clip', { skip, timeout: 180000 }, () => {
  const p = project({ beats: [BEATS[0], { label: 'Low', src: 'A', in: 3, dur: 3, ownSound: true, gain: -20, fadeIn: 0.5 }], voiced: false });
  const r = p.build();
  assert.match(element(r.xml, 'Low')[2], /lane="-5" name="Clip sound beat 2"/);
  assert.match(assetName(r.xml, element(r.xml, 'Low')[1]), /^clip-nosound-/);
  assert.equal(assetName(r.xml, element(r.xml, 'Quiet')[1]), 'clip.mp4');
  assert.match(r.out, /clip sound: 1 more beats baked with their own level/);
  assert.doesNotMatch(r.out, /ducked under the voice/);
});

test('a Short\'s ownSound beat keeps its own file\'s sound over the silent render, at its speed', { skip, timeout: 180000 }, () => {
  const p = project({ beats: [
    { label: 'Quiet', src: 'A', in: 0, dur: 2 },
    { label: 'Own', src: 'A', in: 3, dur: 3, speed: 1.5, ownSound: true },
    { label: 'Muted', src: 'A', in: 7, dur: 2, ownSound: true, mute: true },
  ], voiced: false });
  const render = path.join(p.dir, 'short.mp4');
  ffFixture(['-f', 'lavfi', '-i', 'color=c=0x203020:s=320x180:r=30:d=8', '-pix_fmt', 'yuv420p', render]);
  const r = p.build({ focus: { 'focus-0': { file: render, inSec: 0 }, 'focus-1': { file: render, inSec: 2 }, 'focus-2': { file: render, inSec: 4 } } });
  const own = element(r.xml, 'Own');
  assert.equal(assetName(r.xml, own[1]), 'short.mp4');
  assert.match(own[2], /lane="-5" name="Clip sound beat 2"[^>]*duration="60\/30s"/);
  assert.equal((r.xml.match(/lane="-5"/g) || []).length, 1, 'only the unmuted ownSound beat');
  const wav = fs.readdirSync(path.join(p.movies, 'v', 'build', 'clip-sound'));
  assert.equal(wav.length, 1);
  const vol = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-i', path.join(p.movies, 'v', 'build', 'clip-sound', wav[0]), '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  assert.ok(Number(/mean_volume:\s*(-?[\d.]+)/.exec(vol)[1]) > -40, vol);
});

test('the timeline step writes its phase seconds to the step stats and one summary line', { skip, timeout: 120000 }, () => {
  const p = project({ beats: BEATS, voiced: false });
  const stats = path.join(p.dir, 'stats.json');
  process.env.YT_STEP_STATS = stats;
  try {
    const r = p.build();
    const j = JSON.parse(fs.readFileSync(stats, 'utf8'));
    assert.ok(j.timeline.sec >= 0);
    for (const k of ['setup', 'probe', 'fcpxml', 'validation']) assert.equal(typeof j.timeline.phases[k], 'number', k);
    assert.match(r.out, /timeline phases: .* \(total [\d.]+ s\)/);
  } finally {
    delete process.env.YT_STEP_STATS;
  }
});
