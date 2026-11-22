import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { readCut } from '../lib/cut.mjs';
import { beatMarkers, importFile, luaString, resolveScriptDirs } from '../lib/resolve.mjs';
import { slateArgs, slateFile, slateText } from '../lib/slate.mjs';

const cut = readCut({
  media: { B: '/m/b.mp4' },
  beats: [
    { scene: 'SC01', label: 'HOOK', placeholder: 2, note: 'needs the tool' },
    { scene: 'SC07', label: 'Publish "02"', src: 'B', in: 10, dur: 3 },
    { label: 'no scene', src: 'B', in: 20, dur: 1.5 },
  ],
});

test('markers: one per beat at its start frame, placeholders red', () => {
  assert.deepEqual(beatMarkers(cut), [
    { frame: 0, color: 'Red', name: 'SC01 HOOK', note: 'needs the tool' },
    { frame: 120, color: 'Blue', name: 'SC07 Publish "02"', note: '' },
    { frame: 300, color: 'Blue', name: 'no scene', note: '' },
  ]);
});

test('lua strings and the import file', () => {
  assert.equal(luaString('a "b"\\c\nd'), '"a \\"b\\"\\\\c\\nd"');
  const lua = importFile({ fcpxml: '/x/ep1.fcpxml', timelineName: 'Ep 1', report: '/x/r.txt', markers: beatMarkers(cut) });
  assert.match(lua, /^-- Written by yt cut timeline/);
  assert.match(lua, /fcpxml = "\/x\/ep1.fcpxml",/);
  assert.match(lua, /\{ frame = 120, color = "Blue", name = "SC07 Publish \\"02\\"", note = "" \},/);
  assert.match(lua, /return \{[\s\S]*\}\n$/);
});

test('slates: text, stable names, ffmpeg arguments', () => {
  const b = cut.beats[0];
  assert.equal(slateText(b), 'PLACEHOLDER  SC01\nHOOK\nneeds the tool');
  const f1 = slateFile('/s', b, cut);
  assert.match(f1, /^\/s\/slate-[0-9a-f]{10}\.mp4$/);
  assert.equal(slateFile('/s', b, cut), f1);
  assert.notEqual(slateFile('/s', { ...b, durSec: 3 }, cut), f1);
  const a = slateArgs({ textFiles: ['/t0.txt', '/t1.txt'], out: '/o.mp4', durSec: 2, fps: 60, width: 3840, height: 2160, font: '/System/Library/Fonts/Supplemental/Arial.ttf', ink: '0xece6da', paper: '0x1e1e2e' });
  assert.ok(a.includes('color=c=0x1e1e2e:s=3840x2160:r=60:d=2'));
  const vf = a[a.indexOf('-vf') + 1];
  assert.equal(vf.split(',drawtext=').length, 2); // one drawtext per line
  assert.ok(vf.includes('textfile=/t0.txt') && vf.includes('textfile=/t1.txt'));
  assert.equal(a[a.length - 1], '/o.mp4');
  // with the backdrop png the slate is that picture held, not a flat colour
  const b2 = slateArgs({ textFiles: ['/t0.txt'], out: '/o.mp4', durSec: 2, fps: 60, width: 3840, height: 2160, font: '/f.ttf', ink: '0xece6da', paper: '0x1e1e2e', image: '/s/backdrop.png' });
  assert.ok(b2.join(' ').includes('-loop 1 -framerate 60 -t 2 -i /s/backdrop.png'));
  assert.ok(!b2.join(' ').includes('color=c='));
  // a new backdrop makes new slates
  assert.notEqual(slateFile('/s', b, cut, { edge: '#0d0f1b' }), slateFile('/s', b, cut, {}));
  assert.equal(slateFile('/s', b, cut, {}), slateFile('/s', b, cut, {}));
});

test('the hand-off carries the list of music clip files, not one bed file', () => {
  const lua = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', hookAudioCheck: true, hookEndFrame: 300, musicFiles: ['quiet-hours-aaaa1111.wav', 'b "2".wav'] });
  assert.match(lua, /musicFiles = \{ "quiet-hours-aaaa1111\.wav", "b \\"2\\"\.wav" \},/);
  assert.doesNotMatch(lua, /bedFile/);
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' }), /musicFiles = \{\s*\},/);
});

