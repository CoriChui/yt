// yt export check on tiny generated exports (a 64x36 picture and a sine, 4 s, in a .mov). The real ffmpeg runs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { exportCheckFile, lastTimelineFile, readRecord, timelineRecord, writeRecord } from '../lib/records.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const yt = path.join(here, '..', '..', 'yt', 'yt.mjs');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const skip = !hasFfmpeg && 'ffmpeg not installed';

function folder({ recording = false, timeline = true } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-export-')));
  const root = path.join(dir, 'video');
  const out = path.join(dir, 'out');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { output: out } }));
  const config = loadConfig(root).config;
  if (timeline) writeRecord(lastTimelineFile(config), timelineRecord({ timelineName: 'Cut 2026-11-15 10:00', fps: 30, beatFrames: [60, 60], labels: ['Hook', 'Run'], cutHash: 'stamp-1', list: path.join(root, 'cut.json') }));
  if (recording) {
    fs.mkdirSync(path.join(out, 'state'), { recursive: true });
    fs.writeFileSync(path.join(out, 'state', 'recording.json'), JSON.stringify({ recording: true }));
  }
  const exports = path.join(out, 'export');
  /** An export in the export folder: volume on a 440 Hz sine (2.4 reads about -14 LUFS); audio: false for picture only. */
  /** audioSec: an audio stream of its own length (no -shortest), as an AAC export with encoder padding has. */
  const make = (name, { volume = 2.4, audio = true, sec = 4, audioSec = null, codec = 'pcm_s16le', mutes = [] } = {}) => {
    fs.mkdirSync(exports, { recursive: true });
    const f = path.join(exports, name);
    const args = ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=c=0x101020:s=64x36:r=30:d=${sec}`];
    if (audio) {
      const filters = [`volume=${volume}`];
      if (mutes.length) filters.push('asetnsamples=n=48:p=0');
      for (const [start, end] of mutes) filters.push(`volume=0:enable='gte(t,${start})*lt(t,${end})'`);
      args.push('-f', 'lavfi', '-i', `sine=f=440:r=48000:d=${audioSec ?? sec}`, '-af', filters.join(','), '-c:a', codec);
    }
    args.push('-c:v', 'mjpeg', '-threads', '2', ...(audioSec === null ? ['-shortest'] : []), f);
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return f;
  };
  const run = (...args) => spawnSync(process.execPath, [yt, 'export', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  return { dir, root, out, config, exports, make, run, record: () => readRecord(exportCheckFile(config)) };
}

test('an export at about -14 LUFS passes, names the file and the timeline, and writes a passing record', { skip, timeout: 60000 }, () => {
  const v = folder();
  const f = v.make('ep.mov');
  const r = v.run('check', f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok {4}integrated/m);
  assert.match(r.stdout, /^ok {4}dropouts {4}none/m);
  assert.match(r.stdout, /^ok {4}length/m);
  assert.match(r.stdout, /^ok {4}steps/m);
  assert.match(r.stdout.trim().split('\n').at(-1), new RegExp(`^export check: PASS.* for ${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}, timeline "Cut 2026-11-15 10:00"$`));
  const rec = v.record();
  assert.equal(rec.pass, true);
  assert.equal(rec.file, f);
  assert.equal(rec.size, fs.statSync(f).size);
  assert.equal(rec.mtimeMs, fs.statSync(f).mtimeMs);
  assert.equal(rec.cutHash, 'stamp-1');
  assert.equal(rec.timelineName, 'Cut 2026-11-15 10:00');
});

test('an export warns on a 100 ms interior dropout and ignores silent edges', { skip, timeout: 60000 }, () => {
  const v = folder();
  const edges = [[0, 0.15], [3.7, 4]];
  const dropout = v.make('dropout.mov', { mutes: [...edges, [1.2, 1.3]] });
  const r = v.run('check', dropout);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^warn {2}dropouts {4}1 at 0:01\.2 \(100 ms\)$/m);
  const check = v.record().checks.find((c) => c.name === 'dropouts');
  assert.deepEqual(check.dropouts, [{ start: 1.2, end: 1.3, duration: 0.1 }]);
  assert.equal(v.record().pass, true);

  const edgeOnly = v.make('edges.mov', { mutes: edges, audioSec: 3.9 });
  const clean = v.run('check', edgeOnly, '--json');
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.deepEqual(JSON.parse(clean.stdout).checks.find((c) => c.name === 'dropouts'), {
    name: 'dropouts', level: 'ok', dropouts: [],
  });
});

test('a built timeline not yet in Resolve stops the check as pending; a clean import report for it lets it run', { skip, timeout: 60000 }, () => {
  const v = folder();
  const report = path.join(v.out, 'resolve-report.txt');
  writeRecord(lastTimelineFile(v.config), timelineRecord({ timelineName: 'Cut 2026-11-15 10:00', fps: 30, beatFrames: [60, 60], cutHash: 'stamp-1', list: path.join(v.root, 'cut.json'), imported: false, report }));
  const f = v.make('ep.mov');
  const r = v.run('check', f);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /"Cut 2026-11-15 10:00" is not in Resolve yet \(its import is pending\)/);
  assert.equal(v.record(), null);
  fs.writeFileSync(report, 'project=v\ntimeline=Cut 2026-11-15 10:00\nitems=2\n');
  assert.equal(v.run('check', f).status, 0);
});

test('a -10 LUFS export fails integrated, exits 1 and writes a failing record', { skip, timeout: 60000 }, () => {
  const v = folder();
  const r = v.run('check', v.make('loud.mov', { volume: 3.8 }));
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^fail {2}integrated/m);
  assert.match(r.stdout, /^export check: FAIL/m);
  assert.equal(v.record().pass, false);
});

test('a sample at 0 dBFS fails clipping', { skip, timeout: 60000 }, () => {
  const v = folder();
  const r = v.run('check', v.make('clip.mov', { volume: 12 }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^fail {2}clipping/m);
});

test('an export three frames short of the timeline fails on length', { skip, timeout: 60000 }, () => {
  const v = folder();
  const r = v.run('check', v.make('short.mov', { sec: 4 - 3 / 30 }));
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stdout, /^fail {2}length .*\(117 frames\).*\(120 frames\)/m);
});

test('an AAC export whose audio runs about 40 ms past its picture passes on length: the video stream is measured', { skip, timeout: 60000 }, () => {
  const v = folder();
  const f = v.make('padded.mov', { audioSec: 4.04, codec: 'aac' });
  const r = v.run('check', f);
  assert.match(r.stdout, /^ok {4}length {6}4\.00 s \(120 frames\)/m, r.stdout + r.stderr);
});

test('without a file it checks the newest export in the export folder', { skip, timeout: 60000 }, () => {
  const v = folder();
  const old = v.make('a.mov', { volume: 3.8 });
  fs.utimesSync(old, 1000, 1000);
  const f = v.make('b.mov');
  const r = v.run('check');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, new RegExp(`for ${f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')},`));
});

