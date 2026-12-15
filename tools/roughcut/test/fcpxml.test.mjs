import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { expandHome, loadConfig } from '../../core/lib/project.mjs';
import { parseTime, readCut, overruns } from '../lib/cut.mjs';
import { buildFcpxml, frames, rt, esc } from '../lib/fcpxml.mjs';
import { validateFcpxml, assetOverruns, overlayJoinGaps } from '../lib/fcpxml-validate.mjs';
import { fileSeconds, musicClips, placeMusic } from '../lib/music.mjs';
import { dbAt, musicEnvelope } from '../../audio/lib/music-duck.mjs';

const dtd = expandHome(loadConfig(null).config.fcpxml.dtd.file);
const canValidate = fs.existsSync(dtd) && spawnSync('xmllint', ['--version']).status === 0;
const base = {
  name: 'Ep & test',
  media: { B: '/m/2026-11-02 13-54-38.mp4' },
  beats: [
    { scene: 'SC01', label: 'HOOK', placeholder: 2 },
    { scene: 'SC07', label: 'Publish 02', src: 'B', in: '1:27:51', dur: 3, note: 'chapter "published"' },
    { scene: 'SC08', label: 'Judge', src: 'B', in: '1:34:00', out: '1:34:10', pad: 2 },
  ],
};
test('fcpxml: clips back to back, in-points in source frames, gaps for placeholders', () => {
  const c = readCut(base);
  const probes = { B: { width: 4112, height: 2308, fps: 60, durationSec: 7666.8, audioChannels: 2, audioRate: 48000 } };
  const { xml, totalSec } = buildFcpxml(c, probes);
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8"\?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">/);
  assert.match(xml, /<format id="r1" [^>]*frameDuration="1\/60s" width="3840" height="2160"\/>/);
  assert.match(xml, /<asset id="r3" name="2026-11-02 13-54-38.mp4" start="0s" duration="460008\/60s" hasVideo="1" format="r2" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">/);
  assert.match(xml, /<media-rep kind="original-media" src="file:\/\/\/m\/2026-11-02%2013-54-38.mp4"\/>/);
  // the placeholder, then the two clips, each starting where the last ended
  assert.match(xml, /<gap name="PLACEHOLDER HOOK" offset="0s" start="0s" duration="120\/60s">/);
  assert.match(xml, /<asset-clip ref="r3" name="SC07 Publish 02" offset="120\/60s" start="316260\/60s" duration="180\/60s"/);
  assert.match(xml, /<asset-clip ref="r3" name="SC08 Judge" offset="300\/60s" start="338280\/60s" duration="720\/60s"/);
  assert.match(xml, /<marker start="316260\/60s" duration="1\/60s" value="SC07 Publish 02: chapter &quot;published&quot;"\/>/);
  assert.match(xml, /<sequence format="r1" duration="1020\/60s"/);
  assert.equal(totalSec, 17);
  assert.match(xml, /<event name="Ep &amp; test">/);
  // one asset per file, even when used twice
  assert.equal((xml.match(/<asset /g) || []).length, 1);
});

test('fcpxml: no audio attributes for a silent file; helpers', () => {
  const c = readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'x', src: 'M', in: 0, dur: 1 }] });
  const { xml } = buildFcpxml(c, { M: { width: 1024, height: 1012, fps: 30, durationSec: 10, audioChannels: 0 } });
  assert.doesNotMatch(xml, /hasAudio/);
  assert.match(xml, /<format id="r2" frameDuration="1\/30s" width="1024" height="1012"\/>/);
  assert.equal(frames(1.999999, 60), 119);
  assert.equal(frames(2, 60), 120);
  assert.equal(rt(0, 60), '0s');
  assert.equal(esc(`<a & 'b'>`), '&lt;a &amp; &apos;b&apos;&gt;');
});

test('fcpxml: a half-size draft clip declares its own format inside the full-size timeline', () => {
  const c = readCut(base);
  const probes = { B: { width: 1920, height: 1080, fps: 60, durationSec: 7666.8, audioChannels: 2, audioRate: 48000 } };
  const { xml } = buildFcpxml(c, probes);
  assert.match(xml, /<format id="r1" [^>]*width="3840" height="2160"\/>/);
  assert.match(xml, /<format id="r2" frameDuration="1\/60s" width="1920" height="1080"\/>/);
});

