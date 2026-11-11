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
function run({ script, open, spec, task }) {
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
function pm:SaveProject() note("save") end
function pm:LoadProject(n) note("load " .. n) return project(n) end
function pm:CreateProject(n) note("create " .. n) return project(n) end
resolve = { GetProjectManager = function() return pm end }
`;
  const lua = fs.readFileSync(path.join(resolveDir, script), 'utf8');
  let main;
  if (script === 'yt_import.lua') {
    fs.writeFileSync(path.join(dir, 'next-import.lua'), `return { project = ${JSON.stringify(spec.project)}, fcpxml = "/x.fcpxml", timelineName = "T", report = ${JSON.stringify(report)}, markers = {} }`);
    main = lua.replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  } else if (script === 'smoke.lua') {
    main = lua.replace('local spec = SPEC', `local spec = { project = ${JSON.stringify(spec.project)}, fcpxml = "/x.fcpxml", timelineName = "T", report = ${JSON.stringify(report)} }`);
  } else {
    main = lua.replace('local spec = SPEC', `local spec = { mode = "inventory", project = ${JSON.stringify(spec.project)}, report = ${JSON.stringify(report)} }`);
  }
  const file = path.join(dir, 'run.lua');
  fs.writeFileSync(file, fake + '\n' + main);
  const r = spawnSync('luajit', [file], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { report: fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '', calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '' };
}

test('import refuses when another project is open, names both, never switches', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'other work', spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*other work.*my-video.*open.*Nothing was changed/i);
  assert.doesNotMatch(r.calls, /load|create|save|import/);
});

test('import refuses when no project is open', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: null, spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*my-video/);
  assert.doesNotMatch(r.calls, /load|create/);
});

test('import goes ahead when the video project is already open', { skip: !hasLua }, () => {
  const r = run({ script: 'yt_import.lua', open: 'my-video', spec: { project: 'my-video' } });
  assert.match(r.calls, /import/);
  assert.doesNotMatch(r.calls, /load|create/);
});

test('prune refuses another open project with a plain message naming both', { skip: !hasLua }, () => {
  const r = run({ script: 'prune.lua', open: 'other work', spec: { project: 'my-video' } });
  assert.match(r.report, /error=.*other work.*my-video.*open.*Nothing was changed/i);
  assert.doesNotMatch(r.calls, /load|create|save|media pool/);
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