test('--json prints the same data', { skip, timeout: 60000 }, () => {
  const v = folder();
  const r = v.run('check', v.make('j.mov'), '--json');
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.pass, true);
  assert.equal(j.timeline, 'Cut 2026-11-15 10:00');
  assert.deepEqual(j.checks.map((c) => c.name), ['integrated', 'truePeak', 'range', 'loudest3s', 'silence', 'dropouts', 'clipping', 'length', 'steps']);
  assert.equal(j.checks[0].text, undefined);
});

test('refusals: one line each, exit 1, no record', { skip, timeout: 60000 }, () => {
  const cases = [
    [folder({ recording: true }), (v) => [v.make('r.mov')], /OBS is recording/],
    [folder({ timeline: false }), (v) => [v.make('t.mov')], /no built timeline on record .*; run yt build/],
    [folder(), () => [], /no export folder /],
    [folder(), (v) => [v.make('mute.mov', { audio: false })], /no audio track in /],
    [folder(), (v) => [path.join(v.exports, 'gone.mov')], /no such file/],
  ];
  for (const [v, args, re] of cases) {
    const r = v.run('check', ...args(v));
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stderr, re);
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.equal(r.stdout, '');
    assert.equal(v.record(), null);
  }
});

test('usage, and yt export check counts as a heavy command while recording', () => {
  const v = folder({ timeline: false });
  assert.match(v.run().stderr, /usage: yt export check/);
  const heavy = (c) => v.config.guard.heavyCommands.some((p) => new RegExp(p).test(c));
  assert.ok(heavy('yt export check'));
  assert.ok(heavy('yt export check ~/Movies/yt/v/export/a.mov --json'));
});