test('mute: the timeline clip carries a volume of nothing, and only a muted beat does', () => {
  const c = readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'a', src: 'M', in: 0, dur: 1, mute: true }, { label: 'b', src: 'M', in: 1, dur: 1 }] });
  assert.equal(c.beats[0].mute, true);
  assert.equal(c.beats[1].mute, undefined);
  const { xml } = buildFcpxml(c, { M: { width: 1024, height: 1012, fps: 30, durationSec: 10, audioChannels: 2, audioRate: 48000 } });
  assert.equal((xml.match(/<adjust-volume amount="-96dB"\/>/g) || []).length, 1);
  assert.throws(() => readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'a', src: 'M', in: 0, dur: 1, mute: 'yes' }] }), /mute/);
});

// Sound cues and the meme clip gain (tools/audio/lib/sfx.mjs renderCueFiles makes the cue files).
const snapProbes = { A: { width: 3840, height: 2160, fps: 60, durationSec: 10, audioChannels: 2, audioRate: 48000 } };
function snapArgs() {
  const c = readCut({ name: 'Snap', media: { A: '/m/a.mp4' }, beats: [{ label: 'Gap', placeholder: 1 }, { label: 'Clip', src: 'A', in: 1, dur: 2, mute: true }, { label: 'Two', src: 'A', in: 4, dur: 1 }] });
  const voice = { file: '/m/voice.wav', sec: 5, channels: 1, rate: 48000, pieces: [{ beat: 2, srcFrame: 30, durFrames: 60, startFrame: 70 }, { beat: 3, srcFrame: 100, durFrames: 30, startFrame: 185 }] };
  return [c, snapProbes, { file: '/m/caps.mov', sec: 4, width: 1920, height: 1080, fps: 30 }, voice];
}
// recorded from buildFcpxml before cues and beat gains existed (the one-file music bed taken out since): a cut without them
// must import exactly as before
const SNAP_BEFORE_CUES = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE fcpxml>\n<fcpxml version=\"1.9\">\n  <resources>\n    <format id=\"r1\" name=\"Timeline 3840x2160 60p\" frameDuration=\"1/60s\" width=\"3840\" height=\"2160\"/>\n    <format id=\"r2\" frameDuration=\"1/60s\" width=\"3840\" height=\"2160\"/>\n    <asset id=\"r3\" name=\"a.mp4\" start=\"0s\" duration=\"600/60s\" hasVideo=\"1\" format=\"r2\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"2\" audioRate=\"48000\">\n      <media-rep kind=\"original-media\" src=\"file:///m/a.mp4\"/>\n    </asset>\n    <format id=\"r4\" frameDuration=\"1/30s\" width=\"1920\" height=\"1080\"/>\n    <asset id=\"r5\" name=\"caps.mov\" start=\"0s\" duration=\"240/60s\" hasVideo=\"1\" format=\"r4\">\n      <media-rep kind=\"original-media\" src=\"file:///m/caps.mov\"/>\n    </asset>\n    <asset id=\"r6\" name=\"voice.wav\" start=\"0s\" duration=\"300/60s\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"1\" audioRate=\"48000\">\n      <media-rep kind=\"original-media\" src=\"file:///m/voice.wav\"/>\n    </asset>\n  </resources>\n  <library>\n    <event name=\"Snap\">\n      <project name=\"Snap\">\n        <sequence format=\"r1\" duration=\"240/60s\" tcStart=\"0s\" tcFormat=\"NDF\">\n          <spine>\n            <gap name=\"PLACEHOLDER Gap\" offset=\"0s\" start=\"0s\" duration=\"60/60s\">\n              <asset-clip ref=\"r5\" lane=\"1\" name=\"Captions (temporary)\" offset=\"0s\" start=\"0s\" duration=\"240/60s\"/>\n              <marker start=\"0s\" duration=\"1/60s\" value=\"PLACEHOLDER: Gap\"/>\n            </gap>\n            <asset-clip ref=\"r3\" name=\"Clip\" offset=\"60/60s\" start=\"60/60s\" duration=\"120/60s\" tcFormat=\"NDF\">\n              <adjust-volume amount=\"-96dB\"/>\n              <asset-clip ref=\"r6\" lane=\"-2\" name=\"Voice beat 2\" offset=\"70/60s\" start=\"30/60s\" duration=\"60/60s\" audioRole=\"dialogue\"/>\n              <marker start=\"60/60s\" duration=\"1/60s\" value=\"Clip\"/>\n            </asset-clip>\n            <asset-clip ref=\"r3\" name=\"Two\" offset=\"180/60s\" start=\"240/60s\" duration=\"60/60s\" tcFormat=\"NDF\">\n              <asset-clip ref=\"r6\" lane=\"-2\" name=\"Voice beat 3\" offset=\"245/60s\" start=\"100/60s\" duration=\"30/60s\" audioRole=\"dialogue\"/>\n              <marker start=\"240/60s\" duration=\"1/60s\" value=\"Two\"/>\n            </asset-clip>\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n";

