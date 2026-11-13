// The music volume probe (yt cut probe-music): a test timeline whose tone steps 0, -20, 0, -40 dB by volume keyframes,
// in both value forms, that the owner imports into a throwaway Resolve project by hand. Nothing here touches Resolve:
// the FCPXML, the judge and the measurer are tested alone, and the Lua runs under luajit against a fake Resolve.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { expandHome, loadConfig } from '../../core/lib/project.mjs';
import { envelopeExpr } from '../../audio/lib/music-duck.mjs';
import { validateFcpxml } from '../lib/fcpxml-validate.mjs';
import { PROBE, judgeProbe, keyframeValue, measureProbe, probeFcpxml, probePaths, probePoints, probeWindows } from '../lib/probe-music.mjs';
import { probeMeasure, writeProbe } from '../probe-music.mjs';
import { timelineMusic } from '../build-timeline.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaults = loadConfig(null).config;
const dtd = expandHome(defaults.fcpxml.dtd.file);
const canValidate = fs.existsSync(dtd) && spawnSync('xmllint', ['--version']).status === 0;
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const hasLua = spawnSync('luajit', ['-v']).status === 0;
const tmp = (name) => fs.mkdtempSync(path.join(os.tmpdir(), `${name}-`));
const cfg = (base) => ({ ...defaults, paths: { ...defaults.paths, output: path.join(base, 'none', 'output'), outputBase: base } });

test('probe points: a 2 s fade in, steps 0, -20, 0, -40 dB, a 2 s fade out, one clip long', () => {
  const pts = probePoints();
  assert.equal(pts[0].t, 0);
  assert.equal(pts[0].db, PROBE.floorDb);
  assert.deepEqual(pts.find((p) => p.t === PROBE.fadeSec), { t: PROBE.fadeSec, db: 0 });
  assert.equal(pts[pts.length - 1].t, PROBE.clipSec);
  assert.equal(pts[pts.length - 1].db, PROBE.floorDb);
  assert.deepEqual(PROBE.steps.map((s) => s.db), [0, -20, 0, -40]);
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].t > pts[i - 1].t, 'points in order');
});

test('keyframe values: dB as text, or the linear gain factor', () => {
  assert.equal(keyframeValue(-20, 'db'), '-20dB');
  assert.equal(keyframeValue(0, 'db'), '0dB');
  assert.equal(keyframeValue(-12.345, 'db'), '-12.35dB');
  assert.equal(keyframeValue(-20, 'linear'), '0.1');
  assert.equal(keyframeValue(0, 'linear'), '1');
  assert.equal(keyframeValue(-60, 'linear'), '0.001');
});

test('probe FCPXML: two tone clips on lane -1, the first keyed in dB, the second in linear factors, times in the clip\'s own time', () => {
  const xml = probeFcpxml({ toneFile: '/Users/u/Movies/yt/probe-music/tone.wav', fps: 60 });
  const clips = [...xml.matchAll(/<asset-clip ref="r2" lane="-1" name="([^"]+)" offset="([^"]+)" start="([^"]+)" duration="([^"]+)" audioRole="music">/g)].map((m) => m.slice(1));
  assert.deepEqual(clips, [
    ['Probe dB', '0s', '600/60s', '1200/60s'],
    ['Probe linear', '1200/60s', '600/60s', '1200/60s'],
  ]);
  const [a, b] = xml.split('name="Probe linear"');
  const keysA = [...a.matchAll(/<keyframe time="(\d+)\/60s" value="([^"]+)" curve="linear"\/>/g)];
  const keysB = [...b.matchAll(/<keyframe time="(\d+)\/60s" value="([^"]+)" curve="linear"\/>/g)];
  assert.equal(keysA.length, probePoints().length);
  assert.equal(keysB.length, probePoints().length);
  // the clip's own time starts at its in-point (600 frames into the tone)
  assert.deepEqual(keysA.map((m) => Number(m[1]) - 600), probePoints().map((p) => Math.round(p.t * 60)));
  assert.deepEqual(keysA.map((m) => m[2]), probePoints().map((p) => keyframeValue(p.db, 'db')));
  assert.deepEqual(keysB.map((m) => m[2]), probePoints().map((p) => keyframeValue(p.db, 'linear')));
  assert.match(xml, /<sequence format="r1" duration="2400\/60s"/);
});

