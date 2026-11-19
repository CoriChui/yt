import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Runs the real menu scripts under luajit against a fake Resolve object. Skipped when luajit is missing.
const here = path.dirname(fileURLToPath(import.meta.url));
const resolveDir = path.join(here, '..', 'resolve');
const hasLua = spawnSync('luajit', ['-v']).status === 0;

// A fake Resolve: the open project is `open` (or none). Every call lands in the log file.
function run({ script, open, spec, known = null, saveFails = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  const log = path.join(dir, 'calls.txt');
  const report = path.join(dir, 'report.txt');
  const fake = `
local function note(s) local f = io.open(${JSON.stringify(log)}, "a") f:write(s .. "\\n") f:close() end
local function project(name)
  local p = {}
  function p:GetName() return name end
  function p:GetMediaPool() note("media pool") return { ImportTimelineFromFile = function() note("import") return nil end, GetRootFolder = function() return { GetClipList = function() return {} end, GetSubFolderList = function() return {} end } end } end
  function p:GetCurrentTimeline() return nil end
  function p:GetTimelineCount() return 0 end
  return p
end
local pm = {}
function pm:GetCurrentProject() ${open === null ? 'return nil' : `return project(${JSON.stringify(open)})`} end
function pm:SaveProject() note("save") ${saveFails ? 'return false' : ''} end
local known = { ${(known ?? [spec.project]).map((k) => '[' + JSON.stringify(k) + '] = true').join(', ')} }
function pm:LoadProject(n) if not known[n] then return nil end note("load " .. n) return project(n) end
function pm:CreateProject(n) note("create " .. n) return project(n) end
resolve = { GetProjectManager = function() return pm end }
`;
  const lua = fs.readFileSync(path.join(resolveDir, script), 'utf8');
  let main;
  if (script === 'yt_import.lua') {
    fs.writeFileSync(path.join(dir, 'next-import.lua'), `return { project = ${JSON.stringify(spec.project)}, createProject = ${spec.createProject ? 'true' : 'false'}, fcpxml = "/x.fcpxml", timelineName = "T", report = ${JSON.stringify(report)}, markers = {} }`);
    main = lua.replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  } else if (script === 'smoke.lua') {
    main = lua.replace('local spec = SPEC', `local spec = { project = ${JSON.stringify(spec.project)}, fcpxml = "/x.fcpxml", timelineName = "T", report = ${JSON.stringify(report)} }`);
  } else {
    main = lua.replace('local spec = SPEC', `local spec = { mode = "inventory", project = ${JSON.stringify(spec.project)}, createProject = ${spec.createProject ? 'true' : 'false'}, report = ${JSON.stringify(report)} }`);
  }
  const file = path.join(dir, 'run.lua');
  fs.writeFileSync(file, fake + '\n' + main);
  const r = spawnSync('luajit', [file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { report: fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '', calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('import saves the open project, then loads the video project, then imports', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'other work', spec: { project: 'my-video' } });
  assert.deepEqual(r.calls.split('\n').filter((l) => /^(save|load|import)/.test(l)).slice(0, 3), ['save', 'load my-video', 'import']);
  assert.match(r.report, /project=my-video/);
  assert.match(r.report, /switched_from=other work/);
  assert.doesNotMatch(r.calls, /create/);
});

test('import loads the video project when none is open, with no save', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: null, spec: { project: 'my-video' } });
  assert.match(r.calls, /load my-video\nmedia pool\nimport/);
  assert.doesNotMatch(r.calls, /save\nload|create/);
});

test('import refuses a missing project by default: saves the open one, creates nothing, imports nothing', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'other work', known: [], spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*no project named "my-video".*resolve\.createProject/i);
  assert.doesNotMatch(r.calls, /create|import/);
});

test('import creates the missing project only when the config says so', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'other work', known: [], spec: { project: 'my-video', createProject: true } });
  assert.match(r.calls, /save\ncreate my-video/);
  assert.match(r.calls, /import/);
});

test('import stops when the open project cannot be saved, and changes nothing', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'other work', saveFails: true, spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*other work.*(not saved|could not save)/i);
  assert.doesNotMatch(r.calls, /load|create|import/);
});

test('import goes ahead when the video project is already open', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'my-video', spec: { project: 'my-video' } });
  assert.match(r.calls, /import/);
  assert.doesNotMatch(r.calls, /load|create/);
});

test('prune saves the open project and loads the video project, then reads it', { skip: !hasLua }, () => {
  const r = run({ script: 'prune.lua', open: 'other work', spec: { project: 'my-video' } });
  assert.match(r.calls, /save\nload my-video\nmedia pool/);
  assert.match(r.report, /project=my-video/);
  assert.doesNotMatch(r.calls, /create/);
});

