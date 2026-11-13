import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { importFile } from '../lib/resolve.mjs';
import { contentName, fileHash8, silentCopy } from '../lib/stable.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'stable-test-'));

test('a generated file is handed to Resolve under a name that changes with its content', () => {
  const dir = tmp();
  const f = path.join(dir, 'bed.wav');
  fs.writeFileSync(f, 'old');
  const a = contentName(f);
  assert.match(path.basename(a), /^bed-[0-9a-f]{8}\.wav$/);
  assert.equal(fs.readFileSync(a, 'utf8'), 'old');
  fs.writeFileSync(f, 'new bed');
  const b = contentName(f);
  assert.notEqual(a, b);
  assert.ok(!fs.existsSync(a), 'the older hashed name is removed so Resolve cannot pick it up');
  assert.equal(contentName(f), b, 'same content, same name');
  assert.equal(fileHash8(f), path.basename(b).slice(4, 12));
});

test('a muted clip gets a copy with no audio stream, made once', () => {
  const dir = tmp();
  const src = path.join(dir, 'clip.mp4');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:d=1:r=30', '-f', 'lavfi', '-i', 'sine=d=1', '-shortest', '-pix_fmt', 'yuv420p', src]);
  assert.equal(r.status, 0);
  const streams = (f) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.trim().split('\n');
  assert.deepEqual(streams(src).sort(), ['audio', 'video']);
  const out = silentCopy(src, path.join(dir, 'silent'));
  assert.deepEqual(streams(out), ['video']);
  const t = fs.statSync(out).mtimeMs;
  assert.equal(silentCopy(src, path.join(dir, 'silent')), out);
  assert.equal(fs.statSync(out).mtimeMs, t);
});

test('the import file carries the end of the hook and the expected music files for the Resolve check', () => {
  const lua = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', hookEndFrame: 3138, musicFiles: ['intro-aaaa1111-0123456789abcdef.wav'] });
  assert.match(lua, /hookEndFrame = 3138,/);
  assert.match(lua, /musicFiles = \{ "intro-aaaa1111-0123456789abcdef\.wav" \},/);
});

test('the Resolve script reports every audio item before the end of the hook and a pass or fail', () => {
  const lua = fs.readFileSync(new URL('../resolve/yt_import.lua', import.meta.url), 'utf8');
  assert.match(lua, /GetItemListInTrack\("audio", ti\)/);
  assert.match(lua, /log\("hook_check"/);
  assert.match(lua, /hook_a1_items/);
});
