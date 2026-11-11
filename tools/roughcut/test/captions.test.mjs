import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { buildFcpxml } from '../lib/fcpxml.mjs';
import { captionArgs as args3, captionKey as key2, captionOverlay as overlay2 } from '../lib/captions.mjs';
import { loadConfig } from '../../core/lib/project.mjs';

// The look lives in config now; these tests use the defaults.
const look = loadConfig(null).config.captions;
const captionArgs = (s, o, sec) => args3(s, o, sec, look);
const captionKey = (t, sec) => key2(t, sec, look);
const captionOverlay = (s, sec) => overlay2(s, sec, look);

test('fcpxml: the captions are a video connected over the first clip on lane 1, from its first frame', () => {
  const cut = { name: 'T', fps: 60, width: 3840, height: 2160, media: { A: '/x/a.mp4' }, beats: [{ scene: 'S', label: 'one', note: '', kind: 'clip', src: 'A', inSec: 2, durSec: 3 }] };
  const probes = { A: { width: 3840, height: 2160, fps: 60, durationSec: 10, audioChannels: 2, audioRate: 48000 } };
  const { xml } = buildFcpxml(cut, probes, null, { file: '/x/subs-overlay.mov', sec: 3, width: 1920, height: 1080, fps: 30 });
  assert.match(xml, /<format id="r4" frameDuration="1\/30s" width="1920" height="1080"\/>/);
  assert.match(xml, /<asset id="r5" name="subs-overlay.mov" start="0s" duration="180\/60s" hasVideo="1" format="r4">/);
  // a connected clip's offset is in its parent's time: the parent starts at source frame 120
  assert.match(xml, /<asset-clip ref="r5" lane="1" name="Captions \(temporary\)" offset="120\/60s" start="0s" duration="180\/60s"\/>/);
  assert.doesNotMatch(buildFcpxml(cut, probes).xml, /Captions/);
});

test('captions: args, key changes with the text, and a real render keeps the picture transparent', () => {
  const a = captionArgs('/x/a:b.srt', '/x/o.mov', 2);
  assert.ok(a.includes('prores_ks') && a.includes('yuva444p10le'));
  assert.match(a[a.indexOf('-vf') + 1], /subtitles='\/x\/a\\:b\.srt'/);
  assert.notEqual(captionKey('1\n00:00:00,000 --> 00:00:01,000\nhi\n', 2), captionKey('1\n00:00:00,000 --> 00:00:01,000\nho\n', 2));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'captions-'));
  const srt = path.join(dir, 't-subs.srt');
  fs.writeFileSync(srt, '1\n00:00:00,500 --> 00:00:01,500\nHello there\n');
  const o = captionOverlay(srt, 2);
  assert.equal(o.fresh, true);
  assert.equal(captionOverlay(srt, 2).fresh, false, 'reused when nothing changed');
  // mean alpha: empty before the caption, some coverage while it shows
  const alpha = (t) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', o.file, '-frames:v', '1', '-vf', 'alphaextract,format=gray,scale=64:36', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    return r.stdout.reduce((s, v) => s + v, 0) / r.stdout.length;
  };
  assert.equal(alpha(0.2), 0);
  assert.ok(alpha(1) > 1, 'the caption shows');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the caption overlay makes its folder on a video with no output yet', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-capdir-'));
  const srt = path.join(dir, 'captions.srt');
  fs.writeFileSync(srt, '1\n00:00:00,100 --> 00:00:00,900\nHello.\n');
  const { config } = loadConfig(null);
  const out = path.join(dir, 'out', 'preview', 'captions-overlay.mov');
  const r = overlay2(srt, 1, { ...config.captions, width: 320, height: 180, fps: 10 }, out);
  assert.ok(fs.existsSync(r.file));
});