// The hook check in yt_import.lua, run under luajit against a fake Resolve timeline. Skipped when luajit is missing.
const hasLua = spawnSync('luajit', ['-v']).status === 0;
/** items: [{ track, start, end, name, path }] (frames from the timeline start). Returns the report as key=value pairs. */
function hookRun({ items, musicFiles, hookEndFrame = 300 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hook-'));
  const report = path.join(dir, 'report.txt');
  const startF = 1000;
  const tracks = Math.max(1, ...items.map((i) => i.track));
  const rows = items.map((i) => `{ track = ${i.track}, s = ${startF + i.start}, e = ${startF + i.end}, name = ${JSON.stringify(i.name)}, path = ${JSON.stringify(i.path ?? `/x/${i.name}`)} }`).join(',\n');
  const fake = `
local rows = { ${rows} }
local function item(r)
  local it = newproxy(true)
  local mt = getmetatable(it)
  local m = { GetClipProperty = function(_, k) if k == "File Name" then return r.name end if k == "File Path" then return r.path end return "" end }
  local api = { GetMediaPoolItem = function() return m end, GetStart = function() return r.s end, GetEnd = function() return r.e end, GetProperty = function() return 0 end }
  mt.__index = api
  return it
end
local tl = {}
function tl:GetName() return "T" end
function tl:GetStartFrame() return ${startF} end
function tl:GetEndFrame() return ${startF + 600} end
function tl:AddMarker() return true end
function tl:GetTrackCount(kind) if kind == "audio" then return ${tracks} end return 1 end
function tl:GetItemListInTrack(kind, ti)
  local out = {}
  if kind ~= "audio" then return out end
  for _, r in ipairs(rows) do if r.track == ti then out[#out + 1] = item(r) end end
  return out
end
local proj = {}
function proj:GetName() return "my-video" end
function proj:GetMediaPool() return { ImportTimelineFromFile = function() return tl end } end
function proj:SetCurrentTimeline() return true end
local pm = {}
function pm:GetCurrentProject() return proj end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  fs.writeFileSync(path.join(dir, 'next-import.lua'), importFile({ fcpxml: '/x.fcpxml', timelineName: 'T', project: 'my-video', markers: [], report, hookAudioCheck: true, hookEndFrame, musicFiles }));
  const lua = fs.readFileSync(new URL('../resolve/yt_import.lua', import.meta.url), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), fake + '\n' + lua);
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(report, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return Object.fromEntries(text.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
}

const voiceItem = { track: 2, start: 100, end: 200, name: 'voice-abc.wav', path: '/o/voice-abc.wav' };

test('hook check: every music clip in the hook is one of this build\'s music files, A1 is empty: PASS', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({
    musicFiles: ['intro-11111111-aaaa.wav', 'later-22222222-bbbb.wav'],
    items: [
      { track: 3, start: 0, end: 280, name: 'intro-11111111-aaaa.wav', path: '/o/build/music/intro-11111111-aaaa.wav' },
      { track: 3, start: 400, end: 500, name: 'later-22222222-bbbb.wav', path: '/o/build/music/later-22222222-bbbb.wav' },
      voiceItem,
    ],
  });
  assert.equal(kv.hook_check, 'PASS');
  assert.equal(kv.hook_a1_items, '0');
  assert.equal(kv.music_stale, '');
  assert.equal(kv.music_missing, '');
});

test('hook check: an old music clip in the hook (a name not in the list) fails and is named', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({
    musicFiles: ['intro-11111111-aaaa.wav'],
    items: [
      { track: 3, start: 0, end: 280, name: 'intro-11111111-aaaa.wav', path: '/o/build/music/intro-11111111-aaaa.wav' },
      { track: 4, start: 50, end: 250, name: 'intro-11111111-0000.wav', path: '/o/build/music/intro-11111111-0000.wav' },
      voiceItem,
    ],
  });
  assert.equal(kv.hook_check, 'FAIL');
  assert.match(kv.music_stale, /intro-11111111-0000\.wav/);
});

test('hook check: an old music bed still in the hook fails', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({ musicFiles: [], items: [{ track: 3, start: 0, end: 600, name: 'cut-music-ab12cd34.wav', path: '/o/cut-music-ab12cd34.wav' }] });
  assert.equal(kv.hook_check, 'FAIL');
  assert.match(kv.music_stale, /cut-music-ab12cd34\.wav/);
});

test('hook check: a keyframed ready track counts as music, and a listed file Resolve did not place is missing', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({
    musicFiles: ['quiet-hours-aaaa1111.wav', 'gone-bbbb2222.wav'],
    items: [{ track: 3, start: 0, end: 280, name: 'quiet-hours-aaaa1111.wav', path: '/Users/u/Movies/yt/music/ready/quiet-hours-aaaa1111.wav' }],
  });
  assert.equal(kv.hook_check, 'FAIL');
  assert.equal(kv.music_stale, '');
  assert.match(kv.music_missing, /gone-bbbb2222\.wav/);
});

test('hook check: audio in a folder named music, and an Epidemic sound cue, are not music unless the build lists them: PASS', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({
    musicFiles: ['intro-11111111-aaaa.wav'],
    items: [
      { track: 3, start: 0, end: 280, name: 'intro-11111111-aaaa.wav', path: '/o/build/music/intro-11111111-aaaa.wav' },
      { track: 4, start: 10, end: 200, name: 'bed.wav', path: '/Users/u/Movies/yt/ep1/Music/bed.wav' },
      { track: 5, start: 20, end: 40, name: 'ES_Tap 2 - Epidemic Sound-1a2b3c4d5e6f7a8b.wav', path: '/o/build/cues/ES_Tap 2 - Epidemic Sound-1a2b3c4d5e6f7a8b.wav' },
      { track: 6, start: 30, end: 50, name: 'ES_Whoosh - Epidemic Sound.wav', path: '/Users/u/Movies/yt/sfx/inbox/epidemic/ES_Whoosh - Epidemic Sound.wav' },
      voiceItem,
    ],
  });
  assert.equal(kv.music_stale, '');
  assert.equal(kv.hook_check, 'PASS');
});

test('hook check: an older render of a listed track (the ready file or another baked clip of it) is stale music', { skip: !hasLua && 'no luajit' }, () => {
  // baked now, keyframes before: the ready track is still on the timeline
  const baked = hookRun({
    musicFiles: ['quiet-hours-6f1c0a52-0123456789abcdef.wav'],
    items: [
      { track: 3, start: 0, end: 280, name: 'quiet-hours-6f1c0a52-0123456789abcdef.wav', path: '/o/build/music/quiet-hours-6f1c0a52-0123456789abcdef.wav' },
      { track: 4, start: 0, end: 280, name: 'quiet-hours-6f1c0a52.wav', path: '/Users/u/Movies/yt/music/ready/quiet-hours-6f1c0a52.wav' },
    ],
  });
  assert.equal(baked.hook_check, 'FAIL');
  assert.match(baked.music_stale, /^quiet-hours-6f1c0a52\.wav$/);
  // keyframes now, baked before: the old baked clip is still on the timeline
  const keyed = hookRun({
    musicFiles: ['quiet-hours-6f1c0a52.wav'],
    items: [
      { track: 3, start: 0, end: 280, name: 'quiet-hours-6f1c0a52.wav', path: '/Users/u/Movies/yt/music/ready/quiet-hours-6f1c0a52.wav' },
      { track: 4, start: 0, end: 280, name: 'quiet-hours-6f1c0a52-0123456789abcdef.wav', path: '/o/build/music/quiet-hours-6f1c0a52-0123456789abcdef.wav' },
    ],
  });
  assert.equal(keyed.hook_check, 'FAIL');
  assert.match(keyed.music_stale, /^quiet-hours-6f1c0a52-0123456789abcdef\.wav$/);
});

test('hook check: anything on A1 in the hook fails, as before', { skip: !hasLua && 'no luajit' }, () => {
  const kv = hookRun({ musicFiles: [], items: [{ track: 1, start: 0, end: 100, name: 'clip.mp4' }] });
  assert.equal(kv.hook_check, 'FAIL');
  assert.equal(kv.hook_a1_items, '1');
});

test('resolve script folders for both builds', () => {
  const d = resolveScriptDirs('/Users/u');
  assert.equal(d.appStore, '/Users/u/Library/Containers/com.blackmagic-design.DaVinciResolveLite/Data/Library/Application Support/Fusion/Scripts/Utility');
  assert.equal(d.download, '/Users/u/Library/Application Support/Blackmagic Design/DaVinci Resolve/Fusion/Scripts/Utility');
});

test('the import file carries the master preset name, and an empty string when it is off', () => {
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', masterPreset: 'yt master' }), /masterPreset = "yt master",/);
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', masterPreset: null }), /masterPreset = "",/);
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' }), /masterPreset = "",/);
});

// The master preset step in yt_import.lua under luajit, with a fake Resolve. apply: 'ok' (the call returns true once the
// new timeline is current), 'no' (returns false), 'throw' (the call raises) or 'none' (no such method, as an older Resolve).
function presetRun({ apply, masterPreset = 'yt master' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-'));
  const report = path.join(dir, 'report.txt');
  const method = {
    ok: 'function proj:ApplyFairlightPresetToCurrentTimeline(name) calls[#calls + 1] = name return current end',
    no: 'function proj:ApplyFairlightPresetToCurrentTimeline(name) calls[#calls + 1] = name return false end',
    throw: 'function proj:ApplyFairlightPresetToCurrentTimeline(name) error("no such preset") end',
    none: '',
  }[apply];
  const fake = `
calls = {}
current = false
local tl = {}
function tl:GetName() return "T" end
function tl:GetStartFrame() return 0 end
function tl:GetEndFrame() return 90 end
function tl:AddMarker() return true end
function tl:GetTrackCount() return 1 end
function tl:GetItemListInTrack() return {} end
proj = {}
function proj:GetName() return "my-video" end
function proj:GetMediaPool() return { ImportTimelineFromFile = function() return tl end } end
function proj:SetCurrentTimeline() current = true return true end
${method}
local pm = {}
function pm:GetCurrentProject() return proj end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  fs.writeFileSync(path.join(dir, 'next-import.lua'), importFile({ fcpxml: '/x.fcpxml', timelineName: 'T', project: 'my-video', markers: [], report, masterPreset }));
  const lua = fs.readFileSync(new URL('../resolve/yt_import.lua', import.meta.url), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), fake + '\n' + lua + '\nio.write(table.concat(calls, ","))\n');
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(report, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { calls: r.stdout, kv: Object.fromEntries(text.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) };
}

test('master preset: applied to the new timeline once it is the current one', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = presetRun({ apply: 'ok' });
  assert.equal(calls, 'yt master');
  assert.equal(kv.master_preset, 'applied');
  assert.equal(kv.master_preset_name, 'yt master');
  assert.equal(kv.hook_check, 'SKIP');
  assert.equal(kv.error, undefined);
});