// ---- a Short: its own timeline record, export folder and check record; the long video's are never read or written

import { listConfig } from '../../core/lib/short.mjs';

/** A video folder with a long timeline of 10 s and a Short "s1" whose timeline is 4 s (60+60 frames at 30 fps). */
function withShort({ shortTimeline = true } = {}) {
  const v = folder();
  writeRecord(lastTimelineFile(v.config), timelineRecord({ timelineName: 'Long 2026-11-15', fps: 30, beatFrames: [150, 150], labels: ['A', 'B'], cutHash: 'long-1', list: path.join(v.root, 'cut.json') }));
  const shortDir = path.join(v.root, 'shorts', 's1');
  fs.mkdirSync(shortDir, { recursive: true });
  fs.writeFileSync(path.join(shortDir, 'cut.json'), '{}');
  const sc = listConfig(v.config, { root: v.root, file: path.join(shortDir, 'cut.json') });
  if (shortTimeline) writeRecord(lastTimelineFile(sc), timelineRecord({ timelineName: 'Short s1 2026-11-29', fps: 30, beatFrames: [60, 60], labels: ['Hook', 'Run'], cutHash: 'short-1', list: path.join(shortDir, 'cut.json') }));
  const exp = path.join(v.out, 'shorts', 's1', 'export');
  const make = (name, o) => {
    const f = v.make(name, o);
    fs.mkdirSync(exp, { recursive: true });
    const to = path.join(exp, name);
    fs.renameSync(f, to);
    return to;
  };
  const shortRecord = () => readRecord(exportCheckFile(sc));
  const runIn = (cwd, ...args) => spawnSync(process.execPath, [yt, 'export', ...args], { cwd, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } });
  return { ...v, sc, shortDir, exp, make, shortRecord, runIn };
}

test('a Short named by its cut list is checked against its own timeline and writes its own record, leaving the long one alone', { skip, timeout: 60000 }, () => {
  const v = withShort();
  const longRec = { pass: true, file: '/x/long.mp4', cutHash: 'long-1' };
  writeRecord(exportCheckFile(v.config), longRec);
  const f = v.make('s1.mov'); // 4 s: the Short's length, not the long video's 10 s
  const r = v.run('check', 'shorts/s1/cut.json', f);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok {4}length {6}4\.00 s \(120 frames\), the same as the timeline "Short s1 2026-11-29"/m);
  assert.match(r.stdout, /timeline "Short s1 2026-11-29"$/m);
  const rec = v.shortRecord();
  assert.equal(rec.pass, true);
  assert.equal(rec.file, f);
  assert.equal(rec.cutHash, 'short-1');
  assert.deepEqual(v.record(), longRec, 'the long export record is untouched');
});

test('a Short is found from the export file path alone, and from the Short folder with no file', { skip, timeout: 60000 }, () => {
  const v = withShort();
  const f = v.make('s1.mov');
  const byPath = v.run('check', f);
  assert.equal(byPath.status, 0, byPath.stdout + byPath.stderr);
  assert.match(byPath.stdout, /timeline "Short s1 2026-11-29"/);
  fs.rmSync(exportCheckFile(v.sc));
  const inFolder = v.runIn(v.shortDir, 'check');
  assert.equal(inFolder.status, 0, inFolder.stdout + inFolder.stderr);
  assert.match(inFolder.stdout, /timeline "Short s1 2026-11-29"/);
  assert.equal(v.shortRecord().pass, true);
});

test('a Short that was never built says so and does not fall back to the long timeline', { skip, timeout: 60000 }, () => {
  const v = withShort({ shortTimeline: false });
  const r = v.run('check', 'shorts/s1/cut.json', v.make('s1.mov'));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /no built timeline on record .*shorts\/s1\/build\/last-timeline\.json/);
  assert.equal(v.record(), null);
});

test('a Short export of the wrong length still fails on length', { skip, timeout: 60000 }, () => {
  const v = withShort();
  const r = v.run('check', 'shorts/s1/cut.json', v.make('s1.mov', { sec: 4 - 3 / 30 }));
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^fail {2}length .*\(117 frames\).*\(120 frames\)/m);
});
