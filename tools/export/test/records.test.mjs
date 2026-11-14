// The records the export check works from: the timeline a build made (last-timeline.json) and the config keys
// that place the export folder and name the master preset. Tiny fixtures only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { expandHome, loadConfig } from '../../core/lib/project.mjs';
import { runTimeline } from '../../roughcut/build-timeline.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { exportCheckFile, exportDir, exportRecordProblem, lastTimelineFile, readRecord, timelineRecord, writeRecord } from '../lib/records.mjs';

const { config: defaults } = loadConfig(null);

test('the defaults hold the export folder and the master preset, each with a why', () => {
  assert.equal(defaults.export.dir, 'export');
  assert.match(defaults.export.why.dir, /\S/);
  assert.equal(defaults.resolve.masterPreset, 'yt master');
  assert.match(defaults.resolve.why.masterPreset, /\S/);
});

test('exportDir: relative to the output folder, an absolute path as it is, ~ expanded', () => {
  const config = { paths: { output: '/m/yt/v' }, export: { dir: 'export' } };
  assert.equal(exportDir(config), '/m/yt/v/export');
  assert.equal(exportDir({ ...config, export: { dir: '/elsewhere/out' } }), '/elsewhere/out');
  assert.equal(exportDir({ ...config, export: { dir: '~/x' } }), path.join(os.homedir(), 'x'));
  assert.equal(lastTimelineFile(config), '/m/yt/v/build/last-timeline.json');
  assert.equal(exportCheckFile(config), '/m/yt/v/build/export-check.json');
});

test('timelineRecord: whole-frame beats laid end to end, the length in frames and seconds', () => {
  const r = timelineRecord({ timelineName: 'Cut 2026-11-15 10:00', fps: 30, beatFrames: [60, 90], labels: ['Hook', 'Run'], cutHash: 'abc', list: '/v/cut.json', now: new Date('2026-11-15T10:00:00Z') });
  assert.equal(r.frames, 150);
  assert.equal(r.totalSec, 5);
  assert.deepEqual(r.beats, [{ n: 1, label: 'Hook', start: 0, end: 2 }, { n: 2, label: 'Run', start: 2, end: 5 }]);
  assert.equal(r.cutHash, 'abc');
  assert.equal(r.timelineName, 'Cut 2026-11-15 10:00');
  assert.equal(r.builtAt, '2026-11-15T10:00:00.000Z');
});

test('readRecord: null when missing, the object when there, a plain error naming the file when broken', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-rec-'));
  const f = path.join(dir, 'build', 'x.json');
  assert.equal(readRecord(f), null);
  writeRecord(f, { a: 1 });
  assert.deepEqual(readRecord(f), { a: 1 });
  fs.writeFileSync(f, '{nope');
  assert.throws(() => readRecord(f), new RegExp(f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('exportRecordProblem: each stale or failing record is one problem ending in the command; a fresh pass is none', () => {
  const rec = { file: '/e/ep.mov', size: 10, mtimeMs: 5, cutHash: 'c1', pass: true };
  const stat = { size: 10, mtimeMs: 5 };
  const fresh = { record: rec, cutHash: 'c1', stat, newest: { file: '/e/ep.mov', mtimeMs: 5 } };
  assert.equal(exportRecordProblem(fresh), null);
  assert.equal(exportRecordProblem({ ...fresh, newest: null }), null);
  // the checked file lives outside the export folder, or an older file sits there: not a newer export
  assert.equal(exportRecordProblem({ ...fresh, newest: { file: '/e/old.mov', mtimeMs: 4 } }), null);
  assert.equal(exportRecordProblem({ ...fresh, newest: { file: '/e/same-time.mov', mtimeMs: 5 } }), null);
  const cases = [
    [{ record: null }, /no export check on record/],
    [{ record: { ...rec, pass: false } }, /the last export check failed \(\/e\/ep\.mov\)/],
    [{ cutHash: 'c2' }, /checked for an older cut/],
    [{ stat: null }, /\/e\/ep\.mov is gone/],
    [{ stat: { size: 11, mtimeMs: 5 } }, /\/e\/ep\.mov changed since it was checked/],
    [{ stat: { size: 10, mtimeMs: 6 } }, /changed since it was checked/],
    [{ newest: { file: '/e/ep2.mov', mtimeMs: 6 } }, /a newer export \/e\/ep2\.mov is not checked/],
  ];
  for (const [over, re] of cases) {
    const p = exportRecordProblem({ ...fresh, ...over });
    assert.match(p, re);
    assert.match(p, /yt export check$/);
  }
});

const has = (bin) => ['-version', '--version'].some((flag) => spawnSync(bin, [flag]).status === 0);
const dtd = expandHome(defaults.fcpxml.dtd.file);
const skip = (!fs.existsSync(dtd) || !has('xmllint')) && 'no DTD or xmllint (run ./install)';

function build(listName) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tlrec-')));
  const root = path.join(dir, 'video');
  fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p1' }, paths: { outputBase: path.join(dir, 'Movies') } }));
  const file = path.join(root, listName);
  const raw = { name: 'Rec', fps: 30, width: 320, height: 180, media: {}, beats: [{ label: 'One', placeholder: 2 }, { label: 'Two', placeholder: 3 }] };
  fs.writeFileSync(file, JSON.stringify(raw));
  const config = loadConfig(root).config;
  const log = console.log;
  console.log = () => {};
  try {
    return { res: runTimeline({ root, config, file, raw }, { gaps: true }), config, raw, file, root };
  } finally {
    console.log = log;
  }
}

test('a build of the main cut writes last-timeline.json with its name, length and cut stamp', { skip, timeout: 60000 }, () => {
  const b = build('cut.json');
  const rec = readRecord(lastTimelineFile(b.config));
  assert.equal(rec.timelineName, b.res.timelineName);
  assert.equal(rec.frames, 150);
  assert.equal(rec.fps, 30);
  assert.equal(rec.cutHash, cutStampOf({ raw: b.raw, file: b.file, root: b.root }));
  assert.deepEqual(rec.beats.map((x) => [x.n, x.start, x.end]), [[1, 0, 2], [2, 2, 5]]);
  // the import file carries the master preset from resolve.masterPreset
  assert.match(fs.readFileSync(b.res.handoff, 'utf8'), /masterPreset = "yt master",/);
});

test('a build of another list leaves last-timeline.json alone', { skip, timeout: 60000 }, () => {
  const b = build('options.json');
  assert.equal(readRecord(lastTimelineFile(b.config)), null);
});
