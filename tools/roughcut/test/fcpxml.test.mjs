import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { expandHome, loadConfig } from '../../core/lib/project.mjs';
import { parseTime, readCut, overruns } from '../lib/cut.mjs';
import { buildFcpxml, frames, rt, esc } from '../lib/fcpxml.mjs';
import { validateFcpxml } from '../lib/fcpxml-validate.mjs';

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
  return [c, snapProbes, { file: '/m/bed.wav', sec: 4, placed: [] }, { file: '/m/caps.mov', sec: 4, width: 1920, height: 1080, fps: 30 }, voice];
}
// recorded from buildFcpxml before cues and beat gains existed: a cut without them must import exactly as before
const SNAP_BEFORE_CUES = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE fcpxml>\n<fcpxml version=\"1.9\">\n  <resources>\n    <format id=\"r1\" name=\"Timeline 3840x2160 60p\" frameDuration=\"1/60s\" width=\"3840\" height=\"2160\"/>\n    <format id=\"r2\" frameDuration=\"1/60s\" width=\"3840\" height=\"2160\"/>\n    <asset id=\"r3\" name=\"a.mp4\" start=\"0s\" duration=\"600/60s\" hasVideo=\"1\" format=\"r2\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"2\" audioRate=\"48000\">\n      <media-rep kind=\"original-media\" src=\"file:///m/a.mp4\"/>\n    </asset>\n    <asset id=\"r4\" name=\"bed.wav\" start=\"0s\" duration=\"240/60s\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"2\" audioRate=\"48000\">\n      <media-rep kind=\"original-media\" src=\"file:///m/bed.wav\"/>\n    </asset>\n    <format id=\"r5\" frameDuration=\"1/30s\" width=\"1920\" height=\"1080\"/>\n    <asset id=\"r6\" name=\"caps.mov\" start=\"0s\" duration=\"240/60s\" hasVideo=\"1\" format=\"r5\">\n      <media-rep kind=\"original-media\" src=\"file:///m/caps.mov\"/>\n    </asset>\n    <asset id=\"r7\" name=\"voice.wav\" start=\"0s\" duration=\"300/60s\" hasAudio=\"1\" audioSources=\"1\" audioChannels=\"1\" audioRate=\"48000\">\n      <media-rep kind=\"original-media\" src=\"file:///m/voice.wav\"/>\n    </asset>\n  </resources>\n  <library>\n    <event name=\"Snap\">\n      <project name=\"Snap\">\n        <sequence format=\"r1\" duration=\"240/60s\" tcStart=\"0s\" tcFormat=\"NDF\">\n          <spine>\n            <gap name=\"PLACEHOLDER Gap\" offset=\"0s\" start=\"0s\" duration=\"60/60s\">\n              <asset-clip ref=\"r4\" lane=\"-1\" name=\"Music bed\" offset=\"0s\" start=\"0s\" duration=\"240/60s\" audioRole=\"music\"/>\n              <asset-clip ref=\"r6\" lane=\"1\" name=\"Captions (temporary)\" offset=\"0s\" start=\"0s\" duration=\"240/60s\"/>\n              <marker start=\"0s\" duration=\"1/60s\" value=\"PLACEHOLDER: Gap\"/>\n            </gap>\n            <asset-clip ref=\"r3\" name=\"Clip\" offset=\"60/60s\" start=\"60/60s\" duration=\"120/60s\" tcFormat=\"NDF\">\n              <adjust-volume amount=\"-96dB\"/>\n              <asset-clip ref=\"r7\" lane=\"-2\" name=\"Voice beat 2\" offset=\"70/60s\" start=\"30/60s\" duration=\"60/60s\" audioRole=\"dialogue\"/>\n              <marker start=\"60/60s\" duration=\"1/60s\" value=\"Clip\"/>\n            </asset-clip>\n            <asset-clip ref=\"r3\" name=\"Two\" offset=\"180/60s\" start=\"240/60s\" duration=\"60/60s\" tcFormat=\"NDF\">\n              <asset-clip ref=\"r7\" lane=\"-2\" name=\"Voice beat 3\" offset=\"245/60s\" start=\"100/60s\" duration=\"30/60s\" audioRole=\"dialogue\"/>\n              <marker start=\"240/60s\" duration=\"1/60s\" value=\"Two\"/>\n            </asset-clip>\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n";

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
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, null, { cues: twoCues, beatGains: {} });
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
  const { xml } = buildFcpxml(c, probes, null, null, null, { cues: [], beatGains: { 1: -7.456, 2: 0 } });
  assert.equal((xml.match(/<adjust-volume /g) || []).length, 1);
  // right after the clip opens: the DTD puts adjust-volume before connected clips and markers
  assert.match(xml, /name="meme" offset="60\/60s" start="60\/60s" duration="60\/60s" tcFormat="NDF">\n\s*<adjust-volume amount="-7.46dB"\/>\n\s*<marker /);
});

test('fcpxml: a cue past the end is named in problems, not dropped quietly', () => {
  const late = { file: '/o/build/cues/cue-ccc.wav', startFrame: 1020, durFrames: 10, name: 'Sound cue late.wav' };
  const { xml, problems } = buildFcpxml(readCut(base), baseProbes, null, null, null, { cues: [twoCues[0], late], beatGains: {} });
  assert.equal((xml.match(/lane="-3"/g) || []).length, 1);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Sound cue late\.wav.*0:17\.0.*after the timeline ends at 0:17\.0/);
});

test('fcpxml with cues passes the DTD check', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const [c, probes, bed, overlay, voice] = snapArgs();
  const cues = [{ file: '/o/cue-1.wav', startFrame: 10, durFrames: 20, name: 'Sound cue a.wav' }, { file: '/o/cue-2.wav', startFrame: 75, durFrames: 20, name: 'Meme sound b' }, { file: '/o/cue-3.wav', startFrame: 200, durFrames: 20, name: 'Sound cue c.wav' }];
  // beat 3 ("Two") has a gain; beat 2 is muted
  const { xml } = buildFcpxml(c, probes, bed, overlay, voice, { cues, beatGains: { 2: -4 } });
  assert.match(xml, /adjust-volume amount="-4dB"/);
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-fcpxml-')), 'cues.fcpxml');
  fs.writeFileSync(f, xml);
  assert.deepEqual(validateFcpxml(f, { dtd }).errors, []);
  fs.rmSync(path.dirname(f), { recursive: true });
});