test('master preset: a refusal, a raised error and a Resolve without the call each log and the import goes on', { skip: !hasLua && 'no luajit' }, () => {
  assert.equal(presetRun({ apply: 'no' }).kv.master_preset, 'refused');
  const thrown = presetRun({ apply: 'throw' }).kv;
  assert.equal(thrown.master_preset, 'missing');
  assert.match(thrown.master_preset_error, /no such preset/);
  const old = presetRun({ apply: 'none' }).kv;
  assert.equal(old.master_preset, 'missing');
  for (const kv of [thrown, old]) {
    assert.equal(kv.timeline, 'T');
    assert.equal(kv.hook_check, 'SKIP');
    assert.equal(kv.error, undefined);
  }
});

test('master preset: off when no name is set, and the call is not made', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = presetRun({ apply: 'ok', masterPreset: null });
  assert.equal(calls, '');
  assert.equal(kv.master_preset, 'off');
});

// The real yt_import.lua against a fake Resolve whose imported timeline reports size (width, height, as
// strings) until SetSetting is called, then sizeAfter. files: { 'next-import.lua': spec, ... } beside it.
function importRun({ files, size = ['1080', '1920'], sizeAfter = size, existing = null }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-'));
  const log = path.join(dir, 'calls.txt');
  const report = path.join(dir, 'report.txt');
  const fake = `
local function note(s) local f = io.open(${JSON.stringify(log)}, "a") f:write(s .. "\\n") f:close() end
local function timeline(name)
  local tl = {}
  local set = false
  local before = { timelineResolutionWidth = ${JSON.stringify(size[0])}, timelineResolutionHeight = ${JSON.stringify(size[1])} }
  local after = { timelineResolutionWidth = ${JSON.stringify(sizeAfter[0])}, timelineResolutionHeight = ${JSON.stringify(sizeAfter[1])} }
  function tl:GetName() return name end
  function tl:GetStartFrame() return 0 end
  function tl:GetEndFrame() return 60 end
  function tl:AddMarker() return true end
  function tl:GetTrackCount() return 1 end
  function tl:GetItemListInTrack() return {} end
  function tl:GetSetting(k) return (set and after or before)[k] end
  function tl:SetSetting(k, v) note("SetSetting " .. k .. " " .. v) set = true return true end
  return tl
end
local proj = {}
function proj:GetName() return "my-video" end
function proj:GetMediaPool() return { ImportTimelineFromFile = function(_, f, o) note("import " .. o.timelineName) return timeline(o.timelineName) end } end
function proj:SetCurrentTimeline() return true end
${existing ? `local names = { ${existing.map((n) => JSON.stringify(n)).join(', ')} }
function proj:GetTimelineCount() return #names end
function proj:GetTimelineByIndex(i) local n = names[i] return { GetName = function() return n end } end` : ''}
local pm = {}
function pm:GetCurrentProject() return proj end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  for (const [name, spec] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), importFile({ fcpxml: '/x.fcpxml', project: 'my-video', markers: [], report, ...spec }));
  const lua = fs.readFileSync(new URL('../resolve/yt_import.lua', import.meta.url), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), fake + '\n' + lua);
  const before = fs.existsSync(path.join(dir, 'next-import.lua')) ? fs.readFileSync(path.join(dir, 'next-import.lua'), 'utf8') : null;
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return {
    report: fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '',
    calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '',
    onceLeft: fs.existsSync(path.join(dir, 'next-import-once.lua')),
    nextSame: before === (fs.existsSync(path.join(dir, 'next-import.lua')) ? fs.readFileSync(path.join(dir, 'next-import.lua'), 'utf8') : null),
  };
}

test('import: a timeline that took the project size is set to the hand-off size and logged', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'S', width: 1080, height: 1920 } }, size: ['3840', '2160'], sizeAfter: ['1080', '1920'] });
  assert.match(r.calls, /SetSetting useCustomSettings 1/);
  assert.match(r.calls, /SetSetting timelineResolutionWidth 1080/);
  assert.match(r.calls, /SetSetting timelineResolutionHeight 1920/);
  assert.match(r.report, /size_set=yes/);
  assert.match(r.report, /^width=1080$/m);
  assert.match(r.report, /^height=1920$/m);
});

test('import: a timeline that kept the hand-off size is left alone', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'S', width: 1080, height: 1920 } } });
  assert.doesNotMatch(r.calls, /SetSetting/);
  assert.match(r.report, /size_set=no/);
});

test('import: the once file wins over next-import.lua and is deleted; next-import.lua stays', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'LONG' }, 'next-import-once.lua': { timelineName: 'SHORT', width: 1080, height: 1920 } } });
  assert.match(r.calls, /import SHORT/);
  assert.doesNotMatch(r.calls, /import LONG/);
  assert.match(r.report, /timeline=SHORT/);
  assert.equal(r.onceLeft, false);
  assert.equal(r.nextSame, true);
});

test('import: no once file imports next-import.lua as before', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'LONG' } } });
  assert.match(r.calls, /import LONG/);
  assert.match(r.report, /timeline=LONG/);
  assert.doesNotMatch(r.calls, /SetSetting/);
});

test('import: a timeline name Resolve already has gets the seconds added to its stamp, and the report says so', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'Cut 2026-11-23 14:05' } }, existing: ['Cut 2026-11-23 14:05', 'Other'] });
  assert.match(r.calls, /^import Cut 2026-11-23 14:05:\d{2}$/m);
  assert.match(r.report, /^timeline=Cut 2026-11-23 14:05:\d{2}$/m);
  assert.match(r.report, /^renamed_from=Cut 2026-11-23 14:05$/m);
});

test('import: a free timeline name is imported as it is', { skip: !hasLua && 'no luajit' }, () => {
  const r = importRun({ files: { 'next-import.lua': { timelineName: 'Cut 2026-11-23 14:05' } }, existing: ['Other'] });
  assert.match(r.calls, /^import Cut 2026-11-23 14:05$/m);
  assert.doesNotMatch(r.report, /renamed_from/);
});
