// The terminal-neutral LUT (06 devices, D8): the maths, the .cube, where it is installed (a fake home only), the cut
// list's terminals, the hand-off, and the import script setting it on the terminal clips of a fake Resolve.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { LUT_NAME, installLut, lutFilesOf, mapRgb, neutralTerminalsCube, resolveLutDirs } from '../lib/lut.mjs';
import { readCut } from '../lib/cut.mjs';
import { importFile } from '../lib/resolve.mjs';
import { lutNote, parseReport } from '../lib/resolve-click.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const hasLua = spawnSync('luajit', ['-v']).status === 0;
const near = (got, want, d, what) => got.forEach((v, i) => assert.ok(Math.abs(v - want[i]) <= d, `${what}: ${got.map((x) => x.toFixed(1))} vs ${want}`));

test('the LUT turns the navy terminal grey into the 06 neutral and leaves real colours alone', () => {
  near(mapRgb([30, 30, 46]), [26, 26, 26], 1, '#1e1e2e');
  for (const c of [[0, 0, 255], [0, 204, 102], [255, 59, 48], [255, 255, 255], [0, 0, 0], [16, 16, 16], [26, 26, 26], [58, 214, 255], [40, 80, 200]]) near(mapRgb(c), c, 0.5, String(c));
});

test('the .cube has the title, the size and 33^3 rows, red changing fastest', () => {
  const rows = neutralTerminalsCube().trim().split('\n');
  assert.equal(rows[0], 'TITLE "06 neutral terminals"');
  assert.equal(rows[1], 'LUT_3D_SIZE 33');
  assert.equal(rows.length, 2 + 33 ** 3);
  assert.equal(rows[2], '0.000000 0.000000 0.000000');
  assert.equal(rows[3], '0.031250 0.000000 0.000000', 'the second row moves red');
  assert.equal(rows.at(-1), '1.000000 1.000000 1.000000');
});

test('install writes the LUT into the Resolve build\'s own LUT folder, under the home it is given', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lut-home-'));
  const dl = installLut({ home });
  assert.deepEqual(dl, { file: path.join(resolveLutDirs(home).download, LUT_NAME), kept: false });
  const store = installLut({ home, appStore: true });
  assert.deepEqual(store, { file: path.join(resolveLutDirs(home).appStore, LUT_NAME), kept: false });
  assert.ok(store.file.startsWith(home) && dl.file.startsWith(home));
  assert.equal(fs.readFileSync(dl.file, 'utf8'), neutralTerminalsCube());
  // the same file again is fine; a file the owner changed is kept as it is
  assert.deepEqual(installLut({ home }), dl);
  fs.writeFileSync(dl.file, 'TITLE "mine"\n');
  assert.deepEqual(installLut({ home }), { file: dl.file, kept: true });
  assert.equal(fs.readFileSync(dl.file, 'utf8'), 'TITLE "mine"\n');
});

const raw = (extra = {}) => ({
  fps: 30, width: 1920, height: 1080, media: { A: '/m/term.mp4', B: '/m/game.mp4' },
  beats: [{ label: 'a', src: 'A', in: 0, dur: 1 }, { label: 'b', src: 'B', in: 0, dur: 1 }, { label: 'c', placeholder: 1 }],
  ...extra,
});

test('the cut list names its terminal recordings, and only their clip beats are marked', () => {
  const cut = readCut(raw({ terminals: ['A'] }));
  assert.deepEqual(cut.terminals, ['A']);
  assert.deepEqual(cut.beats.map((b) => b.terminal ?? false), [true, false, false]);
  assert.equal(readCut(raw()).beats.some((b) => 'terminal' in b), false, 'no terminals, no mark: an old cut list reads as before');
  assert.throws(() => readCut(raw({ terminals: ['Z'] })), /terminals "Z" is not in media/);
  assert.throws(() => readCut(raw({ terminals: 'A' })), /terminals is a list of media keys/);
  const schema = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'schema', 'cut.schema.json'), 'utf8'));
  assert.equal(schema.properties.terminals.type, 'array');
});