test('fcpxml: a cut with no cues and no meme gains is byte for byte what it was before', () => {
  const r = buildFcpxml(...snapArgs());
  assert.equal(r.xml, SNAP_BEFORE_CUES);
  assert.deepEqual(r.problems, []);
  assert.equal(buildFcpxml(...snapArgs(), { cues: [], beatGains: {} }).xml, SNAP_BEFORE_CUES);
});

const twoCues = [
  { file: '/o/build/cues/cue-aaa.wav', startFrame: 150, durFrames: 30, name: 'Sound cue tick.wav' },
  { file: '/o/build/cues/cue-bbb.wav', startFrame: 30, durFrames: 45, name: 'Meme sound wow' },
];
const baseProbes = { B: { width: 4112, height: 2308, fps: 60, durationSec: 7666.8, audioChannels: 2, audioRate: 48000 } };

test('fcpxml: two cues become lane -3 connected clips at their frames, inside the right spine element, before the marker', () => {
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, { cues: twoCues, beatGains: {} });
  assert.deepEqual(problems, []);
  // their own assets, after the existing ids (r1 timeline format, r2 and r3 the recording)
  assert.match(xml, /<asset id="r4" name="cue-aaa.wav" start="0s" duration="30\/60s" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">\n {6}<media-rep kind="original-media" src="file:\/\/\/o\/build\/cues\/cue-aaa.wav"\/>/);
  assert.match(xml, /<asset id="r5" name="cue-bbb.wav" start="0s" duration="45\/60s"/);
  // frame 30 is inside the 2 s placeholder (a gap's own time starts at 0)
  const gap = xml.slice(xml.indexOf('<gap '), xml.indexOf('</gap>'));
  assert.match(gap, /<asset-clip ref="r5" lane="-3" name="Meme sound wow" offset="30\/60s" start="0s" duration="45\/60s" audioRole="effects"\/>\n\s*<marker /);
  // frame 150 is 30 frames into "Publish 02" (timeline 120..300), whose own time starts at its in-point 316260
  const clip = xml.slice(xml.indexOf('name="SC07 Publish 02"'), xml.indexOf('</asset-clip>', xml.indexOf('name="SC07 Publish 02"')));
  assert.match(clip, /<asset-clip ref="r4" lane="-3" name="Sound cue tick.wav" offset="316290\/60s" start="0s" duration="30\/60s" audioRole="effects"\/>\n\s*<marker /);
  assert.equal((xml.match(/lane="-3"/g) || []).length, 2);
});

test('fcpxml: a meme beat gets adjust-volume', () => {
  const c = readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'a', src: 'M', in: 0, dur: 1 }, { label: 'meme', src: 'M', in: 1, dur: 1 }, { label: 'c', src: 'M', in: 2, dur: 1 }] });
  const probes = { M: { width: 1024, height: 1012, fps: 30, durationSec: 10, audioChannels: 2, audioRate: 48000 } };
  const { xml } = buildFcpxml(c, probes, null, null, { cues: [], beatGains: { 1: -7.456, 2: 0 } });
  assert.equal((xml.match(/<adjust-volume /g) || []).length, 1);
  // right after the clip opens: the DTD puts adjust-volume before connected clips and markers
  assert.match(xml, /name="meme" offset="60\/60s" start="60\/60s" duration="60\/60s" tcFormat="NDF">\n\s*<adjust-volume amount="-7.46dB"\/>\n\s*<marker /);
});

