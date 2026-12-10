// yt cut sync: the voice names a thing; is it on screen, and when?
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { readCut } from '../lib/cut.mjs';
import { readEvents, stem, syncRows } from '../lib/sync.mjs';
import { timelineStarts } from '../lib/timeline.mjs';

const { config } = loadConfig(null);
const th = config.qa.sync;
// beat 1: A 100..104 at speed 1 (timeline 0..4); beat 2: A 200..204 at speed 0.5 (timeline 4..12)
const cut = { name: 'S', fps: 60, media: { A: '/m/a.mp4' }, beats: [{ label: 'a', src: 'A', in: 100, dur: 4 }, { label: 'b', src: 'A', in: 200, dur: 4, speed: 0.5 }] };
const read = readCut(cut, { config });
const rows = (events, words) => syncRows({ beats: read.beats, starts: timelineStarts(read) }, events, words, th);
const ev = (t, label = 'Grizzly', kind = 'death') => ({ src: 'A', t, kind, label });

test('the settings are in config and a stem drops the plural', () => {
  assert.equal(th.maxLagSec, 0.7);
  assert.deepEqual(['Grizzlies', 'tanks', 'base', 'glass'].map(stem), ['grizzly', 'tank', 'base', 'glass']);
});

test('the event lands on the word: no flag. Speed maps source time to timeline time', () => {
  const r = rows([ev(102)], [{ word: 'Grizzly', start: 2.1 }]);
  assert.equal(r.length, 1);
  assert.deepEqual(r[0].flags, []);
  assert.ok(Math.abs(r[0].delta + 0.1) < 1e-9);
  // beat 2: source 201 at speed 0.5 is timeline 4 + 2 = 6
  const slow = rows([ev(201)], [{ word: 'Grizzlies', start: 6.2 }]);
  assert.ok(Math.abs(slow[0].eventAt - 6) < 1e-9);
  assert.deepEqual(slow[0].flags, []);
});

test('an event 1.2 s after the word is off-sync', () => {
  const r = rows([ev(103.2)], [{ word: 'Grizzly', start: 2 }]);
  assert.deepEqual(r[0].flags, ['off-sync']);
  assert.ok(Math.abs(r[0].delta - 1.2) < 1e-9);
});

test('an event just outside the source range the beat plays is not on screen', () => {
  const r = rows([ev(104.8)], [{ word: 'Grizzly', start: 3.5 }]);
  assert.ok(r[0].flags.includes('not-on-screen'));
});

test('an event in another source, a far event, an unrelated word and a card beat are not judged', () => {
  assert.deepEqual(rows([{ ...ev(102), src: 'B' }], [{ word: 'Grizzly', start: 2 }]), []);
  assert.deepEqual(rows([ev(100)], [{ word: 'Grizzly', start: 11 }]), []);
  assert.deepEqual(rows([ev(102)], [{ word: 'tank', start: 2 }]), []);
});

test('a kind word (lost) names a death when no label matches', () => {
  const r = rows([ev(102, 'Rhino', 'death')], [{ word: 'lost', start: 2.1 }]);
  assert.equal(r.length, 1);
  assert.equal(r[0].event.label, 'Rhino');
});

test('readEvents reads JSON lines and names a bad one', () => {
  assert.equal(readEvents('{"src":"A","t":1,"kind":"death"}\n\n').length, 1);
  assert.throws(() => readEvents('nope'), /line 1/);
  assert.throws(() => readEvents('{"src":"A"}'), /needs src/);
});

test('yt cut sync prints a table and exits 1 on a flag, 0 with --warn', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-sync-'));
  mkdirSync(join(dir, 'sync'));
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'sync-test', title: 'Sync test', pitch: { id: 'p' } }));
  writeFileSync(join(dir, 'cut.json'), JSON.stringify(cut));
  writeFileSync(join(dir, 'sync', 'events.jsonl'), `${JSON.stringify(ev(103.2))}\n`);
  writeFileSync(join(dir, 'sync', 'words.json'), JSON.stringify([{ word: 'Grizzly', start: 2 }]));
  const yt = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs');
  const run = (...a) => spawnSync('node', [yt, 'cut', 'sync', ...a], { cwd: dir, encoding: 'utf8' });
  const bad = run();
  assert.equal(bad.status, 1, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /FLAG off-sync/);
  assert.match(bad.stdout, /1 named events, 1 flagged/);
  assert.equal(run('--warn').status, 0);
  assert.equal(run('--max-lag', '2').status, 0);
});
