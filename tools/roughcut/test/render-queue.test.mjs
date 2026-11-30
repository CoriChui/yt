import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadConfig } from '../../core/lib/project.mjs';
import { buildSteps } from '../build.mjs';
import { masterPresetNote, parseReport, renderQueueNote, runResolve } from '../lib/resolve-click.mjs';
import { renderSpec } from '../lib/render-queue.mjs';
import { importFile } from '../lib/resolve.mjs';

const { config } = loadConfig(null);
const hasLua = spawnSync('luajit', ['-v']).status === 0;
const longCut = { name: 'Gta6', width: 3840, height: 2160, fps: 60 };
const shortCut = { name: 'Gta6', width: 1080, height: 1920, fps: 30 };
const cfg = (extra = {}) => ({ ...config, paths: { ...config.paths, output: '/o/video' }, ...extra });

test('the render job spec: the long video uses resolve.renderQueue.preset, a Short its own preset and size', () => {
  const long = renderSpec({ config: cfg(), cut: longCut, timelineName: 'Gta6 2026-11-30 14:05', final: true });
  assert.deepEqual(long, { preset: config.resolve.renderQueue.preset, targetDir: '/o/video/export', customName: 'Gta6 2026-11-30 14.05', width: 3840, height: 2160, fps: 60 });
  const short = renderSpec({ config: cfg({ short: { name: 'one-prompt', longCut: '/v/cut.json' } }), cut: shortCut, timelineName: 'Gta6 short one-prompt 2026-11-30 14:05', final: true });
  assert.equal(short.preset, 'yt short 1080x1920');
  assert.equal(short.width, 1080);
  assert.equal(short.height, 1920);
  assert.equal(short.fps, 30);
  assert.equal(short.targetDir, '/o/video/export');
});

test('no render job for a draft, for a build that is not final, or when the queue is off', () => {
  const base = { cut: longCut, timelineName: 'T' };
  assert.equal(renderSpec({ ...base, config: cfg(), final: false }), null);
  assert.equal(renderSpec({ ...base, config: cfg(), final: true, draft: true }), null);
  assert.equal(renderSpec({ ...base, config: cfg({ resolve: { ...config.resolve, renderQueue: { ...config.resolve.renderQueue, on: false } } }), final: true }), null);
  assert.equal(renderSpec({ ...base, config: cfg({ resolve: { ...config.resolve, renderQueue: null } }), final: true }), null);
});

test('the file name has no slash or colon', () => {
  assert.equal(renderSpec({ config: cfg(), cut: longCut, timelineName: 'a/b: c', final: true }).customName, 'a-b. c');
});