test('fcpxml: a cue past the end is named in problems, not dropped quietly', () => {
  const late = { file: '/o/build/cues/cue-ccc.wav', startFrame: 1020, durFrames: 10, name: 'Sound cue late.wav' };
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, { cues: [twoCues[0], late], beatGains: {} });
  assert.equal((xml.match(/lane="-3"/g) || []).length, 1);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Sound cue late\.wav.*0:17\.0.*after the timeline ends at 0:17\.0/);
});

test('fcpxml with cues passes the DTD check', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const [c, probes, overlay, voice] = snapArgs();
  const cues = [{ file: '/o/cue-1.wav', startFrame: 10, durFrames: 20, name: 'Sound cue a.wav' }, { file: '/o/cue-2.wav', startFrame: 75, durFrames: 20, name: 'Meme sound b' }, { file: '/o/cue-3.wav', startFrame: 200, durFrames: 20, name: 'Sound cue c.wav' }];
  // beat 3 ("Two") has a gain; beat 2 is muted
  const { xml } = buildFcpxml(c, probes, overlay, voice, { cues, beatGains: { 2: -4 } });
  assert.match(xml, /adjust-volume amount="-4dB"/);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fcpxml-')), 'cues.fcpxml');
  fs.writeFileSync(f, xml);
  assert.deepEqual(validateFcpxml(f, { dtd }).errors, []);
  fs.rmSync(path.dirname(f), { recursive: true });
});

// Music cues: one clip each (tools/roughcut/lib/music.mjs musicClips), lane -1, or -4 under an overlap.
const musicTwo = [
  { file: '/lib/ready/quiet-hours-aaaa1111.wav', startFrame: 0, durFrames: 180, inFrame: 600, fileFrames: 7200, name: 'Music 1-2 Quiet Hours', lane: -1, points: [{ frame: 600, value: '-60dB' }, { frame: 630, value: '-12dB' }, { frame: 720, value: '-12dB' }, { frame: 780, value: '-60dB' }] },
  { file: '/o/build/music/paper-lanterns-bbbb2222-0123456789abcdef.wav', startFrame: 150, durFrames: 60, inFrame: 0, name: 'Music 2-2 Paper Lanterns & co', lane: -4 },
];

test('fcpxml: two music cues are two clips, lane -1 and -4, audioRole music, start at the in-point, in the element they start in', () => {
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, { cues: [], beatGains: {}, music: musicTwo });
  assert.deepEqual(problems, []);
  // their own assets after every other resource: a keyframed track is the whole ready file, a baked file its own length
  assert.match(xml, /<asset id="r4" name="quiet-hours-aaaa1111.wav" start="0s" duration="7200\/60s" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">\n {6}<media-rep kind="original-media" src="file:\/\/\/lib\/ready\/quiet-hours-aaaa1111.wav"\/>/);
  assert.match(xml, /<asset id="r5" name="paper-lanterns-bbbb2222-0123456789abcdef.wav" start="0s" duration="60\/60s"/);
  const gap = xml.slice(xml.indexOf('<gap '), xml.indexOf('</gap>'));
  assert.match(gap, /<asset-clip ref="r4" lane="-1" name="Music 1-2 Quiet Hours" offset="0s" start="600\/60s" duration="180\/60s" audioRole="music">\n\s*<adjust-volume>\n\s*<param name="amount">\n\s*<keyframeAnimation>\n/);
  // one keyframe per point, in the clip's own time (which starts at its in-point), linear
  const keys = [...gap.matchAll(/<keyframe time="([^"]+)" value="([^"]+)" curve="linear"\/>/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(keys, [['600/60s', '-60dB'], ['630/60s', '-12dB'], ['720/60s', '-12dB'], ['780/60s', '-60dB']]);
  assert.match(gap, /<\/keyframeAnimation>\n\s*<\/param>\n\s*<\/adjust-volume>\n\s*<\/asset-clip>\n\s*<marker /);
  // frame 150 is 30 frames into "Publish 02", whose own time starts at 316260
  const clip = xml.slice(xml.indexOf('name="SC07 Publish 02"'), xml.indexOf('<marker', xml.indexOf('name="SC07 Publish 02"')));
  assert.match(clip, /<asset-clip ref="r5" lane="-4" name="Music 2-2 Paper Lanterns &amp; co" offset="316290\/60s" start="0s" duration="60\/60s" audioRole="music"\/>/);
  // a baked clip has its level in the file: no volume on it
  assert.equal((xml.match(/<adjust-volume>/g) || []).length, 1);
  assert.equal((xml.match(/audioRole="music"/g) || []).length, 2);
});

test('fcpxml: one asset per ready track, music after the voice and before the sound cues, ids of a cut without music unchanged', () => {
  const [c, probes, , voice] = snapArgs();
  const same = { file: '/lib/ready/t-1.wav', inFrame: 0, fileFrames: 900, lane: -1 };
  const music = [
    { ...same, startFrame: 70, durFrames: 20, name: 'Music 2-2 T' },
    { ...same, startFrame: 100, durFrames: 20, inFrame: 300, name: 'Music 2-2 T again', lane: -4 },
  ];
  const cues = [{ file: '/o/cue-1.wav', startFrame: 75, durFrames: 20, name: 'Sound cue a.wav' }];
  const without = buildFcpxml(c, probes, null, voice, { cues });
  const { xml } = buildFcpxml(c, probes, null, voice, { cues, music });
  // the cue asset keeps its id; the music asset comes after it, once
  assert.equal(without.xml.match(/<asset id="(r\d+)" name="cue-1.wav"/)[1], xml.match(/<asset id="(r\d+)" name="cue-1.wav"/)[1]);
  assert.equal((xml.match(/name="t-1.wav"/g) || []).length, 1);
  const el = xml.slice(xml.indexOf('name="Clip"'), xml.indexOf('<marker', xml.indexOf('name="Clip"')));
  const iv = el.indexOf('Voice beat 2');
  const im = el.indexOf('Music 2-2 T"');
  const ic = el.indexOf('Sound cue a.wav');
  assert.ok(iv >= 0 && im > iv && ic > im, 'voice, then music, then sound cues');
});

test('fcpxml: a music cue past the end is named in problems', () => {
  const late = { file: '/o/m.wav', startFrame: 1020, durFrames: 10, inFrame: 0, name: 'Music 3-3 Late', lane: -1 };
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, { music: [late] });
  assert.doesNotMatch(xml, /lane="-1"/);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Music 3-3 Late.*0:17\.0.*after the timeline ends/);
});

