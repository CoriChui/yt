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
  const { xml } = buildFcpxml(cut, probes, { file: '/x/subs-overlay.mov', sec: 3, width: 1920, height: 1080, fps: 30 });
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

// ---- the final's overlay in chunks: only a chunk whose cues changed re-renders ----
import { chunkPlan, parseSrt } from '../lib/captions.mjs';

const SRT = (cues) => cues.map(([a, b, t], i) => {
  const f = (s) => { const ms = Math.round(s * 1000); const p = (n, w = 2) => String(n).padStart(w, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  return `${i + 1}\n${f(a)} --> ${f(b)}\n${t}\n`;
}).join('\n');

test('captions chunks: a cue is cut at the chunk edges, times relative to its chunk', () => {
  const cues = parseSrt(SRT([[1, 2, 'a'], [9, 12, 'b'], [25, 26, 'c']]));
  assert.equal(cues.length, 3);
  const plan = chunkPlan(cues, 28, look, 10);
  assert.deepEqual(plan.map(c => [c.start, c.sec]), [[0, 10], [10, 10], [20, 8]]);
  assert.equal(plan[0].cues.length, 2);
  assert.deepEqual(plan[0].cues[1], { start: 9, end: 10, text: 'b' });
  assert.deepEqual(plan[1].cues, [{ start: 0, end: 2, text: 'b' }]);
  assert.equal(plan[2].cues[0].start, 5);
});

test('captions chunks: a change in one cue moves only its chunk key; a shorter timeline keeps the early ones', () => {
  const k = (cues, sec) => chunkPlan(parseSrt(SRT(cues)), sec, look, 10).map(c => c.key);
  const a = k([[1, 2, 'a'], [15, 16, 'b'], [25, 26, 'c']], 30);
  const b = k([[1, 2, 'a'], [15, 16, 'B'], [25, 26, 'c']], 30);
  assert.equal(a[0], b[0]); assert.notEqual(a[1], b[1]); assert.equal(a[2], b[2]);
  // the whole run shifted by one chunk length: the same cues land in the same chunk shape, so keys repeat
  const c = k([[11, 12, 'a'], [25, 26, 'b'], [35, 36, 'c']], 40);
  assert.equal(c[1], a[0]);
  // the last chunk's length is part of its key
  assert.notEqual(k([[25, 26, 'c']], 30)[2], k([[25, 26, 'c']], 28)[2]);
});

test('captions chunks: the final overlay re-renders only the changed chunk and plays the same as one render', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capchunk-'));
  const srt = path.join(dir, 'captions.srt');
  const small = { ...look, width: 320, height: 180, fps: 10 };
  const out = path.join(dir, 'out', 'preview', 'captions-overlay.mov');
  fs.writeFileSync(srt, SRT([[1, 2, 'Hello'], [12, 13, 'Middle'], [22, 23, 'End']]));
  const first = overlay2(srt, 30, small, out, { chunkSec: 10 });
  assert.equal(first.fresh, true);
  assert.equal(first.chunks, 3);
  assert.equal(first.rendered, 3);
  assert.equal(overlay2(srt, 30, small, out, { chunkSec: 10 }).fresh, false);
  fs.writeFileSync(srt, SRT([[1, 2, 'Hello'], [12, 13, 'Changed'], [22, 23, 'End']]));
  const second = overlay2(srt, 30, small, out, { chunkSec: 10 });
  assert.equal(second.rendered, 1);
  const frames = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8' }).stdout.trim();
  assert.equal(Number(frames), 300);
  const alpha = (t) => {
    const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', out, '-frames:v', '1', '-vf', 'alphaextract,format=gray,scale=64:36', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
    return r.stdout.reduce((s, v) => s + v, 0) / r.stdout.length;
  };
  assert.equal(alpha(0.5), 0);
  assert.ok(alpha(1.5) > 1);
  assert.ok(alpha(12.5) > 1);
  assert.equal(alpha(15), 0);
  assert.ok(alpha(22.5) > 1);
  fs.rmSync(dir, { recursive: true, force: true });
});
