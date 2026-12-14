// colour-mix: Owner C300 (2026-12-14): designed shots look brighter than raw footage. Raw parts were yuvj420p/pc/bt470bg,
// designed parts yuv420p/tv/bt709. The check fails on the old preview parts; the filter makes footage the same kind.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { checkColourMix, COLOUR_FILTER, COLOUR_ENC, probeTags } from '../lib/qa-colour.mjs';
import { RULES } from '../lib/qa-waivers.mjs';

const raw = { pix_fmt: 'yuvj420p', color_range: 'pc', color_space: 'bt470bg' };
const designed = { pix_fmt: 'yuv420p', color_range: 'tv', color_space: 'bt709' };

test('colour-mix is a known, waivable rule name', () => assert.ok(RULES.includes('colour-mix')));

test('raw footage parts next to designed parts are errors, one per odd part', () => {
  const r = checkColourMix([{ n: 75, ...designed }, { n: 76, ...raw }]);
  assert.deepEqual(r.map((f) => [f.beat, f.rule, f.severity]), [[76, 'colour-mix', 'error']]);
  assert.match(r[0].evidence, /yuvj420p\/pc\/bt470bg/);
});

test('parts that are all bt709 tv pass', () => assert.deepEqual(checkColourMix([{ n: 1, ...designed }, { n: 2, ...designed }]), []));

test('the preview filter turns a bt470bg full-range clip into bt709 tv with the same picture', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'colour-'));
  const src = path.join(d, 'raw.mp4'); const out = path.join(d, 'out.mp4');
  // a 601 full-range grass-green frame, tagged the way OBS tags footage
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x7fa028:s=64x64:d=0.2,format=rgb24', '-vf', 'scale=out_color_matrix=bt601:out_range=pc,format=yuvj420p', '-colorspace', 'bt470bg', '-color_range', 'pc', '-y', src]).status, 0);
  assert.deepEqual({ ...probeTags(src), file: undefined }, { file: undefined, ...raw });
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-i', src, '-vf', COLOUR_FILTER, '-c:v', 'libx264', ...COLOUR_ENC, '-y', out]).status, 0);
  const t = probeTags(out);
  assert.deepEqual([t.pix_fmt, t.color_range, t.color_space], ['yuv420p', 'tv', 'bt709']);
  const px = (f) => spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-frames:v', '1', '-vf', 'format=rgb24,crop=1:1:30:30', '-f', 'rawvideo', '-'], { encoding: 'buffer' }).stdout;
  const a = px(src); const b = px(out);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(a[i] - b[i]) <= 3, `channel ${i}: ${a[i]} vs ${b[i]}`);
});

import { checkPreviewFocus, previewPartFiles } from '../lib/qa-colour.mjs';

test('preview-unfocused is a known, waivable rule name', () => assert.ok(RULES.includes('preview-unfocused')));

test('preview-unfocused: a cropped footage beat that played raw is an error; a stamp with no list is an error', () => {
  const beats = [{ n: 1, kind: 'clip', fx: {} }, { n: 2, kind: 'clip' }, { n: 3, kind: 'clip', fx: {} }, { n: 4, kind: 'graphic', fx: {} }];
  assert.deepEqual(checkPreviewFocus({ unfocused: [3] }, beats).map((f) => [f.beat, f.rule, f.severity]), [[3, 'preview-unfocused', 'error']]);
  assert.deepEqual(checkPreviewFocus({ unfocused: [] }, beats), []);
  assert.equal(checkPreviewFocus({}, beats).length, 1);
  assert.equal(checkPreviewFocus(null, beats)[0].severity, 'error');
  assert.deepEqual(checkPreviewFocus({}, [{ n: 1, kind: 'clip' }]), []);
});

test('previewPartFiles reads the concat list in order, quotes undone', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-parts-')), 'concat.txt');
  fs.writeFileSync(f, "file '/a/one.mp4'\nfile '/a/it'\\''s.mp4'");
  assert.deepEqual(previewPartFiles(f, fs), ['/a/one.mp4', "/a/it's.mp4"]);
});