test('prune refuses a missing project by default and creates nothing', { skip: !hasLua }, () => {
  const r = run({ script: 'prune.lua', open: 'other work', known: [], spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*my-video/);
  assert.doesNotMatch(r.calls, /create|media pool/);
});

test('smoke refuses when another project is open, names both, never switches', { skip: !hasLua }, () => {
  const r = run({ script: 'smoke.lua', open: 'other work', spec: { project: 'yt-smoke' } });
  assert.match(r.report, /error=.*other work.*yt-smoke.*open.*Nothing was changed/i);
  assert.doesNotMatch(r.calls, /load|create|save|import/);
});

test('smoke refuses when no project is open', { skip: !hasLua }, () => {
  const r = run({ script: 'smoke.lua', open: null, spec: { project: 'yt-smoke' } });
  assert.match(r.report, /error=.*yt-smoke/);
  assert.doesNotMatch(r.calls, /load|create/);
});

test('smoke goes ahead when yt-smoke is already open', { skip: !hasLua }, () => {
  const r = run({ script: 'smoke.lua', open: 'yt-smoke', spec: { project: 'yt-smoke' } });
  assert.match(r.calls, /import/);
  assert.doesNotMatch(r.calls, /load|create/);
});

// The real smoke.lua with a vertical case, against a fake Resolve whose imported timeline reports importSize
// (width, height, fps as strings, as Resolve does) until SetSetting is called, then sizeAfterSet.
function smokeVertical({ importSize, sizeAfterSet = importSize }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-'));
  const log = path.join(dir, 'calls.txt');
  const report = path.join(dir, 'report.txt');
  const fake = `
local function note(s) local f = io.open(${JSON.stringify(log)}, "a") f:write(s .. "\\n") f:close() end
local function timeline(name)
  local t = {}
  local set = false
  local keys = { timelineResolutionWidth = 1, timelineResolutionHeight = 2, timelineFrameRate = 3 }
  local before = { ${importSize.map((s) => JSON.stringify(s)).join(', ')} }
  local after = { ${sizeAfterSet.map((s) => JSON.stringify(s)).join(', ')} }
  function t:GetName() return name end
  function t:GetItemListInTrack() return { {} } end
  function t:GetSetting(k) return (set and after or before)[keys[k]] end
  function t:SetSetting(k, v) note("SetSetting " .. k .. " " .. v) set = true return true end
  return t
end
local function project(name)
  local p = {}
  function p:GetName() return name end
  function p:GetMediaPool() return { ImportTimelineFromFile = function(_, f, o) note("import " .. o.timelineName) return timeline(o.timelineName) end } end
  function p:SetCurrentTimeline() note("SetCurrentTimeline") return true end
  function p:SetCurrentRenderFormatAndCodec(f, c) note("SetCurrentRenderFormatAndCodec " .. f .. " " .. c) return true end
  function p:SetRenderSettings(s)
    local parts = {}
    for _, k in ipairs({ "SelectAllFrames", "TargetDir", "CustomName", "FormatWidth", "FormatHeight", "FrameRate" }) do parts[#parts + 1] = k .. "=" .. tostring(s[k]) end
    note("SetRenderSettings " .. table.concat(parts, " "))
    return true
  end
  function p:AddRenderJob() note("AddRenderJob") return "job1" end
  function p:StartRendering(j) note("StartRendering " .. tostring(j)) return true end
  function p:IsRenderingInProgress() return false end
  function p:DeleteRenderJob(j) note("DeleteRenderJob " .. tostring(j)) return true end
  return p
end
local pm = {}
function pm:GetCurrentProject() return project("yt-smoke") end
function pm:SaveProject() note("save") end
resolve = { GetProjectManager = function() return pm end }
bmd = { wait = function() end }
`;
  const spec = `{ project = "yt-smoke", fcpxml = "/x.fcpxml", timelineName = "T", report = ${JSON.stringify(report)}, vertical = { fcpxml = "/v.fcpxml", timelineName = "yt smoke vertical", width = 1080, height = 1920, fps = 30, renderFps = 30, renderDir = "/r", renderName = "yt-smoke-vertical" } }`;
  const main = fs.readFileSync(path.join(resolveDir, 'smoke.lua'), 'utf8').replace('local spec = SPEC', `local spec = ${spec}`);
  const file = path.join(dir, 'run.lua');
  fs.writeFileSync(file, fake + '\n' + main);
  const r = spawnSync('luajit', [file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { report: fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '', calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('smoke vertical: a timeline that keeps the XML size is left alone and rendered with no frame rate of its own', { skip: !hasLua }, () => {
  const r = smokeVertical({ importSize: ['1080', '1920', '30'] });
  assert.match(r.report, /v_size_set=no/);
  assert.match(r.report, /v_width_final=1080\nv_height_final=1920/);
  assert.match(r.report, /v_fps=30/);
  assert.match(r.calls, /SetRenderSettings .*FormatWidth=1080.*FormatHeight=1920.*FrameRate=nil/);
  assert.match(r.report, /v_render=done/);
});

test('smoke vertical: a timeline that took the project size gets its own size and says so', { skip: !hasLua }, () => {
  const r = smokeVertical({ importSize: ['3840', '2160', '30'], sizeAfterSet: ['1080', '1920', '30'] });
  assert.match(r.report, /v_width=3840/);
  assert.match(r.report, /v_size_set=yes/);
  assert.match(r.calls, /SetSetting useCustomSettings 1/);
  assert.match(r.report, /v_width_final=1080/);
});

test('smoke without a vertical spec does exactly what it did before', { skip: !hasLua }, () => {
  const r = run({ script: 'smoke.lua', open: 'yt-smoke', spec: { project: 'yt-smoke' } });
  assert.doesNotMatch(r.report, /^v_/m);
});