test('probe FCPXML passes the DTD check', { skip: !canValidate && 'no DTD or xmllint (run ./install)' }, () => {
  const dir = tmp('probe-dtd');
  const f = path.join(dir, 'probe.fcpxml');
  fs.writeFileSync(f, probeFcpxml({ toneFile: path.join(dir, 'tone.wav'), fps: 60 }));
  assert.deepEqual(validateFcpxml(f, { dtd }).errors, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('judgeProbe: levels within 1 dB of 0, -20, 0, -40 pass and say the form; anything else fails naming the step', () => {
  const good = judgeProbe({ db: [0.2, -19.4, -0.3, -40.8], linear: [0, 0, 0, 0] });
  assert.equal(good.pass, true);
  assert.equal(good.valueForm, 'db');
  assert.deepEqual(good.steps.map((s) => [s.expectDb, s.ok]), [[0, true], [-20, true], [0, true], [-40, true]]);
  const lin = judgeProbe({ db: [0, 0, 0, 0], linear: [0, -20.5, 0.4, -39.2] });
  assert.equal(lin.pass, true);
  assert.equal(lin.valueForm, 'linear');
  // both read: dB is the form we prefer
  assert.equal(judgeProbe({ db: [0, -20, 0, -40], linear: [0, -20, 0, -40] }).valueForm, 'db');
  const bad = judgeProbe({ db: [0, -20, 0, -37.5], linear: [0, 0, 0, 0] });
  assert.equal(bad.pass, false);
  assert.equal(bad.valueForm, null);
  assert.equal(bad.steps[3].ok, false);
  assert.ok(bad.problems.some((p) => /dB clip, step 4 \(-40 dB\): got -37\.5 dB/.test(p)), bad.problems.join('\n'));
  assert.ok(bad.problems.some((p) => /linear clip, step 2 \(-20 dB\): got 0(\.0)? dB/.test(p)), bad.problems.join('\n'));
  // silence (a clip Resolve dropped) is a failure, not a crash
  assert.equal(judgeProbe({ db: [-999, -999, -999, -999], linear: [-999, -999, -999, -999] }).pass, false);
});

test('judgeProbe judges each step against step 1 and reports the steady offset, so pan law or a track level does not fail it', () => {
  const j = judgeProbe({ db: [-3.1, -23.0, -2.9, -43.2], linear: [-3, -3, -3, -3] });
  assert.equal(j.pass, true, j.problems.join('\n'));
  assert.equal(j.valueForm, 'db');
  assert.equal(j.offsetDb, -3.1);
  assert.deepEqual(j.steps.map((s) => s.gotDb), [0, -19.9, 0.2, -40.1]);
  // an offset too big to be a level setting fails at step 1, named
  const far = judgeProbe({ db: [-30, -50, -30, -70], linear: [-30, -50, -30, -70] });
  assert.equal(far.pass, false);
  assert.ok(far.problems.some((p) => /dB clip, step 1 \(0 dB\): the tone is 30 dB off/.test(p)), far.problems.join('\n'));
});

test('judgeProbe: usable only when the steps pass and the fade is straight in dB', () => {
  const steps = { db: [-3, -23, -3, -43], linear: [0, 0, 0, 0] };
  // the fade's middle, against the same steady offset
  assert.equal(judgeProbe({ ...steps, ramp: { db: -33, linear: -3 } }).usable, true);
  const bent = judgeProbe({ ...steps, ramp: { db: -9, linear: -3 } });
  assert.equal(bent.pass, true);
  assert.equal(bent.ramp.linearInDb, false);
  assert.equal(bent.usable, false);
  assert.equal(judgeProbe(steps).usable, false, 'no fade measured: not usable');
  assert.equal(judgeProbe({ db: [0, 0, 0, 0], linear: [0, 0, 0, 0], ramp: { db: -30, linear: -30 } }).usable, false);
});

test('probe windows: inside each step, half a second clear of its edges, the second clip one clip later', () => {
  const w = probeWindows();
  assert.equal(w.length, 8);
  assert.deepEqual(w.slice(0, 4).map((x) => [x.form, x.from, x.to, x.expectDb]), PROBE.steps.map((s) => ['db', s.from + 0.5, s.to - 0.5, s.db]));
  assert.deepEqual(w.slice(4).map((x) => [x.form, x.from]), PROBE.steps.map((s) => ['linear', s.from + 0.5 + PROBE.clipSec]));
});

/** A stand-in for Resolve's render: the tone with the probe's curve on each clip (or flat where `flat` says). */
function fakeRender(dir, tone, { flat = [] } = {}) {
  const pts = [];
  for (const [k, form] of ['db', 'linear'].entries()) {
    const seg = flat.includes(form) ? [{ t: 0, db: 0 }, { t: PROBE.clipSec, db: 0 }] : probePoints();
    for (const p of seg) pts.push({ t: p.t + k * PROBE.clipSec + (k && p.t === 0 ? 1e-4 : 0), db: p.db });
  }
  const out = path.join(dir, `render-${flat.join('-') || 'keys'}.wav`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-ss', String(PROBE.inSec), '-t', String(2 * PROBE.clipSec), '-i', tone, '-af', `volume=eval=frame:volume='${envelopeExpr(pts, 0)}'`, '-c:a', 'pcm_s24le', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return out;
}

test('measureProbe reads the steps off a render: keys heard pass, a clip whose keys were ignored fails', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = tmp('probe-measure');
  const config = cfg(dir);
  const made = writeProbe({ config, dtd: canValidate ? dtd : null });
  const both = measureProbe(fakeRender(dir, made.tone), made.refDb);
  assert.equal(both.db.length, 4);
  const j = judgeProbe(both);
  assert.equal(j.pass, true, j.problems.join('\n'));
  assert.equal(j.valueForm, 'db');
  // the fade's middle tells whether ramps are straight in dB, as the preview plays them
  assert.ok(Math.abs(j.ramp.gotDb - j.ramp.expectDb) < 3, `ramp ${j.ramp.gotDb}`);
  assert.equal(j.ramp.linearInDb, true);
  const dbIgnored = judgeProbe(measureProbe(fakeRender(dir, made.tone, { flat: ['db'] }), made.refDb));
  assert.equal(dbIgnored.valueForm, 'linear');
  const none = judgeProbe(measureProbe(fakeRender(dir, made.tone, { flat: ['db', 'linear'] }), made.refDb));
  assert.equal(none.pass, false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('writeProbe: the tone, the FCPXML and the waiting task go under the output base; nothing runs', { skip: (!hasFfmpeg || !canValidate) && 'no ffmpeg or DTD' }, () => {
  const dir = tmp('probe-write');
  const made = writeProbe({ config: cfg(dir), dtd });
  assert.equal(made.dir, path.join(dir, 'probe-music'));
  for (const f of [made.tone, made.fcpxml, made.taskFile]) assert.ok(fs.existsSync(f), f);
  assert.equal(made.taskFile, path.join(dir, 'next-probe-music.lua'));
  const task = fs.readFileSync(made.taskFile, 'utf8');
  assert.doesNotMatch(task, /local spec = SPEC/);
  assert.match(task, /project = "yt music probe"/);
  assert.equal(made.render, path.join(made.dir, 'render', 'probe-render.wav'));
  // the tone: 48 kHz stereo, long enough for both clips from their in-point
  const p = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=sample_rate,channels:format=duration', '-of', 'json', made.tone], { encoding: 'utf8' });
  const j = JSON.parse(p.stdout);
  assert.equal(j.streams[0].sample_rate, '48000');
  assert.equal(j.streams[0].channels, 2);
  assert.ok(Number(j.format.duration) >= PROBE.inSec + 2 * PROBE.clipSec);
  // an old report is cleared, so --measure never reads last time's render
  fs.writeFileSync(made.report, 'render=/old.wav\n');
  fs.writeFileSync(made.result, JSON.stringify({ pass: true, usable: true }));
  writeProbe({ config: cfg(dir), dtd });
  assert.equal(fs.existsSync(made.report), false);
  // and so is an old result: a new probe is judged again before the build trusts it
  assert.equal(fs.existsSync(made.result), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('writeProbe refuses while OBS records and writes nothing', () => {
  const dir = tmp('probe-rec');
  fs.mkdirSync(path.join(dir, 'some-video', 'state'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'some-video', 'state', 'recording.json'), JSON.stringify({ recording: true }));
  assert.throws(() => writeProbe({ config: cfg(dir), dtd }), /OBS is recording/);
  assert.equal(fs.existsSync(path.join(dir, 'next-probe-music.lua')), false);
  assert.equal(fs.existsSync(path.join(dir, 'probe-music')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the guard counts yt cut probe-music as a heavy command', () => {
  const heavy = (c) => defaults.guard.heavyCommands.some((p) => new RegExp(p).test(c));
  assert.ok(heavy('yt cut probe-music'));
  assert.ok(heavy('yt cut probe-music --measure /x/a.wav'));
  assert.ok(!heavy('yt cut lint'));
});

test('probeMeasure: no report yet, a Resolve error and a failed render each say what to do; a good render passes and is recorded', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = tmp('probe-read');
  const config = cfg(dir);
  const made = writeProbe({ config, dtd: canValidate ? dtd : null });
  let r = probeMeasure({ config });
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /has not run in Resolve yet/);
  fs.writeFileSync(made.report, 'error=Resolve has "x" open, but the probe needs "yt music probe".\ndone=yes\n');
  r = probeMeasure({ config });
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /Resolve said: Resolve has "x" open/);
  fs.writeFileSync(made.report, 'version=20.2.2\nproject=yt music probe\ntimeline=yt music probe\nrender_error=no render format with the extension wav\ndone=yes\n');
  r = probeMeasure({ config });
  assert.equal(r.ok, false);
  assert.match(r.lines.join('\n'), /yt cut probe-music --measure <the exported wav>/);
  const render = fakeRender(dir, made.tone);
  fs.writeFileSync(made.report, `version=20.2.2\nproject=yt music probe\ntimeline=yt music probe\nrender=${render}\ndone=yes\n`);
  r = probeMeasure({ config });
  assert.equal(r.ok, true, r.lines.join('\n'));
  assert.match(r.lines.join('\n'), /PASS/);
  assert.match(r.lines.join('\n'), /resolveVolume.*keyframes/);
  const saved = JSON.parse(fs.readFileSync(path.join(made.dir, 'result.json'), 'utf8'));
  assert.equal(saved.pass, true);
  assert.equal(saved.usable, true);
  assert.equal(saved.valueForm, 'db');
  assert.equal(saved.resolveVersion, '20.2.2');
  // a hand export, named on the command line, works without a report
  fs.rmSync(made.report);
  assert.equal(probeMeasure({ config, wav: render }).ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the build uses keyframes only with a usable probe on record; otherwise baked files and one line saying so', { skip: !hasFfmpeg && 'no ffmpeg' }, () => {
  const dir = tmp('probe-switch');
  const tone = path.join(dir, 'track.wav');
  assert.equal(spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=30:sample_rate=48000', '-ac', '2', '-y', tone]).status, 0);
  const cut = { fps: 60, media: { T: tone }, music: [{ src: 'T', from: 1, to: 2, gain: -6, fadeIn: 0.5, fadeOut: 1, inSec: 3, underVoice: false }] };
  const beatSec = [4, 6];
  const base = cfg(dir);
  const withMusic = (music) => ({ ...base, audio: { ...base.audio, music: { ...base.audio.music, library: path.join(dir, 'lib'), ...music } } });
  const out = path.join(dir, 'out');
  const isBaked = (r) => {
    assert.equal(r.mode, 'baked');
    assert.equal(r.clips.length, 1);
    assert.equal(path.dirname(r.clips[0].file), path.join(out, 'build', 'music'));
    assert.equal(r.clips[0].points, undefined);
  };
  const baked = timelineMusic({ cut, beatSec, config: withMusic({}), speech: [], out });
  isBaked(baked);
  assert.equal(baked.clips[0].name, 'Music 1-2 track');
  assert.deepEqual(baked.notes, []);
  const kcfg = withMusic({ resolveVolume: 'keyframes', keyframeForm: 'linear' });
  const FALLBACK = 'music: keyframes asked for, but no passing Resolve probe on record; using baked files. Run yt cut probe-music.';
  const result = probePaths(kcfg).result;
  // no probe, a failed probe, a probe whose fade was not straight in dB, and an old result without the flag: baked, one line
  for (const rec of [null, { pass: false, usable: false, valueForm: null }, { pass: true, usable: false, valueForm: 'linear' }, { pass: true, valueForm: 'linear' }]) {
    fs.rmSync(result, { force: true });
    if (rec) {
      fs.mkdirSync(path.dirname(result), { recursive: true });
      fs.writeFileSync(result, JSON.stringify(rec));
    }
    const r = timelineMusic({ cut, beatSec, config: kcfg, speech: [], out });
    isBaked(r);
    assert.deepEqual(r.notes, [FALLBACK], JSON.stringify(rec));
  }
  // a usable probe: the ready track with keyframes in the probe's form
  fs.writeFileSync(result, JSON.stringify({ pass: true, usable: true, valueForm: 'linear', resolveVersion: '20.2.2' }));
  const keyed = timelineMusic({ cut, beatSec, config: kcfg, speech: [], out });
  assert.equal(keyed.mode, 'keyframes');
  assert.equal(keyed.clips[0].file, tone);
  assert.equal(keyed.clips[0].inFrame, 180);
  assert.equal(keyed.clips[0].points[0].value, '0.001');
  assert.deepEqual(keyed.notes, []);
  // the probe's form wins over a setting that names the other one, and the mismatch is named
  fs.writeFileSync(result, JSON.stringify({ pass: true, usable: true, valueForm: 'db', resolveVersion: '20.2.2' }));
  const other = timelineMusic({ cut, beatSec, config: kcfg, speech: [], out });
  assert.equal(other.clips[0].points[0].value, '-60dB');
  assert.match(other.notes.join('\n'), /keyframeForm is "linear", but the probe passed with "db"/);
  assert.deepEqual(timelineMusic({ cut: { ...cut, music: [] }, beatSec, config: kcfg, speech: [], out }).clips, []);
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---- the Lua side, under luajit against a fake Resolve ----

function fakeResolve(open, log, formats = '{ QuickTime = "mov", Wave = "wav" }') {
  return `
local function note(s) local f = io.open(${JSON.stringify(log)}, "a") f:write(s .. "\\n") f:close() end
local tl = {}
function tl:GetName() return "yt music probe" end
function tl:GetStartFrame() return 0 end
function tl:GetEndFrame() return 2400 end
function tl:GetTrackCount() return 1 end
function tl:GetItemListInTrack() return {} end
function tl:AddMarker() return true end
local p = {}
function p:GetName() return ${JSON.stringify(open)} end
function p:GetMediaPool() return { ImportTimelineFromFile = function(_, f) note("import " .. f) return tl end } end
function p:SetCurrentTimeline() note("set timeline") return true end
function p:GetRenderFormats() return ${formats} end
function p:GetRenderCodecs(f) note("codecs " .. f) return { ["Linear PCM"] = "LinearPCM" } end
function p:SetCurrentRenderFormatAndCodec(f, c) note("format " .. f .. " " .. c) return true end
function p:SetRenderSettings(s) note("settings " .. tostring(s.TargetDir) .. " " .. tostring(s.CustomName) .. " video=" .. tostring(s.ExportVideo) .. " audio=" .. tostring(s.ExportAudio)) return true end
function p:AddRenderJob() note("add job") return "job-1" end
function p:StartRendering(j) note("render " .. tostring(j)) return true end
function p:IsRenderingInProgress() return false end
function p:GetRenderJobStatus() return { JobStatus = "Complete", CompletionPercentage = 100 } end
function p:DeleteRenderJob(j) note("delete job " .. j) return true end
local pm = {}
function pm:GetCurrentProject() return p end
function pm:SaveProject() note("save") return true end
function pm:LoadProject(n) note("load " .. n) end
function pm:CreateProject(n) note("create " .. n) end
resolve = { GetProjectManager = function() return pm end, GetVersionString = function() return "20.2.2" end }
`;
}

function runImport(base, open, formats) {
  const log = path.join(base, 'calls.txt');
  const importReport = path.join(base, 'import-report.txt');
  fs.writeFileSync(path.join(base, 'next-import.lua'), `return { project = "my-video", fcpxml = "/video.fcpxml", timelineName = "T", report = ${JSON.stringify(importReport)}, markers = {}, musicFiles = {} }`);
  const lua = fs.readFileSync(path.join(here, '..', 'resolve', 'yt_import.lua'), 'utf8').replace('__NEXT_IMPORT__', path.join(base, 'next-import.lua'));
  fs.writeFileSync(path.join(base, 'run.lua'), fakeResolve(open, log, formats) + '\n' + lua);
  const r = spawnSync('luajit', [path.join(base, 'run.lua')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return { calls: fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '', importReport: fs.existsSync(importReport) ? fs.readFileSync(importReport, 'utf8') : '' };
}

test('the probe never runs on its own: with a video project open the task waits and the import goes ahead', { skip: (!hasLua || !hasFfmpeg || !canValidate) && 'no luajit, ffmpeg or DTD' }, () => {
  const dir = tmp('probe-lua-wait');
  const made = writeProbe({ config: cfg(dir), dtd });
  const r = runImport(dir, 'my-video');
  assert.ok(fs.existsSync(made.taskFile), 'the probe still waits');
  assert.match(r.calls, /import \/video\.fcpxml/);
  assert.doesNotMatch(r.calls, /render|add job|load|create/);
  assert.equal(fs.existsSync(made.report), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('in the probe project the probe imports its timeline, renders its sound, reports, and is used up', { skip: (!hasLua || !hasFfmpeg || !canValidate) && 'no luajit, ffmpeg or DTD' }, () => {
  const dir = tmp('probe-lua-run');
  const made = writeProbe({ config: cfg(dir), dtd });
  const r = runImport(dir, 'yt music probe');
  assert.equal(fs.existsSync(made.taskFile), false, 'the task is used up');
  assert.match(r.calls, new RegExp(`import ${made.fcpxml.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`));
  assert.match(r.calls, /format Wave LinearPCM/);
  assert.match(r.calls, new RegExp(`settings ${path.dirname(made.render).replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} probe-render video=false audio=true`));
  assert.match(r.calls, /render job-1/);
  assert.doesNotMatch(r.calls, /\/video\.fcpxml|load|create/);
  assert.equal(r.importReport, '', 'the video import did not run');
  const report = fs.readFileSync(made.report, 'utf8');
  assert.match(report, /^version=20\.2\.2$/m);
  assert.match(report, new RegExp(`^render=${made.render.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`, 'm'));
  assert.match(report, /^done=yes$/m);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the probe picks the render format by name (Wave) first, then by its extension (wav)', { skip: (!hasLua || !hasFfmpeg || !canValidate) && 'no luajit, ffmpeg or DTD' }, () => {
  for (const [formats, want] of [['{ Broadcast = "wav", Wave = "wav", QuickTime = "mov" }', 'Wave'], ['{ Audio = "wav", QuickTime = "mov" }', 'Audio']]) {
    const dir = tmp('probe-lua-format');
    writeProbe({ config: cfg(dir), dtd });
    const r = runImport(dir, 'yt music probe', formats);
    assert.match(r.calls, new RegExp(`format ${want} LinearPCM`));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
