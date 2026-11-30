import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseTime, readCut, overruns } from '../lib/cut.mjs';

test('times: h:mm:ss, m:ss, seconds, decimals', () => {
  assert.equal(parseTime('1:27:51'), 5271);
  assert.equal(parseTime('27:51'), 1671);
  assert.equal(parseTime('51'), 51);
  assert.equal(parseTime('125'), 125);
  assert.equal(parseTime('0:00:23.5'), 23.5);
  assert.equal(parseTime(12), 12);
  for (const bad of ['', 'x', '1:61', '1:2:3:4', '-5', null]) assert.throws(() => parseTime(bad), /bad time/, String(bad));
});

const base = {
  name: 'Ep & test',
  media: { B: '/m/2026-11-02 13-54-38.mp4' },
  beats: [
    { scene: 'SC01', label: 'HOOK', placeholder: 2 },
    { scene: 'SC07', label: 'Publish 02', src: 'B', in: '1:27:51', dur: 3, note: 'chapter "published"' },
    { scene: 'SC08', label: 'Judge', src: 'B', in: '1:34:00', out: '1:34:10', pad: 2 },
  ],
};

test('cut list: defaults, pad moves the in-point earlier and keeps the out', () => {
  const c = readCut(base);
  assert.equal(c.fps, 60);
  assert.equal(c.width, 3840);
  assert.deepEqual(c.beats.map((b) => b.kind), ['placeholder', 'clip', 'clip']);
  assert.equal(c.beats[1].inSec, 5271);
  assert.equal(c.beats[1].durSec, 3);
  assert.equal(c.beats[2].inSec, 5638); // 1:34:00 minus 2 s
  assert.equal(c.beats[2].durSec, 12); // to 1:34:10
});

test('cut list: every problem reported at once', () => {
  const bad = {
    fps: 0,
    media: { A: '' },
    beats: [{ label: 'no src', in: 1, dur: 1 }, { src: 'A', in: '9', out: '5', label: 'backwards' }, { placeholder: 0, label: 'zero' }, {}],
  };
  const err = (() => { try { readCut(bad); } catch (e) { return e.message; } })();
  assert.match(err, /fps/);
  assert.match(err, /media "A"/);
  assert.match(err, /no src.*not in media/);
  assert.match(err, /backwards/);
  assert.match(err, /zero.*more than 0/);
  assert.match(err, /beat 4 at [\d:.]+: needs a label/);
  assert.throws(() => readCut({ media: {}, beats: [] }), /non-empty/);
});

test('overruns: a clip past the end of its file is caught', () => {
  const c = readCut(base);
  assert.deepEqual(overruns(c, { B: { durationSec: 9999 } }), []);
  const msgs = overruns(c, { B: { durationSec: 5273 } });
  assert.equal(msgs.length, 2);
  assert.match(msgs[0], /Publish 02.*5274\.0 s.*5273\.0 s/);
});

test('overruns: an end less than one source frame past the file is not an overrun', () => {
  const c = readCut({ media: { A: '/m/a.mp4' }, beats: [{ label: 'icons', src: 'A', in: 0, dur: 7.4834 }] });
  const len = 449 / 60;
  assert.deepEqual(overruns(c, { A: { durationSec: len, fps: 60 } }), []);
  assert.equal(overruns(c, { A: { durationSec: len - 1 / 60, fps: 60 } }).length, 1);
});

test('voiceAt is read as seconds from the beat start, and a bad one is placed on the timeline', () => {
  const c = readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'a', src: 'M', in: 0, dur: 2, voice: 'Hi.', voiceAt: 0.25 }] })
  assert.equal(c.beats[0].voiceAt, 0.25)
  assert.throws(() => readCut({ media: { M: '/m/x.mp4' }, beats: [{ label: 'a', src: 'M', in: 0, dur: 2, voiceAt: -1 }] }), /beat 1 "a" at 0:00\.0: voiceAt must be seconds from the beat start/)
})

test('a relative media path resolves against the video root when the config knows it', async () => {
  const { loadConfig } = await import('../../core/lib/project.mjs');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-relmedia-'));
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 's', title: 'S', pitch: { id: 'abc123def' } }));
  const { config } = loadConfig(dir);
  const raw = { media: { A: 'raw/clip.mp4', B: '/abs/b.mp4' }, beats: [{ label: 'One', src: 'A', in: 0, dur: 1 }] };
  assert.equal(readCut(raw, { config }).media.A, path.join(dir, 'raw', 'clip.mp4'));
  assert.equal(readCut(raw, { config }).media.B, '/abs/b.mp4');
  assert.equal(readCut(raw, { config, root: '/elsewhere' }).media.A, '/elsewhere/raw/clip.mp4');
  // no root known: the path stays as written, as before
  assert.equal(readCut(raw, {}).media.A, 'raw/clip.mp4');
});

test('gain, fadeIn and fadeOut set the level of a beat\'s own sound', () => {
  const list = (o) => ({ media: { A: '/m/a.mp4' }, beats: [{ label: 'One', src: 'A', in: 0, dur: 2, ...o }] });
  const b = readCut(list({ ownSound: true, gain: -18, fadeIn: 0.5, fadeOut: 1 })).beats[0];
  assert.deepEqual([b.gain, b.fadeIn, b.fadeOut], [-18, 0.5, 1]);
  assert.throws(() => readCut(list({ gain: 3 })), /gain must be dB from -60 to 0/);
  assert.throws(() => readCut(list({ fadeIn: '1' })), /fadeIn must be seconds from 0 to 30/);
  assert.throws(() => readCut(list({ gain: -6, mute: true })), /this beat is muted/);
  assert.throws(() => readCut({ media: {}, beats: [{ label: 'P', placeholder: 2, fadeOut: 1 }] }), /a placeholder has none/);
});