test('the import file carries the render job, or none', () => {
  const spec = { preset: 'yt short 1080x1920', targetDir: '/o/export', customName: 'My "cut"', width: 1080, height: 1920, fps: 30 };
  const lua = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', render: spec });
  assert.match(lua, /render = \{ preset = "yt short 1080x1920", targetDir = "\/o\/export", customName = "My \\"cut\\"", width = 1080, height = 1920, fps = 30 \},/);
  assert.match(importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' }), /render = nil,/);
});

test('only a final build passes --final to the timeline step', () => {
  const t = (o) => buildSteps('/v/cut.json', { config, root: '/v', ...o }).find((s) => s.name === 'timeline').argv;
  assert.ok(t({ final: true }).includes('--final'));
  assert.ok(!t({}).includes('--final'));
  assert.ok(!t({ draft: true }).includes('--final'));
});

const rep = 'project=p\ntimeline=T\nitems=1\noffline=0\nmarkers=1 of 1\nhook_check=SKIP\n';
test('the report reads the render queue result, and the notes say what to do', () => {
  const ok = parseReport(`${rep}render_queue=queued\nrender_job=abc\nrender_preset=yt short 1080x1920\nrender_file=/o/export/T\n`);
  assert.deepEqual([ok.renderQueue, ok.renderJob, ok.renderPreset, ok.renderFile], ['queued', 'abc', 'yt short 1080x1920', '/o/export/T']);
  assert.match(renderQueueNote(ok), /queued in Resolve.*"yt short 1080x1920".*\/o\/export\/T.*Deliver.*Render/);
  assert.equal(renderQueueNote(parseReport(`${rep}render_queue=off\n`)), null);
  assert.equal(renderQueueNote(parseReport(rep)), null, 'an older script reports nothing');
  const np = renderQueueNote(parseReport(`${rep}render_queue=no-preset\nrender_preset=yt youtube\n`));
  assert.match(np, /no render preset "yt youtube"/);
  assert.match(np, /check-the-final-mix\.md/);
  assert.match(renderQueueNote(parseReport(`${rep}render_queue=failed\nrender_error=nope\n`)), /not queued.*nope/);
  for (const s of ['queued', 'no-preset', 'failed']) assert.equal(renderQueueNote(parseReport(`${rep}render_queue=${s}\nrender_preset=x\nrender_file=y\n`)).split('\n').length, 1);
});

test('a Resolve with no Fairlight timeline preset of that name gets one plain line', () => {
  const r = parseReport(`${rep}master_preset=absent\nmaster_preset_name=yt master\nmaster_preset_listed=A,B\n`);
  assert.equal(r.masterPreset, 'absent');
  const note = masterPresetNote(r);
  assert.match(note, /"yt master"/);
  assert.match(note, /not a Fairlight timeline preset/);
  assert.match(note, /Limiter/);
  assert.match(note, /resolve\.masterPreset/);
  assert.equal(note.split('\n').length, 1);
});

test('the import output ends with the render line', async () => {
  const spec = { fcpxml: '/x.fcpxml', project: 'p', scriptName: 'yt_import', waitSec: 5, expected: 'T' };
  let mtime = 0;
  const deps = {
    running: () => true, accessible: () => true, click: () => ({ exitCode: null }), sleep: async () => { mtime = 1; }, now: () => 0,
    reportMtime: () => mtime, readReport: () => `${rep}render_queue=queued\nrender_preset=yt youtube\nrender_file=/o/export/T\n`,
  };
  const r = await runResolve(spec, deps);
  assert.equal(r.ok, true);
  assert.match(r.output.split('\n').at(-1), /queued in Resolve/);
});

// yt_import.lua under luajit, against a fake Resolve. render: the spec's job; render: { has: preset names Resolve has, job: id AddRenderJob returns }
function run({ render = null, presets = ['yt short 1080x1920'], job = 'job-1', draftSetOk = true, fairlight = undefined, masterPreset = '' }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rq-'));
  const report = path.join(dir, 'report.txt');
  const fl = fairlight === undefined ? '' : `function proj:GetFairlightPresets() return { ${fairlight.map((n) => JSON.stringify(n)).join(', ')} } end`;
  const fake = `
calls = {}
local function log(s) calls[#calls + 1] = s end
local tl = {}
function tl:GetName() return "T" end
function tl:GetStartFrame() return 0 end
function tl:GetEndFrame() return 90 end
function tl:AddMarker() return true end
function tl:GetTrackCount() return 1 end
function tl:GetItemListInTrack() return {} end
proj = {}
local has = {${presets.map((p) => JSON.stringify(p)).join(',')}}
function proj:GetName() return "my-video" end
function proj:GetMediaPool() return { ImportTimelineFromFile = function() return tl end } end
function proj:SetCurrentTimeline() log("current") return true end
function proj:ApplyFairlightPresetToCurrentTimeline(n) log("apply:" .. n) return false end
${fl}
function proj:LoadRenderPreset(n) for _, p in ipairs(has) do if p == n then log("load:" .. n) return true end end return false end
function proj:SetRenderSettings(s) log("settings:" .. tostring(s.TargetDir) .. "|" .. tostring(s.CustomName) .. "|" .. tostring(s.FormatWidth) .. "x" .. tostring(s.FormatHeight) .. "@" .. tostring(s.FrameRate) .. "|all=" .. tostring(s.SelectAllFrames)) return ${draftSetOk} end
function proj:AddRenderJob() log("add") ${job === null ? 'return ""' : `return "${job}"`} end
function proj:StartRendering() log("START") return true end
local pm = {}
function pm:GetCurrentProject() return proj end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  fs.writeFileSync(path.join(dir, 'next-import.lua'), importFile({ fcpxml: '/x.fcpxml', timelineName: 'T', project: 'my-video', markers: [], report, render, masterPreset }));
  const lua = fs.readFileSync(new URL('../resolve/yt_import.lua', import.meta.url), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), fake + '\n' + lua + '\nio.write(table.concat(calls, ";"))\n');
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(report, 'utf8');
  fs.rmSync(dir, { recursive: true, force: true });
  return { calls: r.stdout.split(';'), kv: Object.fromEntries(text.split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)])) };
}
const job = { preset: 'yt short 1080x1920', targetDir: '/o/export', customName: 'T', width: 1080, height: 1920, fps: 30 };

test('render queue: loads the preset, sets name and folder on the new timeline, adds the job, never starts it', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = run({ render: job });
  assert.deepEqual(calls.filter((c) => /^(current|load|settings|add|START)/.test(c)), ['current', 'load:yt short 1080x1920', 'settings:/o/export|T|1080x1920@30|all=true', 'add']);
  assert.ok(!calls.includes('START'));
  assert.equal(kv.render_queue, 'queued');
  assert.equal(kv.render_job, 'job-1');
  assert.equal(kv.render_preset, 'yt short 1080x1920');
  assert.equal(kv.render_file, '/o/export/T');
  assert.equal(kv.error, undefined);
});

test('render queue: off with no render spec, and nothing is touched', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = run({ render: null });
  assert.equal(kv.render_queue, 'off');
  assert.ok(!calls.some((c) => /^(load|settings|add)/.test(c)));
});

test('render queue: a missing preset is reported, no job is added, the import goes on', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = run({ render: job, presets: [] });
  assert.equal(kv.render_queue, 'no-preset');
  assert.equal(kv.render_preset, 'yt short 1080x1920');
  assert.ok(!calls.includes('add'));
  assert.equal(kv.timeline, 'T');
  assert.equal(kv.error, undefined);
});

test('render queue: refused settings or an empty job id are reported as failed', { skip: !hasLua && 'no luajit' }, () => {
  const a = run({ render: job, draftSetOk: false });
  assert.equal(a.kv.render_queue, 'failed');
  assert.ok(!a.calls.includes('add'));
  const b = run({ render: job, job: null });
  assert.equal(b.kv.render_queue, 'failed');
  assert.equal(b.kv.error, undefined);
});

test('master preset: a name Resolve does not list as a Fairlight preset is absent and the call is not made', { skip: !hasLua && 'no luajit' }, () => {
  const { calls, kv } = run({ masterPreset: 'yt master', fairlight: ['Dialogue', 'Music'] });
  assert.equal(kv.master_preset, 'absent');
  assert.equal(kv.master_preset_listed, 'Dialogue,Music');
  assert.ok(!calls.some((c) => c.startsWith('apply:')));
});

test('master preset: a listed name is applied; a Resolve with no list call still tries the apply', { skip: !hasLua && 'no luajit' }, () => {
  const listed = run({ masterPreset: 'yt master', fairlight: ['yt master'] });
  assert.ok(listed.calls.includes('apply:yt master'));
  assert.equal(listed.kv.master_preset, 'refused');
  const old = run({ masterPreset: 'yt master' });
  assert.ok(old.calls.includes('apply:yt master'));
});