test('the LUT files are the names the terminal beats play after the build swapped their media', () => {
  const cut = { media: { A: '/m/term.mp4', 'speed-0': '/o/retimed/term-x2.mp4', B: '/m/game.mp4', 'focus-3': '/o/focus/f3.mp4' }, beats: [
    { kind: 'clip', src: 'speed-0', terminal: true }, { kind: 'clip', src: 'B' }, { kind: 'clip', src: 'A', terminal: true }, { kind: 'clip', src: 'focus-3', terminal: true }, { kind: 'clip', src: 'A', terminal: true },
  ] };
  assert.deepEqual(lutFilesOf(cut), ['term-x2.mp4', 'term.mp4', 'f3.mp4']);
});

test('the hand-off carries the LUT and its files, and is empty without them', () => {
  const on = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt', lut: LUT_NAME, lutFiles: ['term.mp4'] });
  assert.match(on, /lut = "yt\/06-neutral-terminals\.cube",/);
  assert.match(on, /lutFiles = \{ "term\.mp4" \},/);
  const off = importFile({ fcpxml: '/x.fcpxml', timelineName: 't', markers: [], report: '/r.txt' });
  assert.match(off, /lut = "",/);
  assert.match(off, /lutFiles = \{ \},/);
});

/** Runs yt_import.lua on a fake Resolve with video items { file, graph } (graph: false for a Resolve without node graphs, 'refuse' to refuse). */
function runImport({ lut = '', lutFiles = [], items }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lut-import-'));
  const report = path.join(dir, 'report.txt');
  fs.writeFileSync(path.join(dir, 'next-import.lua'), importFile({ fcpxml: '/v.fcpxml', timelineName: 'T', project: 'v', markers: [], report, lut, lutFiles }));
  const item = (it) => `{ file = ${JSON.stringify(it.file)}, GetMediaPoolItem = function() return { GetClipProperty = function(_, k) if k == "File Name" then return ${JSON.stringify(it.file)} end return "/m/" .. ${JSON.stringify(it.file)} end } end${it.graph === false ? ', SetLUT = function(self, n, p) calls[#calls + 1] = self.file .. "@" .. n .. ":" .. p return true end' : `, GetNodeGraph = function(self) return { SetLUT = function(_, n, p) ${it.graph === 'refuse' ? 'return false' : 'calls[#calls + 1] = self.file .. "@" .. n .. ":" .. p return true'} end } end`} }`;
  const fake = `
calls = {}
local video = { ${items.map(item).join(', ')} }
local realType = type
type = function(x) if realType(x) == "table" and x.GetMediaPoolItem then return "userdata" end return realType(x) end
local tl = {}
function tl:GetName() return "T" end
function tl:GetStartFrame() return 0 end
function tl:GetEndFrame() return 100 end
function tl:GetTrackCount(kind) if kind == "video" then return 1 end return 0 end
function tl:GetItemListInTrack(kind, i) if kind == "video" and i == 1 then return video end return {} end
function tl:AddMarker() return true end
local p = {}
function p:GetName() return "v" end
function p:GetMediaPool() return { ImportTimelineFromFile = function() return tl end } end
function p:SetCurrentTimeline() return true end
function p:RefreshLUTList() refreshed = true return true end
local pm = {}
function pm:GetCurrentProject() return p end
function pm:SaveProject() return true end
resolve = { GetProjectManager = function() return pm end }
`;
  const lua = fs.readFileSync(path.join(here, '..', 'resolve', 'yt_import.lua'), 'utf8').replace('__NEXT_IMPORT__', path.join(dir, 'next-import.lua'));
  fs.writeFileSync(path.join(dir, 'run.lua'), `${fake}\n${lua}\nlocal f = io.open(${JSON.stringify(path.join(dir, 'calls.txt'))}, "w") f:write(table.concat(calls, "\\n")) f:close()`);
  const r = spawnSync('luajit', [path.join(dir, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const text = fs.readFileSync(report, 'utf8');
  assert.doesNotMatch(text, /^error=/m, text);
  return { text, report: parseReport(text), calls: fs.readFileSync(path.join(dir, 'calls.txt'), 'utf8').split('\n').filter(Boolean) };
}

test('the import sets the LUT on the terminal clips only, on node graphs or on the item, and counts what it set', { skip: !hasLua && 'no luajit' }, () => {
  const items = [{ file: 'term.mp4' }, { file: 'game.mp4' }, { file: 'term-x2.mp4', graph: false }];
  const r = runImport({ lut: LUT_NAME, lutFiles: ['term.mp4', 'term-x2.mp4'], items });
  assert.deepEqual(r.calls, [`term.mp4@1:${LUT_NAME}`, `term-x2.mp4@1:${LUT_NAME}`]);
  assert.match(r.text, /^lut=yt\/06-neutral-terminals\.cube$/m);
  assert.match(r.text, /^lut_graded=2 of 2$/m);
  assert.equal(lutNote(r.report), null);
  // a refusal is counted, and yt build says so
  const refused = runImport({ lut: LUT_NAME, lutFiles: ['term.mp4'], items: [{ file: 'term.mp4', graph: 'refuse' }] });
  assert.match(refused.text, /^lut_graded=0 of 1$/m);
  assert.equal(lutNote(refused.report), `LUT: Resolve set ${LUT_NAME} on 0 of 1 terminal clips; set it by hand on the Color page (docs/how-to/import-into-resolve.md)`);
});

test('the LUT on with no terminal recordings grades nothing, and off makes no LUT call at all', { skip: !hasLua && 'no luajit' }, () => {
  const none = runImport({ lut: LUT_NAME, lutFiles: [], items: [{ file: 'term.mp4' }] });
  assert.deepEqual(none.calls, []);
  assert.match(none.text, /^lut_graded=0 of 0$/m);
  assert.equal(lutNote(none.report), null);
  const off = runImport({ items: [{ file: 'term.mp4' }] });
  assert.deepEqual(off.calls, []);
  assert.match(off.text, /^lut=off$/m);
  assert.equal(lutNote(off.report), null);
});

test('install-resolve writes the LUT only when resolve.lut.terminals is on', async () => {
  const { installMenuScript } = await import('../lib/resolve-task.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lut-install-'));
  const config = (on) => ({ paths: { outputBase: path.join(home, 'Movies', 'yt') }, resolve: { scriptName: 'yt_import', lut: { terminals: on } } });
  const off = installMenuScript(config(false), home);
  assert.equal(off.lut, null);
  assert.equal(fs.existsSync(path.join(resolveLutDirs(home).download, LUT_NAME)), false);
  const on = installMenuScript(config(true), home);
  assert.equal(on.lut, path.join(resolveLutDirs(home).download, LUT_NAME));
  assert.equal(on.lutKept, false);
  assert.ok(fs.existsSync(on.lut));
  fs.writeFileSync(on.lut, 'TITLE "mine"\n');
  assert.equal(installMenuScript(config(true), home).lutKept, true);
});

test('the timeline hand-off names the LUT when it is on, from the config switch', async () => {
  const { lutHandoff } = await import('../build-timeline.mjs');
  const cut = { media: { A: '/m/term.mp4', B: '/m/game.mp4' }, beats: [{ kind: 'clip', src: 'A', terminal: true }, { kind: 'clip', src: 'B' }] };
  assert.deepEqual(lutHandoff(cut, { resolve: { lut: { terminals: true } } }), { lut: LUT_NAME, lutFiles: ['term.mp4'] });
  assert.deepEqual(lutHandoff(cut, { resolve: {} }), { lut: '', lutFiles: [] });
  assert.deepEqual(lutHandoff(cut, { resolve: { lut: { terminals: false } } }), { lut: '', lutFiles: [] });
});