test('fcpxml with keyframed and baked music passes the DTD check', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const [c, probes, , overlay, voice] = snapArgs();
  const music = [
    { file: '/lib/ready/q.wav', startFrame: 0, durFrames: 120, inFrame: 60, fileFrames: 3000, name: 'Music 1-2 Q', lane: -1, points: [{ frame: 60, value: '-60dB' }, { frame: 90, value: '0dB' }, { frame: 180, value: '-60dB' }] },
    { file: '/o/b.wav', startFrame: 100, durFrames: 100, inFrame: 0, name: 'Music 2-3 B', lane: -4 },
    { file: '/lib/ready/l.wav', startFrame: 190, durFrames: 40, inFrame: 0, fileFrames: 600, name: 'Music 3-3 L', lane: -1, points: [{ frame: 0, value: '0.001' }, { frame: 40, value: '1' }] },
  ];
  const cues = [{ file: '/o/cue-1.wav', startFrame: 10, durFrames: 20, name: 'Sound cue a.wav' }];
  const { xml } = buildFcpxml(c, probes, overlay, voice, { cues, beatGains: { 2: -4 }, music });
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fcpxml-')), 'music.fcpxml');
  fs.writeFileSync(f, xml);
  assert.deepEqual(validateFcpxml(f, { dtd }).errors, []);
  fs.rmSync(path.dirname(f), { recursive: true });
});

