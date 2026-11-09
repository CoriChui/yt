import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseTime, readCut, overruns } from '../lib/cut.mjs';
import { buildFcpxml, frames, rt, esc } from '../lib/fcpxml.mjs';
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
