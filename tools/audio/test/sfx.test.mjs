// Sound cues: the cut list's sfx list, where each cue lands in the preview, how loud it may be next to the voice,
// and the ffmpeg graph that mixes them. The tone files here are TEST FIXTURES made with ffmpeg's sine source at run
// time in a temp folder. They are never library sounds and never shipped.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readCut } from '../../roughcut/lib/cut.mjs';
import { lint } from '../../roughcut/lib/lint.mjs';
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';
import { licenceProblem, sourceFields } from '../lib/sfx-library.mjs';
import { cueChain, cueCeilingDb, limitCues, limitedSfx, peakDb, placeSfx, readSfx, renderCueFiles, sfxBed, sfxDir, sourcedNames, sfxFilter, sfxSettings, sfxSources, toPreviewTime, voicePeakFor } from '../lib/sfx.mjs';
import { voiceMixArgs } from '../../roughcut/lib/voice-mix.mjs';

const has = (names) => (f) => names.includes(f);
const lib = (names = ['tick.wav', 'pop.wav']) => ({ has: has(names), dir: '/lib' });

/** A TEST FIXTURE tone: a sine of hz for sec seconds at peak vol (0..1; the sine source is 1/8 of full scale), written to dir/name. */
function fixtureTone(dir, name, { hz = 440, sec = 0.5, vol = 0.5 } = {}) {
  const file = path.join(dir, name);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=${sec}:sample_rate=48000`, '-af', `volume=${vol * 8}`, '-c:a', 'pcm_s16le', file]);
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-test-'));

test('sfxSettings: defaults, and the config keys win', () => {
  assert.deepEqual(sfxSettings({}), {
    dir: '~/Movies/yt/sfx/assets',
    sources: 'assets/sfx/SOURCES.md',
    library: '~/Movies/yt/sfx',
    downloads: '~/Downloads',
    alternatives: 8,
    studio: { idleMinutes: 60, port: 0 },
    freesound: { maxSec: 6 },
    house: { perKind: 16, kinds: ['tap', 'click', 'swish', 'whoosh', 'reveal', 'fail', 'impact', 'pop'] },
    maxBelowVoiceDb: 12,
    tailMs: 150,
  });
  assert.equal(sfxSettings({ audio: { sfx: { maxBelowVoiceDb: 15 } } }).maxBelowVoiceDb, 15);
  assert.deepEqual(sfxSettings({ audio: { sfx: { studio: { port: 5 } } } }).studio, { idleMinutes: 60, port: 5 });
});

test('the cue folder is outside the repo and the licence list inside', () => {
  assert.equal(sfxDir({}), path.join(os.homedir(), 'Movies/yt/sfx/assets'));
  assert.equal(sfxSources({}), path.join(FOUNDATION_ROOT, 'assets/sfx/SOURCES.md'));
  assert.ok(!sfxDir({}).startsWith(FOUNDATION_ROOT));
});

test('readSfx: no list is no cues; a good cue is read with its defaults', () => {
  const problems = [];
  assert.deepEqual(readSfx(undefined, { ...lib(), totalSec: 10, problems }), []);
  const got = readSfx([{ at: '0:02.5', file: 'tick.wav' }, { at: 4, file: 'pop.wav', gain: -9, pitch: 2 }], { ...lib(), totalSec: 10, problems });
  assert.deepEqual(problems, []);
  assert.deepEqual(got, [{ at: 2.5, file: 'tick.wav', gain: -6, pitch: 0 }, { at: 4, file: 'pop.wav', gain: -9, pitch: 2 }]);
});

test('readSfx: every problem is named by cue number', () => {
  const problems = [];
  readSfx([
    { at: 3, file: 'missing.wav' },
    { at: 99, file: 'tick.wav' },
    { at: 1, file: '../tick.wav' },
    { at: 1, file: 'tick.wav', gain: 3 },
    { at: 1, file: 'tick.wav', pitch: 20 },
    { file: 'tick.wav' },
    'x',
  ], { ...lib(), totalSec: 10, problems });
  assert.equal(problems.length, 7);
  assert.match(problems[0], /sfx cue 1: file "missing.wav" is not in the sound library/);
  assert.match(problems[1], /sfx cue 2: at 99 is after the end of the cut/);
  assert.match(problems[2], /sfx cue 3: file must be a name in the library/);
  assert.match(problems[3], /sfx cue 4: gain is out of range/);
  assert.match(problems[4], /sfx cue 5: pitch is out of range/);
  assert.match(problems[5], /sfx cue 6: at is missing/);
  assert.match(problems[6], /sfx cue 7: must be an object/);
  assert.deepEqual(readSfx({}, { ...lib(), totalSec: 1, problems: [] }), []);
});

test('readCut and lint carry the sfx list', () => {
  const cut = { fps: 30, width: 1920, height: 1080, media: {}, beats: [{ label: 'a', placeholder: 4 }, { label: 'b', placeholder: 4 }], sfx: [{ at: 5, file: 'nope.wav' }] };
  const config = { timeline: { fps: 30, width: 1920, height: 1080 }, audio: { sfx: { dir: '/definitely/not/here' } } };
  assert.match(lint(cut, { config }).problems.join('\n'), /sfx cue 1: file "nope.wav" is not in the sound library/);
  const dir = tmp();
  fixtureTone(dir, 'tick.wav');
  const ok = readCut({ ...cut, sfx: [{ at: 5, file: 'tick.wav' }] }, { config: { ...config, audio: { sfx: { dir } } } });
  assert.deepEqual(ok.sfx, [{ at: 5, file: 'tick.wav', gain: -6, pitch: 0 }]);
  assert.deepEqual(readCut({ ...cut, sfx: undefined }, { config }).sfx, []);
  fs.rmSync(dir, { recursive: true });
});

test('toPreviewTime: a timeline time goes to the same offset into the same beat of the preview', () => {
  const timeline = [0, 4, 9];
  const preview = [0, 4.1, 9.2];
  assert.equal(toPreviewTime(5, timeline, preview), 5.1);
  assert.equal(toPreviewTime(0, timeline, preview), 0);
  assert.equal(toPreviewTime(10, timeline, preview), 10.2);
});

test('placeSfx: cues in preview time, sorted, cut off at the end', () => {
  const cues = [{ at: 5, file: 'pop.wav', gain: -6, pitch: 0 }, { at: 1, file: 'tick.wav', gain: -6, pitch: 0 }];
  const placed = placeSfx(cues, { timelineStarts: [0, 4], previewStarts: [0, 4.1], fileSec: (f) => (f === 'pop.wav' ? 2 : 0.5), totalSec: 6 });
  assert.deepEqual(placed.map((p) => [p.file, p.startSec, p.durSec]), [['tick.wav', 1, 0.5], ['pop.wav', 5.1, 0.9]]);
});

test('voicePeakFor: a voice file is measured; with no voice yet the cues are held under the level yt audio brings a voice to', () => {
  const config = { audio: { peakDbtp: -1, peakMargin: 0.5 } };
  assert.deepEqual(voicePeakFor(null, config), { peak: -1.5, assumed: true });
  assert.deepEqual(voicePeakFor('/no/such/voice.wav', config), { peak: -1.5, assumed: true });
  assert.deepEqual(voicePeakFor(null, { audio: { peakDbtp: -2 } }), { peak: -2, assumed: true });
  const dir = tmp();
  const voice = fixtureTone(dir, 'voice.wav', { vol: 0.25 });
  const r = voicePeakFor(voice, config);
  assert.equal(r.assumed, false);
  assert.ok(Math.abs(r.peak - peakDb(voice)) < 1e-9);
  // the stand-in voice gives a real ceiling, so a temp-voice preview never plays cues at whatever level they were written
  assert.equal(cueCeilingDb(voicePeakFor(null, config).peak, 12), -13.5);
});

test('cueCeilingDb and limitCues: a cue stays maxBelow dB under the voice peak and is turned down, never up', () => {
  assert.equal(cueCeilingDb(-3, 12), -15);
  assert.equal(cueCeilingDb(null, 12), null);
  const placed = [
    { file: 'loud.wav', gain: -6, startSec: 0, durSec: 1 },
    { file: 'quiet.wav', gain: -6, startSec: 2, durSec: 1 },
  ];
  const peaks = { 'loud.wav': -1, 'quiet.wav': -30 };
  const r = limitCues(placed, peaks, -15);
  // loud: -1 - 6 = -7 dB, must be -15, so 8 dB lower; quiet: -36 already under
  assert.deepEqual(r.cues.map((c) => c.gain), [-14, -6]);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /loud.wav .* turned down 8.0 dB/);
  assert.deepEqual(limitCues(placed, peaks, null).cues.map((c) => c.gain), [-6, -6]);
  assert.match(limitCues(placed, peaks, null).notes[0], /no voice/);
});

test('limitCues: a meme cue at -2 dB with voice peak -1 is turned down to -7', () => {
  const placed = [{ file: 'wow.mp3', gain: 0, startSec: 0, durSec: 1, meme: 'wow' }];
  const r = limitCues(placed, { 'meme:wow.mp3': -2 }, (c) => cueCeilingDb(-1, c.meme === undefined ? 12 : 6));
  assert.equal(r.cues[0].gain, -5);
  assert.equal(-2 + r.cues[0].gain, -7);
  assert.match(r.notes[0], /wow.mp3 .* turned down 5.0 dB/);
});

test('limitCues: a library cue keeps the 12 dB ceiling', () => {
  const placed = [{ file: 'tick.wav', gain: 0, startSec: 0, durSec: 1 }, { file: 'wow.mp3', gain: 0, startSec: 1, durSec: 1, meme: 'wow' }];
  const r = limitCues(placed, { 'tick.wav': -2, 'meme:wow.mp3': -2 }, (c) => cueCeilingDb(-1, c.meme === undefined ? 12 : 6));
  assert.deepEqual(r.cues.map((c) => c.gain), [-11, -5]);
});

test('sfxBed: a meme cue is read from the meme folder and held 6 dB under the voice', () => {
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, 'memes'), { recursive: true });
  fixtureTone(path.join(out, 'memes'), 'wow.wav', { vol: 0.9, sec: 0.5 });
  const voice = fixtureTone(dir, 'voice.wav', { vol: 0.5, hz: 200, sec: 2 });
  const cut = { sfx: [{ at: 1, file: 'wow.wav', gain: 0, pitch: 0, meme: 'wow' }] };
  const config = { paths: { output: out }, audio: { sfx: { dir } }, memes: { maxBelowVoiceDb: 6, vault: '~/MemeVault' } };
  const bedFile = path.join(dir, 'bed.wav');
  const args = { config, voiceFile: voice, timelineStarts: [0], previewStarts: [0], totalSec: 3, out: bedFile };
  const bed = sfxBed(cut, args);
  const vp = peakDb(voice);
  const bp = peakDb(bedFile);
  assert.ok(bp <= vp - 6 + 0.6 && bp > vp - 6 - 4, `bed ${bp} vs voice ${vp}`);
  assert.equal(bed.notes.length, 1);
  // the stamp changes when the file changes
  const m1 = fs.statSync(bedFile).mtimeMs;
  fixtureTone(path.join(out, 'memes'), 'wow.wav', { vol: 0.9, sec: 0.5, hz: 500 });
  fs.utimesSync(path.join(out, 'memes', 'wow.wav'), new Date(), new Date(Date.now() + 5000));
  sfxBed(cut, args);
  assert.notEqual(fs.statSync(bedFile).mtimeMs, m1);
  fs.rmSync(dir, { recursive: true });
});

test('sfxFilter: trim, pitch, gain, a short fade-out tail, delay, one mix at the full length', () => {
  const placed = [{ file: 'tick.wav', gain: -9, pitch: 0, startSec: 1, durSec: 0.5 }, { file: 'pop.wav', gain: -12, pitch: 12, startSec: 2.25, durSec: 1 }];
  const f = sfxFilter(placed, 6, { tailMs: 150 });
  assert.match(f, /\[0:a\]atrim=duration=0.500/);
  assert.match(f, /afade=t=out:st=0.350:d=0.150/);
  assert.match(f, /volume=-9dB,adelay=1000\|1000\[c0\]/);
  assert.match(f, /asetrate=96000,aresample=48000,atempo=0.5/);
  assert.match(f, /adelay=2250\|2250\[c1\]/);
  assert.match(f, /\[c0\]\[c1\]amix=inputs=2:normalize=0:dropout_transition=0,apad=whole_dur=6.000,atrim=duration=6.000\[sfx\]/);
  assert.match(sfxFilter([placed[0]], 6, { tailMs: 0 }), /^\[0:a\]atrim.*volume=-9dB,adelay=1000\|1000\[c0\];\[c0\]anull,apad/);
  assert.ok(!/afade/.test(sfxFilter([placed[0]], 6, { tailMs: 0 })));
});

test('peakDb measures a fixture tone', () => {
  const dir = tmp();
  const f = fixtureTone(dir, 'tone.wav', { vol: 0.5 });
  const p = peakDb(f);
  assert.ok(p > -6.5 && p < -5.5, `peak ${p}`);
  fs.rmSync(dir, { recursive: true });
});

test('sfxBed: a cue never ends up above the voice ceiling, measured on the rendered bed', () => {
  const dir = tmp();
  fixtureTone(dir, 'loud.wav', { vol: 0.9, sec: 0.5 });
  const voice = fixtureTone(dir, 'voice.wav', { vol: 0.5, hz: 200, sec: 2 });
  const cut = { sfx: [{ at: 1, file: 'loud.wav', gain: 0, pitch: 0 }] };
  const out = path.join(dir, 'bed.wav');
  const bed = sfxBed(cut, { config: { audio: { sfx: { dir } } }, voiceFile: voice, timelineStarts: [0], previewStarts: [0], totalSec: 3, out });
  assert.equal(bed.placed.length, 1);
  const vp = peakDb(voice);
  const bp = peakDb(out);
  assert.ok(bp <= vp - 12 + 0.6, `bed peak ${bp} vs voice ${vp}`);
  // a mono file loses 3 dB in the mono to stereo upmix, so the bed may sit a little under the ceiling
  assert.ok(bp > vp - 12 - 4, `bed is not silent: ${bp}`);
  assert.equal(bed.notes.length, 1);
  // a second call with the same inputs keeps the file
  const m1 = fs.statSync(out).mtimeMs;
  sfxBed(cut, { config: { audio: { sfx: { dir } } }, voiceFile: voice, timelineStarts: [0], previewStarts: [0], totalSec: 3, out });
  assert.equal(fs.statSync(out).mtimeMs, m1);
  fs.rmSync(dir, { recursive: true });
});

test('sfxBed: no cues is no bed', () => {
  assert.equal(sfxBed({ sfx: [] }, { config: {}, voiceFile: null, timelineStarts: [0], previewStarts: [0], totalSec: 3, out: '/x' }), null);
});

test('voiceMixArgs takes the sfx bed as one more input, after the music bed', () => {
  const base = { joined: 'j.mp4', voice: 'v.wav', pieces: [{ beat: 1, startFrame: 0, srcFrame: 0, durFrames: 30 }], fps: 30, previewStarts: [0], timelineStarts: [0], duckDb: -12, out: 'o.mp4' };
  const a = voiceMixArgs({ ...base, bed: 'bed.wav', sfx: 'sfx.wav' });
  assert.deepEqual(a.filter((x, i) => a[i - 1] === '-i'), ['j.mp4', 'v.wav', 'bed.wav', 'sfx.wav']);
  const fc = a[a.indexOf('-filter_complex') + 1];
  assert.match(fc, /\[2:a\]\[3:a\]amix=inputs=4|\[art\]\[p0\]\[2:a\]\[3:a\]amix=inputs=4/);
  const b = voiceMixArgs({ ...base, pieces: [], voice: null, sfx: 'sfx.wav' });
  assert.deepEqual(b.filter((x, i) => b[i - 1] === '-i'), ['j.mp4', 'sfx.wav']);
  assert.match(b[b.indexOf('-filter_complex') + 1], /\[art\]\[1:a\]amix=inputs=2/);
});

test('readSfx: a meme cue resolves in memeDir and skips the library', () => {
  const problems = [];
  const got = readSfx([{ at: 2, file: 'wow.mp3', meme: 'wow', gain: -9 }], { has: () => false, dir: '/lib', memeDir: '/out/memes', hasMeme: (f) => f === 'wow.mp3', totalSec: 10, problems });
  assert.deepEqual(problems, []);
  assert.deepEqual(got, [{ at: 2, file: 'wow.mp3', gain: -9, pitch: 0, meme: 'wow' }]);
  const miss = [];
  readSfx([{ at: 3, file: 'gone.mp3', meme: 'wow' }], { has: () => true, dir: '/lib', memeDir: '/out/memes', hasMeme: () => false, totalSec: 10, problems: miss });
  assert.match(miss[0], /sfx cue 1: meme file "gone.mp3" at 3 is not in the meme folder \(\/out\/memes\)/);
});

test('readSfx: a library cue is unchanged', () => {
  const problems = [];
  const got = readSfx([{ at: 1, file: 'tick.wav' }], { ...lib(), memeDir: '/out/memes', hasMeme: () => true, totalSec: 10, problems });
  assert.deepEqual(problems, []);
  assert.deepEqual(got, [{ at: 1, file: 'tick.wav', gain: -6, pitch: 0 }]);
  assert.ok(!('meme' in got[0]));
});

test('sfxFilter output unchanged after the cueChain split', () => {
  // recorded before cueChain existed: the preview mix must not change
  const placed = [{ file: 'tick.wav', gain: -9, pitch: 0, startSec: 1, durSec: 0.5 }, { file: 'pop.wav', gain: -12.345, pitch: 12, startSec: 2.25, durSec: 1 }, { file: 'z.wav', gain: -3, pitch: -5, startSec: 0.004, durSec: 0.1 }];
  assert.equal(
    sfxFilter(placed, 6, { tailMs: 150 }),
    '[0:a]atrim=duration=0.500,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=out:st=0.350:d=0.150,volume=-9dB,adelay=1000|1000[c0];[1:a]atrim=duration=1.000,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,asetrate=96000,aresample=48000,atempo=0.5,afade=t=out:st=0.850:d=0.150,volume=-12.35dB,adelay=2250|2250[c1];[2:a]atrim=duration=0.100,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,asetrate=35959,aresample=48000,atempo=1.3348,afade=t=out:st=0.000:d=0.100,volume=-3dB,adelay=4|4[c2];[c0][c1][c2]amix=inputs=3:normalize=0:dropout_transition=0,apad=whole_dur=6.000,atrim=duration=6.000[sfx]',
  );
  assert.equal(
    sfxFilter([placed[0]], 6, { tailMs: 0 }),
    '[0:a]atrim=duration=0.500,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,volume=-9dB,adelay=1000|1000[c0];[c0]anull,apad=whole_dur=6.000,atrim=duration=6.000[sfx]',
  );
  // one cue's chain: no delay and no output label
  assert.equal(cueChain(placed[0], 2, { tailMs: 150 }), '[2:a]atrim=duration=0.500,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,afade=t=out:st=0.350:d=0.150,volume=-9dB');
});

test('renderCueFiles: rendered cue peak equals the preview\'s limited level within 1 dB', () => {
  const dir = tmp();
  fixtureTone(dir, 'loud.wav', { vol: 0.9, sec: 0.5 });
  const voice = fixtureTone(dir, 'voice.wav', { vol: 0.5, hz: 200, sec: 2 });
  const cut = { sfx: [{ at: 1, file: 'loud.wav', gain: 0, pitch: 0 }] };
  const config = { audio: { sfx: { dir } } };
  const vp = peakDb(voice);
  const lim = limitedSfx(cut, { config, voicePeak: vp, timelineStarts: [0], previewStarts: [0], totalSec: 3 });
  assert.equal(lim.cues.length, 1);
  assert.ok(lim.cues[0].gain < 0, 'the cue was turned down');
  // the preview bed, from the same cut and voice
  const bedFile = path.join(dir, 'bed.wav');
  sfxBed(cut, { config, voicePeak: vp, timelineStarts: [0], previewStarts: [0], totalSec: 3, out: bedFile });
  const outDir = path.join(dir, 'cues');
  const [r] = renderCueFiles(lim.cues, lim.files, { tailMs: lim.tailMs, outDir });
  assert.equal(path.dirname(r.file), outDir);
  assert.match(path.basename(r.file), /^loud-[0-9a-f]{16}\.wav$/);
  assert.equal(r.at, 1);
  assert.ok(Math.abs(r.durSec - 0.5) < 0.01, `length ${r.durSec}`);
  const rp = peakDb(r.file);
  const bp = peakDb(bedFile);
  assert.ok(Math.abs(rp - bp) <= 1, `rendered cue ${rp} vs preview bed ${bp}`);
  assert.ok(rp <= cueCeilingDb(vp, 12) + 0.6, `rendered cue ${rp} over the ceiling`);
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=channels,sample_rate', '-of', 'csv=p=0', r.file], { encoding: 'utf8' }).stdout.trim();
  assert.equal(probe, '48000,2');
  // the same cue again reuses the file; another gain is another file
  const m1 = fs.statSync(r.file).mtimeMs;
  assert.equal(renderCueFiles(lim.cues, lim.files, { tailMs: lim.tailMs, outDir })[0].file, r.file);
  assert.equal(fs.statSync(r.file).mtimeMs, m1);
  const [q] = renderCueFiles([{ ...lim.cues[0], gain: lim.cues[0].gain - 3 }], lim.files, { tailMs: lim.tailMs, outDir });
  assert.notEqual(q.file, r.file);
  fs.rmSync(dir, { recursive: true });
});

test('limitedSfx: no cues is null; a meme cue keeps its 6 dB ceiling, a library cue its 12', () => {
  assert.equal(limitedSfx({ sfx: [] }, { config: {}, voicePeak: -3, timelineStarts: [0], previewStarts: [0], totalSec: 3 }), null);
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, 'memes'), { recursive: true });
  fixtureTone(path.join(out, 'memes'), 'wow.wav', { vol: 0.9 });
  fixtureTone(dir, 'wow.wav', { vol: 0.9 });
  const config = { paths: { output: out }, audio: { sfx: { dir } }, memes: { maxBelowVoiceDb: 6, vault: '~/MemeVault' } };
  const cut = { sfx: [{ at: 0, file: 'wow.wav', gain: 0, pitch: 0 }, { at: 1, file: 'wow.wav', gain: 0, pitch: 0, meme: 'wow' }] };
  const lim = limitedSfx(cut, { config, voicePeak: -6, timelineStarts: [0], previewStarts: [0], totalSec: 3 });
  const peak = peakDb(path.join(dir, 'wow.wav'));
  assert.ok(Math.abs(peak + lim.cues[0].gain - -18) < 0.01);
  assert.ok(Math.abs(peak + lim.cues[1].gain - -12) < 0.01);
  assert.equal(lim.files['wow.wav'], path.join(dir, 'wow.wav'));
  assert.equal(lim.files['meme:wow.wav'], path.join(out, 'memes', 'wow.wav'));
  fs.rmSync(dir, { recursive: true });
});

test('readSfx: a sonification cue resolves in the sonification folder; a file outside it fails', () => {
  const problems = [];
  const opts = { has: () => false, dir: '/lib', sonificationDir: '/out/audio/sonification', hasSonification: (f) => f === 'graph.wav', totalSec: 10 };
  const got = readSfx([{ at: 2, file: 'graph.wav', sonification: 'growth-graph', moment: 'the line climbs', gain: -9 }], { ...opts, problems });
  assert.deepEqual(problems, []);
  assert.deepEqual(got, [{ at: 2, file: 'graph.wav', gain: -9, pitch: 0, sonification: 'growth-graph' }]);
  const outside = [];
  readSfx([{ at: 3, file: 'elsewhere.wav', sonification: 'growth-graph' }, { at: 4, file: '../graph.wav', sonification: 'growth-graph' }], { ...opts, problems: outside });
  assert.match(outside[0], /sfx cue 1: sonification file "elsewhere.wav" at 3 is not in the sonification folder \(\/out\/audio\/sonification\)/);
  assert.match(outside[1], /sfx cue 2: file must be a name in the sonification folder, with no path/);
  const badId = [];
  readSfx([{ at: 1, file: 'graph.wav', sonification: 'Growth Graph' }], { ...opts, problems: badId });
  assert.match(badId[0], /sonification must be a shot id/);
});

test('readSfx: a library cue pointing at a generated file still fails, and a missing library file still fails', () => {
  const problems = [];
  readSfx([{ at: 1, file: 'graph.wav' }, { at: 2, file: 'gone.wav' }], { has: (f) => f === 'tick.wav', dir: '/lib', sonificationDir: '/out/audio/sonification', hasSonification: () => true, totalSec: 10, problems });
  assert.match(problems[0], /sfx cue 1: file "graph.wav" is not in the sound library/);
  assert.match(problems[1], /sfx cue 2: file "gone.wav" is not in the sound library/);
});

test('readSfx: a generated effect filed through the library (licence record, SOURCES line) passes', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'egg-cup-clink.mp3'), 'x');
  fs.writeFileSync(path.join(dir, 'SOURCES.md'), '# Sources\n\n## In the library\n\n- egg-cup-clink.mp3 | https://elevenlabs.io/terms-of-use | ElevenLabs paid plan (generated on 2026-12-05 with eleven_text_to_sound_v3 on the owner\'s paid ElevenLabs plan (Creator)) | 2026-12-05\n');
  const config = { audio: { sfx: { dir, sources: path.join(dir, 'SOURCES.md') } } };
  // the record yt audio sfx gen writes is complete, and its SOURCES line carries the date and the plan
  const e = { source: 'elevenlabs', licence: 'ElevenLabs paid plan', licenceUrl: 'https://elevenlabs.io/terms-of-use', pageUrl: null, proof: "generated on 2026-12-05 with eleven_text_to_sound_v3 on the owner's paid ElevenLabs plan (Creator)" };
  assert.equal(licenceProblem(e), null);
  assert.match(sourceFields(e).licence, /generated on 2026-12-05 .*\(Creator\)\)$/);
  const problems = [];
  const got = readSfx([{ at: 1, file: 'egg-cup-clink.mp3', moment: 'the cup lands' }], { config, sourced: sourcedNames(config), totalSec: 10, problems });
  assert.deepEqual(problems, []);
  assert.equal(got[0].file, 'egg-cup-clink.mp3');
  fs.rmSync(dir, { recursive: true });
});

test('readSfx: a loose generated file in the cue folder with no SOURCES line fails; one outside the library fails', () => {
  const dir = tmp();
  for (const f of ['egg-cup-clink.mp3', 'clink-gen.mp3']) fs.writeFileSync(path.join(dir, f), 'x');
  fs.writeFileSync(path.join(dir, 'SOURCES.md'), '# Sources\n\n## In the library\n\n- egg-cup-clink.mp3 | https://elevenlabs.io/terms-of-use | ElevenLabs paid plan | 2026-12-05\n');
  const config = { audio: { sfx: { dir, sources: path.join(dir, 'SOURCES.md') } } };
  const problems = [];
  readSfx([{ at: 1, file: 'clink-gen.mp3' }, { at: 2, file: 'in-downloads.mp3' }], { config, sourced: sourcedNames(config), totalSec: 10, problems });
  assert.match(problems[0], /sfx cue 1: file "clink-gen.mp3" has no line in .*SOURCES.md: a sound with no licence record/);
  assert.match(problems[1], /sfx cue 2: file "in-downloads.mp3" is not in the sound library/);
  // a SOURCES.md that lists none of the folder's files is not that folder's list: no check (test and scratch folders)
  fs.writeFileSync(path.join(dir, 'SOURCES.md'), '# Sources\n\n## In the library\n\n- other.mp3 | u | l | d\n');
  assert.equal(sourcedNames(config), null);
  fs.rmSync(dir, { recursive: true });
});

test('readSfx: a cue cannot be both a meme and a sonification', () => {
  const problems = [];
  readSfx([{ at: 1, file: 'a.wav', meme: 'wow', sonification: 'x' }], { has: () => true, dir: '/lib', memeDir: '/m', hasMeme: () => true, sonificationDir: '/s', hasSonification: () => true, totalSec: 10, problems });
  assert.match(problems[0], /cannot be both a meme and a sonification/);
});

test('limitedSfx: a sonification cue is held 12 dB under the voice and never above it', () => {
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, 'audio', 'sonification'), { recursive: true });
  fixtureTone(path.join(out, 'audio', 'sonification'), 'graph.wav', { vol: 0.9 });
  fixtureTone(dir, 'tick.wav', { vol: 0.9 });
  const config = { paths: { output: out }, audio: { sfx: { dir } } };
  const cut = { sfx: [{ at: 0, file: 'graph.wav', gain: 0, pitch: 0, sonification: 'growth' }, { at: 1, file: 'tick.wav', gain: 0, pitch: 0 }] };
  const lim = limitedSfx(cut, { config, voicePeak: -6, timelineStarts: [0], previewStarts: [0], totalSec: 3 });
  const peak = peakDb(path.join(out, 'audio', 'sonification', 'graph.wav'));
  assert.ok(Math.abs(peak + lim.cues[0].gain - -18) < 0.01);
  assert.ok(peak + lim.cues[0].gain <= -6);
  assert.equal(lim.files['sonification:graph.wav'], path.join(out, 'audio', 'sonification', 'graph.wav'));
  assert.equal(lim.files['tick.wav'], path.join(dir, 'tick.wav'));
  fs.rmSync(dir, { recursive: true });
});

test('sfxBed: moving one cue renders no piece again; changing one renders that cue only; --full renders all', () => {
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, 'memes'), { recursive: true });
  fixtureTone(path.join(out, 'memes'), 'wow.wav', { vol: 0.5, sec: 0.5 });
  fixtureTone(path.join(out, 'memes'), 'hey.wav', { vol: 0.5, sec: 0.5, hz: 600 });
  const voice = fixtureTone(dir, 'voice.wav', { vol: 0.9, hz: 200, sec: 2 });
  const config = { paths: { output: out }, audio: { sfx: { dir } }, memes: { maxBelowVoiceDb: 6, vault: '~/MemeVault' } };
  const mk = (a, b, extra = {}) => sfxBed({ sfx: [{ at: a, file: 'wow.wav', gain: 0, pitch: 0, meme: 'wow' }, { at: b, file: 'hey.wav', gain: 0, pitch: 0, meme: 'hey' }] }, { config, voiceFile: voice, timelineStarts: [0], previewStarts: [0], totalSec: 6, out: path.join(dir, 'bed.wav'), ...extra });
  const a = mk(1, 3);
  assert.deepEqual([a.pieces.rebuilt, a.pieces.reused], [2, 0]);
  assert.deepEqual([mk(1, 3).pieces.rebuilt, mk(1, 3).pieces.laid], [0, false]);
  const moved = mk(1, 4);
  assert.deepEqual([moved.pieces.rebuilt, moved.pieces.reused, moved.pieces.laid], [0, 2, true]);
  const full = mk(1, 4, { full: true });
  assert.deepEqual([full.pieces.rebuilt, full.pieces.reused], [2, 0]);
  fs.rmSync(dir, { recursive: true });
});