// musicClips: the per-cue list the FCPXML gets, keyframed (the ready file plus the envelope) or baked (a file per cue)
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const DUCK = { depthDb: -10, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 };
function stereoTone(dir, sec) {
  const f = path.join(dir, `tone-${sec}.wav`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}:sample_rate=48000`, '-ac', '2', '-y', f]);
  assert.equal(r.status, 0);
  return f;
}
function rmsBetween(file, from, to) {
  const o = spawnSync('ffmpeg', ['-v', 'info', '-nostats', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const m = /mean_volume: (-?[\d.]+|-inf) dB/.exec(o);
  return m && m[1] !== '-inf' ? Number(m[1]) : -999;
}
const musicCues = [
  { src: 'T', from: 1, to: 1, gain: -6, fadeIn: 0.5, fadeOut: 1, inSec: 2, underVoice: true },
  { src: 'T', from: 2, to: 2, gain: -3, fadeIn: 0.5, fadeOut: 0.5, inSec: 0, underVoice: false },
];
const musicSpeech = [{ start: 3, end: 5 }, { start: 9, end: 10.5 }];

test('musicClips keyframes: the ready file from the in-point, one keyframe per envelope point in the clip\'s own time', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-clips-'));
  const t = stereoTone(dir, 20);
  const placed = placeMusic(musicCues, [8, 4], () => 20);
  const clips = musicClips({ media: { T: t } }, placed, { mode: 'keyframes', form: 'db', speech: musicSpeech, duck: DUCK, fps: 60, outDir: path.join(dir, 'music'), titleOf: () => 'Quiet Hours' });
  assert.equal(clips.length, 2);
  assert.equal(clips[0].file, t);
  assert.deepEqual([clips[0].startFrame, clips[0].durFrames, clips[0].inFrame, clips[0].fileFrames, clips[0].lane], [0, 480, 120, 1200, -1]);
  assert.deepEqual([clips[1].startFrame, clips[1].durFrames, clips[1].inFrame, clips[1].lane], [480, 240, 0, -1]);
  assert.equal(clips[0].name, 'Music 1-1 Quiet Hours');
  const env = musicEnvelope(placed[0], musicSpeech, DUCK);
  assert.deepEqual(clips[0].points, env.map((p) => ({ frame: 120 + Math.round(p.t * 60), value: `${Number(p.db.toFixed(2))}dB` })));
  // the linear form writes the gain factor
  const lin = musicClips({ media: { T: t } }, placed, { mode: 'keyframes', form: 'linear', speech: musicSpeech, duck: DUCK, fps: 60, outDir: path.join(dir, 'music') });
  assert.equal(lin[0].points[0].value, '0.001');
  assert.equal(lin[0].points[1].value, String(Number((10 ** (-6 / 20)).toFixed(6))));
  // without a title the file's name stands in; nothing is rendered in this mode
  assert.equal(lin[0].name, 'Music 1-1 tone-20');
  assert.equal(fs.existsSync(path.join(dir, 'music')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicClips: a cue that starts before the one on lane -1 ends goes on lane -4; the next free cue goes back to -1', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-lanes-'));
  const t = stereoTone(dir, 20);
  const cues = [
    { src: 'T', from: 1, to: 2, gain: 0, fadeIn: 0, fadeOut: 0, inSec: 0, underVoice: false },
    { src: 'T', from: 2, to: 2, gain: 0, fadeIn: 0, fadeOut: 0, inSec: 0, underVoice: false },
    { src: 'T', from: 3, to: 3, gain: 0, fadeIn: 0, fadeOut: 0, inSec: 0, underVoice: false },
  ];
  const placed = placeMusic(cues, [4, 4, 4], () => 20);
  const clips = musicClips({ media: { T: t } }, placed, { mode: 'keyframes', speech: [], duck: DUCK, fps: 60, outDir: dir });
  assert.deepEqual(clips.map((c) => c.lane), [-1, -4, -1]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicClips keyframes: two points in one frame keep the later level, so a fade shorter than a frame starts at the gain, as the preview plays it', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-frame-'));
  const t = stereoTone(dir, 20);
  const placed = placeMusic([{ src: 'T', from: 1, to: 1, gain: -6, fadeIn: 0.005, fadeOut: 1, inSec: 0, underVoice: false }], [8], () => 20);
  const [clip] = musicClips({ media: { T: t } }, placed, { mode: 'keyframes', speech: [], duck: DUCK, fps: 60, outDir: dir });
  assert.deepEqual(clip.points[0], { frame: 0, value: '-6dB' });
  assert.equal(new Set(clip.points.map((p) => p.frame)).size, clip.points.length, 'one keyframe per frame');
  // the preview's level 1/60 s in is the gain already
  assert.equal(dbAt(musicEnvelope(placed[0], [], DUCK), 1 / 60), -6);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('musicClips baked: one file per cue, its length within a frame, its level at a speech time is the envelope within 0.5 dB', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-baked-'));
  const t = stereoTone(dir, 20);
  const ref = rmsBetween(t, 1, 2);
  const placed = placeMusic(musicCues, [8, 4], () => 20);
  const outDir = path.join(dir, 'music');
  const clips = musicClips({ media: { T: t } }, placed, { mode: 'baked', speech: musicSpeech, duck: DUCK, fps: 60, outDir, titleOf: () => 'Quiet Hours' });
  assert.equal(clips.length, 2);
  for (const [i, c] of clips.entries()) {
    assert.equal(path.dirname(c.file), outDir);
    assert.match(path.basename(c.file), /^tone-20-[0-9a-f]{16}\.wav$/);
    assert.equal(c.inFrame, 0);
    assert.equal(c.points, undefined);
    assert.ok(Math.abs(fileSeconds(c.file) - placed[i].durSec) <= 1 / 60, `cue ${i + 1} is ${fileSeconds(c.file)} s`);
    assert.ok(c.durFrames / 60 <= fileSeconds(c.file) + 1e-6, 'the clip never asks for more than the file holds');
  }
  const env = musicEnvelope(placed[0], musicSpeech, DUCK);
  // under speech (timeline 3.6 to 4.4) and in the clear (6.0 to 6.8); the cue starts at 0, so file time is timeline time
  for (const [a, b] of [[3.6, 4.4], [6.0, 6.8]]) {
    const got = rmsBetween(clips[0].file, a, b) - ref;
    const want = dbAt(env, (a + b) / 2);
    assert.ok(Math.abs(got - want) <= 0.5, `at ${a} to ${b}: got ${got.toFixed(2)} dB, envelope ${want} dB`);
  }
  // the cue without underVoice is held silent under speech (timeline 9.5 to 10.2 is 1.5 to 2.2 in its file)
  assert.ok(rmsBetween(clips[1].file, 1.5, 2.2) - ref < -50);
  // the same cue again reuses its file
  const m = fs.statSync(clips[0].file).mtimeMs;
  const again = musicClips({ media: { T: t } }, placed, { mode: 'baked', speech: musicSpeech, duck: DUCK, fps: 60, outDir });
  assert.equal(again[0].file, clips[0].file);
  assert.equal(fs.statSync(again[0].file).mtimeMs, m);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('fcpxml: the master gain goes on every sound, a muted beat stays muted, and 0 changes nothing', () => {
  const c = readCut({ media: { B: '/m/b.mp4', S: '/m/s.mp4' }, beats: [
    { label: 'a', src: 'B', in: 0, dur: 4 },
    { label: 'b', src: 'B', in: 10, dur: 4, mute: true },
    { label: 'c', src: 'S', in: 0, dur: 4 },
    { label: 'd', src: 'B', in: 20, dur: 4 },
    { label: 'e', placeholder: 4 },
  ] });
  const probes = {
    B: { width: 1920, height: 1080, fps: 60, durationSec: 100, audioChannels: 2, audioRate: 48000 },
    S: { width: 1920, height: 1080, fps: 60, durationSec: 100, audioChannels: 0 },
  };
  const voice = { file: '/m/v.wav', sec: 20, channels: 1, rate: 48000, pieces: [{ beat: 1, srcFrame: 0, durFrames: 60, startFrame: 10 }] };
  const f = c.fps;
  const extras = {
    cues: [{ file: '/m/q.wav', startFrame: 5, durFrames: 10, name: 'cue' }],
    beatGains: { 3: -6 },
    clipSound: [{ file: '/m/cs.wav', startFrame: 0, durFrames: 60, name: 'clip sound' }],
    music: [
      { file: '/m/m.wav', startFrame: 0, durFrames: 4 * f, inFrame: 0, name: 'm1', lane: -1 },
      { file: '/m/m.wav', startFrame: 4 * f, durFrames: 4 * f, inFrame: 0, name: 'm2', lane: -1, points: [{ frame: 0, value: '-12dB' }, { frame: 30, value: '0.5' }] },
    ],
  };
  const { xml } = buildFcpxml(c, probes, null, voice, { ...extras, masterGainDb: 2 });
  const amounts = [...xml.matchAll(/adjust-volume amount="([^"]+)"/g)].map((m) => m[1]);
  // beat a, its voice, music, cue and clip sound; the muted beat; beat c has no sound; beat d with its own gain
  assert.deepEqual(amounts, ['2dB', '2dB', '2dB', '2dB', '2dB', '-96dB', '-4dB']);
  assert.match(xml, /value="-10dB"/);
  assert.match(xml, /value="0.629463"/);
  if (canValidate) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-gain-')), 'x.fcpxml');
    fs.writeFileSync(file, xml);
    assert.deepEqual(validateFcpxml(file, { dtd }).errors ?? [], []);
  }
  assert.equal(buildFcpxml(c, probes, null, voice, { ...extras, masterGainDb: 0 }).xml, buildFcpxml(c, probes, null, voice, extras).xml);
});

test('fcpxml: an asset is as long as the real frame count, not a frame short (5.133008 s = 308 frames at 60 fps)', () => {
  const c = readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'x', src: 'M', in: 0, dur: 308 / 60 }] });
  const { xml } = buildFcpxml(c, { M: { width: 3840, height: 2160, fps: 60, durationSec: 5.133008, audioChannels: 0 } });
  assert.match(xml, /<asset id="r3"[^>]* duration="308\/60s"/);
  assert.deepEqual(assetOverruns(xml), []);
});

test('assetOverruns: a clip asking past its asset is reported, one inside is not', () => {
  const xml = [
    '<asset id="r3" name="a.mp4" start="0s" duration="307/60s" hasVideo="1"/>',
    '<asset-clip ref="r3" name="long" offset="5310/60s" start="0s" duration="308/60s"/>',
    '<asset-clip ref="r3" name="ok" offset="0s" start="1/60s" duration="306/60s"/>',
  ].join('\n');
  const r = assetOverruns(xml);
  assert.equal(r.length, 1);
  assert.match(r[0], /"long".*1\.0 frames/);
});

test('overlay-join-gap: an overlay one frame short of its beat, before a beat whose overlay starts at once, is the flicker the owner saw (C456, 2:45.55)', () => {
  const pr = { M: { width: 3840, height: 2160, fps: 60, durationSec: 100, audioChannels: 0 }, K: { width: 1280, height: 720, fps: 30, durationSec: 110 / 60 }, L: { width: 1280, height: 720, fps: 30, durationSec: 130 / 60 } };
  const beats = [
    { label: 'a', src: 'M', in: 0, dur: 111 / 60, overlay: { src: 'K', at: 0 } },
    { label: 'b', src: 'M', in: 5, dur: 130 / 60, overlay: { src: 'L', at: 0 } },
  ];
  const c = readCut({ media: { M: '/m/x.mp4', K: '/m/k.mov', L: '/m/l.mov' }, beats });
  // the old export: the overlay file is 110 frames, the beat 111, and the clip was even floored to 109 (rebuilt here by hand)
  const old = buildFcpxml(c, pr).xml.replace(/(name="Kinetic type" offset="0s" start="0s" duration=")[^"]*"[^>]*>[\s\S]*?<\/asset-clip>/, '$1109/60s"/>');
  const gaps = overlayJoinGaps(old);
  assert.equal(gaps.length, 1);
  assert.match(gaps[0], /at 1\.850 s.*end 2 frame/);
  // the fix: the overlay covers the whole beat (the file stretched over its one missing frame by a time map)
  const { xml } = buildFcpxml(c, pr);
  assert.match(xml, /name="Kinetic type" offset="0s" start="0s" duration="111\/60s">\s*<timeMap>/);
  assert.deepEqual(overlayJoinGaps(xml), []);
  assert.deepEqual(assetOverruns(xml), []);
  if (canValidate) {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-ovgap-')), 'x.fcpxml');
    fs.writeFileSync(file, xml);
    assert.deepEqual(validateFcpxml(file, { dtd }).errors ?? [], []);
  }
  // a long early end is a choice, not this rule's
  const longGap = old.replace('duration="109/60s"/>', 'duration="40/60s"/>');
  assert.deepEqual(overlayJoinGaps(longGap), []);
  // the next beat without an overlay is not a join between two overlaid beats
  const bare = buildFcpxml(readCut({ media: c.media ?? { M: '/m/x.mp4', K: '/m/k.mov' }, beats: [beats[0], { label: 'b', src: 'M', in: 5, dur: 2 }] }), pr).xml.replace(/(name="Kinetic type" offset="0s" start="0s" duration=")[^"]*"[^>]*>[\s\S]*?<\/asset-clip>/, '$1109/60s"/>');
  assert.deepEqual(overlayJoinGaps(bare), []);
});
