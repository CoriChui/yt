// The Resolve import knows the clip-sound files (W9): the hand-off lists them, and the hook audio check in yt_import.lua
// counts them as the clip's own sound, never as a stale music render, and wants every listed one on the timeline.
// The Lua runs under luajit against a fake Resolve; skipped without luajit.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { importFile } from '../lib/resolve.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const hasLua = spawnSync('luajit', ['-v']).status === 0;

test('the import file lists the clip-sound files', () => {
  const lua = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', clipSoundFiles: ['game-0123456789abcdef.wav'] });
  assert.match(lua, /clipSoundFiles = \{ "game-0123456789abcdef\.wav" \},/);
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' }), /clipSoundFiles = \{ \},/);
});

/** Runs yt_import.lua with the hook check on (hook ends at frame 100) over audio tracks of items { file, start }. */
function hookCheck({ tracks, musicFiles = [], clipSoundFiles = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-clip-import-'));
  const report = path.join(dir, 'report.txt');
  const list = (xs) => `{ ${xs.map((x) => JSON.stringify(x)).join(', ')} }`;
  fs.writeFileSync(path.join(dir, 'next-import.lua'), `return { project = "v", fcpxml = "/v.fcpxml", timelineName = "T", report = ${JSON.stringify(report)}, hookAudioCheck = true, hookEndFrame = 100, musicFiles = ${list(musicFiles)}, clipSoundFiles = ${list(clipSoundFiles)}, markers = {} }`);
  const item = (it) => `{ GetMediaPoolItem = function() return { GetClipProperty = function(_, k) return ${JSON.stringify(it.file)} end } end, GetStart = function() return ${it.start} end, GetEnd = function() return ${it.start + 50} end, GetProperty = function() return 0 end }`;
  const fake = `
local items = { ${tracks.map((t) => `{ ${t.map(item).join(', ')} }`).join(', ')} }
for _, t in ipairs(items) do for _, it in ipairs(t) do setmetatable(it, { __type = "userdata" }) end end
local realType = type
type = function(x) if realType(x) == "table" and getmetatable(x) and getmetatable(x).__type then return "userdata" end return realType(x) end
local tl = {}
function tl:GetName() return "T" end
function tl:GetStartFrame() return 0 end
function tl:GetEndFrame() return 1000 end
function tl:GetTrackCount() return #items end
function tl:GetItemListInTrack(kind, i) if kind == "audio" then return items[i] end return {} end
function tl:AddMarker() return true end
local p = {}
function p:GetName() return "v" end
function p:GetMediaPool() return { ImportTimelineFromFile = function() return tl end } end
function p:SetCurrentTimeline() return true end
local pm = {}
function pm:GetCurrentProject() return p end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  const lua = fs.readFileSync(path.join(here, '..', 'resolve', 'yt_import.lua'), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), fake + '\n' + lua);
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(report, 'utf8');
  assert.doesNotMatch(text, /^error=/m, text);
  return Object.fromEntries(text.trim().split('\n').filter((l) => !l.startsWith('hook_audio=')).map((l) => l.split(/=(.*)/s).slice(0, 2)));
}

// a clip sound named like an older render of a music track ("game-<hash>.wav" next to the music "game-<hash>.wav")
const MUSIC = 'game-aaaaaaaaaaaaaaaa.wav';
const CLIP = 'game-0123456789abcdef.wav';

test('a clip-sound file is the clip\'s own sound, never a stale music render, and passes outside the hook', { skip: !hasLua && 'no luajit' }, () => {
  const r = hookCheck({ tracks: [[], [{ file: MUSIC, start: 0 }], [{ file: CLIP, start: 200 }]], musicFiles: [MUSIC], clipSoundFiles: [CLIP] });
  assert.equal(r.music_stale, '');
  assert.equal(r.clip_sound_expected, '1');
  assert.equal(r.clip_sound_missing, '');
  assert.equal(r.hook_clip_sound_items, '0');
  assert.equal(r.hook_check, 'PASS');
});

test('a clip sound in the hook counts as the clip\'s own sound, the way A1 does', { skip: !hasLua && 'no luajit' }, () => {
  const r = hookCheck({ tracks: [[], [{ file: MUSIC, start: 300 }], [{ file: CLIP, start: 10 }]], musicFiles: [MUSIC], clipSoundFiles: [CLIP] });
  assert.equal(r.music_stale, '');
  assert.equal(r.hook_clip_sound_items, '1');
  assert.equal(r.hook_check, 'FAIL');
});

test('a listed clip-sound file missing from the timeline fails the check', { skip: !hasLua && 'no luajit' }, () => {
  const r = hookCheck({ tracks: [[], [{ file: CLIP, start: 300 }]], clipSoundFiles: [CLIP, 'end-1111222233334444.wav'] });
  assert.equal(r.clip_sound_missing, 'end-1111222233334444.wav');
  assert.equal(r.hook_check, 'FAIL');
});
