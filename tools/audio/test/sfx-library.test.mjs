// The sound library index: words from file names, takes inside long files, the index over inbox/, and the ranked alternatives.
// Fixture sounds are lavfi sines in a temp folder, never library files.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { INDEX_VERSION, buildIndex, entryId, loadIndex, rankAlternatives, readHouse, readManifest, starHouse, wordsOf, writeIndex } from '../lib/sfx-library.mjs';
import { detectRegions, parseSilence } from '../lib/sfx-regions.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-lib-test-'));
function tone(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', file]);
  assert.equal(r.status, 0, String(r.stderr));
}
const rec = (file, extra = {}) => ({ file, source: file.split('/')[0], pack_or_category: 'pack', page_url: 'https://x/p', licence: 'CC0 1.0', licence_url: 'https://x/l', licence_proof: 'p.txt', fetched: '2026-11-12', ...extra });
const fakeMeasure = () => ({ durSec: 0.2, peakDb: -3 });
const noRegions = () => [];

function library(files, records) {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'inbox'), { recursive: true });
  for (const f of files) tone(path.join(dir, 'inbox', f));
  fs.writeFileSync(path.join(dir, 'inbox', 'manifest.json'), JSON.stringify(records));
  return dir;
}

test('wordsOf: lower case words from the path, without numbers, extensions and stop words', () => {
  const w = wordsOf('sonniss-gdc2026/Epic Stock Media - HD Lock And Mechanism/MECHLtch_Click Deep Mechanism Latch Button 02_ESM_HDLM.wav');
  for (const x of ['click', 'deep', 'mechanism', 'latch', 'button', 'lock']) assert.ok(w.includes(x), x);
  for (const x of ['02', 'esm', 'wav', 'and']) assert.ok(!w.includes(x), x);
  assert.deepEqual(wordsOf('a/softClick_soft.ogg'), ['soft', 'click']);
});

test('entryId: stable, and a region makes another id', () => {
  assert.equal(entryId('a/b.wav'), entryId('a/b.wav'));
  assert.match(entryId('a/b.wav'), /^[0-9a-f]{12}$/);
  assert.notEqual(entryId('a/b.wav', { start: 0, end: 1 }), entryId('a/b.wav'));
  assert.match(entryId('a/b.wav', { start: 0, end: 1 }), /@0\.000-1\.000$/);
});

test('parseSilence: takes lie between the silences; a take under 0.08 s is dropped', () => {
  const err = [
    '[silencedetect @ 0x1] silence_start: 1.5',
    '[silencedetect @ 0x1] silence_end: 2 | silence_duration: 0.5',
    '[silencedetect @ 0x1] silence_start: 3.5',
    '[silencedetect @ 0x1] silence_end: 4 | silence_duration: 0.5',
  ].join('\n');
  assert.deepEqual(parseSilence(err, 6, {}), [{ start: 0, end: 1.5 }, { start: 2, end: 3.5 }, { start: 4, end: 6 }]);
  const short = ['silence_start: 1.5', 'silence_end: 2 | silence_duration: 0.5', 'silence_start: 2.05', 'silence_end: 3 | silence_duration: 0.95'].join('\n');
  assert.deepEqual(parseSilence(short, 4, {}), [{ start: 0, end: 1.5 }, { start: 3, end: 4 }]);
  assert.deepEqual(parseSilence('silence_start: 2', 3, {}), [{ start: 0, end: 2 }]);
});

test('buildIndex: offers recorded playable files, names the rest', () => {
  const dir = library(['kenney/click.wav', 'mixkit/mixkit-pop-2358.wav', 'odd/no-record.wav', 'kenney/readme.aif'], [rec('kenney/click.wav'), rec('mixkit/mixkit-pop-2358.wav'), rec('gone/missing.wav'), rec('kenney/readme.aif')]);
  fs.writeFileSync(path.join(dir, 'inbox', 'notes.txt'), 'x');
  const { entries, notOffered } = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  assert.equal(entries.length, 2);
  const e = entries.find((x) => x.file === 'kenney/click.wav');
  assert.equal(e.source, 'kenney');
  assert.equal(e.pack, 'pack');
  assert.equal(e.licence, 'CC0 1.0');
  assert.equal(e.licenceUrl, 'https://x/l');
  assert.equal(e.pageUrl, 'https://x/p');
  assert.equal(e.proof, 'p.txt');
  assert.equal(e.region, null);
  assert.equal(e.durSec, 0.2);
  assert.deepEqual(e.words, ['kenney', 'click']);
  const why = (f) => notOffered.find((n) => n.file === f)?.why;
  assert.match(why('odd/no-record.wav'), /no licence record/);
  assert.match(why('gone/missing.wav'), /file missing/);
  assert.match(why('kenney/readme.aif'), /not a playable format/);
  assert.equal(notOffered.length, 3);
});

test('buildIndex: a file with takes gives one entry per take, same file', () => {
  const dir = library(['a/long.wav'], [rec('a/long.wav')]);
  const regionsOf = () => [{ start: 0, end: 0.1 }, { start: 0.1, end: 0.2 }];
  const { entries } = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf });
  assert.equal(entries.length, 2);
  assert.notEqual(entries[0].id, entries[1].id);
  assert.equal(entries[0].file, entries[1].file);
  assert.deepEqual(entries[1].region, { start: 0.1, end: 0.2 });
  assert.ok(Math.abs(entries[1].durSec - 0.1) < 1e-9);
});

test('buildIndex: an unchanged file is not measured again', () => {
  const dir = library(['a/x.wav', 'a/y.wav'], [rec('a/x.wav'), rec('a/y.wav')]);
  const first = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  let measured = 0;
  let split = 0;
  const measure = (f) => (measured++, fakeMeasure(f));
  const regionsOf = () => (split++, []);
  fs.appendFileSync(path.join(dir, 'inbox', 'a', 'y.wav'), Buffer.alloc(8));
  const second = buildIndex({ libraryDir: dir, measure, regionsOf, previous: first });
  assert.equal(measured, 1);
  assert.equal(split, 1);
  assert.equal(second.entries.length, 2);
});

test('buildIndex: spaces, a comma and an apostrophe in a name are kept', () => {
  const name = "sonniss/magic, gesture's take.wav";
  const dir = library([name], [rec(name)]);
  const { entries } = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  assert.equal(entries[0].file, name);
});

test('readManifest: a missing file is an empty map; index and house round trip', () => {
  const dir = tmp();
  assert.equal(readManifest(dir).size, 0);
  assert.equal(loadIndex(dir), null);
  assert.deepEqual(readHouse(dir), []);
  writeIndex(dir, { entries: [], notOffered: [] });
  assert.deepEqual(loadIndex(dir), { entries: [], notOffered: [] });
  starHouse(dir, { id: 'a', on: true });
  starHouse(dir, { id: 'b', on: true });
  assert.deepEqual(readHouse(dir), ['a', 'b']);
});

const E = (file, durSec = 1) => ({ id: entryId(file), file, durSec, words: wordsOf(file) });

test('rankAlternatives: house first, current excluded, limit, query', () => {
  const cur = E('x/soft-click.wav');
  const houseOne = E('h/pop-click.wav');
  const other2 = E('o/soft-click-big.wav');
  const none = E('o/door.wav');
  const entries = [cur, other2, none, houseOne];
  const r = rankAlternatives({ entries, house: [houseOne.id], current: cur, limit: 8 });
  assert.deepEqual(r.map((e) => e.file), [houseOne.file, other2.file]);
  assert.equal(rankAlternatives({ entries, house: [], current: cur, limit: 1 }).length, 1);
  const q = rankAlternatives({ entries: [E('o/click.wav'), E('o/soft-click.wav')], house: [], current: null, query: 'soft click', limit: 8 });
  assert.equal(q[0].file, 'o/soft-click.wav');
});

test('buildIndex: one file that cannot be read does not stop the run', () => {
  const dir = library(['a/good.wav', 'a/bad.wav'], [rec('a/good.wav'), rec('a/bad.wav')]);
  const measure = (f) => {
    if (f.endsWith('bad.wav')) throw new Error('ffprobe failed on bad.wav\nsecond line');
    return fakeMeasure();
  };
  const { entries, notOffered } = buildIndex({ libraryDir: dir, measure, regionsOf: noRegions });
  assert.deepEqual(entries.map((e) => e.file), ['a/good.wav']);
  assert.equal(notOffered.length, 1);
  assert.equal(notOffered[0].file, 'a/bad.wav');
  assert.match(notOffered[0].why, /^could not be read: ffprobe failed on bad\.wav$/);
});

test('buildIndex: a take search that fails also names the file', () => {
  const dir = library(['a/x.wav'], [rec('a/x.wav')]);
  const regionsOf = () => {
    throw new Error('silencedetect broke');
  };
  const { entries, notOffered } = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf });
  assert.equal(entries.length, 0);
  assert.match(notOffered[0].why, /could not be read: silencedetect broke/);
});

test('wordsOf: words from any alphabet', () => {
  assert.deepEqual(wordsOf('звуки/Мягкий_клик-03.wav'), ['звуки', 'мягкий', 'клик']);
  assert.deepEqual(wordsOf('café-hit.wav'), ['café', 'hit']);
  // a name typed with a combining accent is the same word as the composed one
  assert.deepEqual(wordsOf('café-hit.wav'), ['café', 'hit']);
  assert.deepEqual(wordsOf('ÜberKlick.wav'), ['über', 'klick']);
});

test('buildIndex: a file with the same size and mtime is reused; a new mtime is measured again', () => {
  const dir = library(['a/x.wav'], [rec('a/x.wav')]);
  const first = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  let measured = 0;
  const measure = (f) => (measured++, fakeMeasure(f));
  buildIndex({ libraryDir: dir, measure, regionsOf: noRegions, previous: first });
  assert.equal(measured, 0);
  const f = path.join(dir, 'inbox', 'a', 'x.wav');
  fs.utimesSync(f, new Date(), new Date(Date.now() + 60_000));
  buildIndex({ libraryDir: dir, measure, regionsOf: noRegions, previous: first });
  assert.equal(measured, 1);
});

test('buildIndex: a file with takes is reused as all its takes, with the manifest read again', () => {
  const dir = library(['a/long.wav'], [rec('a/long.wav')]);
  const regionsOf = () => [{ start: 0, end: 0.1 }, { start: 0.1, end: 0.2 }];
  const first = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf });
  fs.writeFileSync(path.join(dir, 'inbox', 'manifest.json'), JSON.stringify([rec('a/long.wav', { licence_proof: 'new-proof.pdf', licence: 'CC-BY 4.0' })]));
  let calls = 0;
  const second = buildIndex({ libraryDir: dir, measure: () => (calls++, fakeMeasure()), regionsOf: () => (calls++, []), previous: first });
  assert.equal(calls, 0);
  assert.deepEqual(second.entries.map((e) => e.id), first.entries.map((e) => e.id));
  assert.ok(second.entries.every((e) => e.proof === 'new-proof.pdf' && e.licence === 'CC-BY 4.0'));
});

function sine(file, sec) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}`, file]);
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}

test('detectRegions: a short file gives no takes and runs no silence search', () => {
  const f = sine(path.join(tmp(), 'short.wav'), 0.5);
  const run = () => assert.fail('ffmpeg must not be called for a short file');
  assert.deepEqual(detectRegions(f, { run }), []);
});

test('detectRegions: one take gives [], two takes give both, a failing run throws', () => {
  const f = sine(path.join(tmp(), 'long.wav'), 5);
  const ok = (stderr) => () => ({ status: 0, stderr });
  assert.deepEqual(detectRegions(f, { run: ok('') }), []);
  const two = 'silence_start: 1.5\nsilence_end: 2 | silence_duration: 0.5\n';
  assert.equal(detectRegions(f, { run: ok(two) }).length, 2);
  assert.throws(() => detectRegions(f, { run: () => ({ status: 1, stderr: 'boom' }) }), /could not look for takes/);
});

test('buildIndex: each take carries its own peak, measured over its own span', () => {
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'inbox', 'a'), { recursive: true });
  const f = path.join(dir, 'inbox', 'a', 'two.wav');
  // 1 s loud, 1 s silence, 1 s 20 dB quieter
  const fmt = 'aformat=channel_layouts=mono:sample_rates=44100';
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=frequency=500:duration=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1', '-f', 'lavfi', '-i', 'sine=frequency=700:duration=1',
    '-filter_complex', `[0:a]${fmt}[a];[2:a]${fmt},volume=-20dB[q];[a][1:a][q]concat=n=3:v=0:a=1`, f]);
  assert.equal(r.status, 0, String(r.stderr));
  fs.writeFileSync(path.join(dir, 'inbox', 'manifest.json'), JSON.stringify([rec('a/two.wav')]));
  const regionsOf = () => [{ start: 0, end: 1 }, { start: 2, end: 3 }];
  const { entries } = buildIndex({ libraryDir: dir, regionsOf });
  assert.equal(entries.length, 2);
  const [loud, quiet] = entries.sort((x, y) => x.region.start - y.region.start);
  assert.ok(loud.peakDb - quiet.peakDb > 15, `${loud.peakDb} vs ${quiet.peakDb}`);
});

test('buildIndex: the index has a version; an index of an older version (or none) is measured again', () => {
  const dir = library(['a/x.wav'], [rec('a/x.wav')]);
  const first = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  assert.equal(first.version, INDEX_VERSION);
  let measured = 0;
  const measure = (f) => (measured++, fakeMeasure(f));
  buildIndex({ libraryDir: dir, measure, regionsOf: noRegions, previous: first });
  assert.equal(measured, 0, 'same version: reused');
  const { version, ...unversioned } = first;
  buildIndex({ libraryDir: dir, measure, regionsOf: noRegions, previous: unversioned });
  assert.equal(measured, 1, 'no version: measured again');
  buildIndex({ libraryDir: dir, measure, regionsOf: noRegions, previous: { ...first, version: version - 1 } });
  assert.equal(measured, 2, 'older version: measured again');
});

test('buildIndex: a licence record without a licence or any URL, and a Freesound sound that is not CC0, are not offered', () => {
  const files = ['k/no-licence.wav', 'k/no-urls.wav', 'k/page-only.wav', 'k/licence-url-only.wav', 'freesound/by.wav', 'freesound/zero.wav', 'k/by.wav'];
  const dir = library(files, [
    rec('k/no-licence.wav', { licence: undefined }),
    rec('k/no-urls.wav', { page_url: undefined, licence_url: '' }),
    rec('k/page-only.wav', { licence_url: undefined }),
    rec('k/licence-url-only.wav', { page_url: undefined }),
    rec('freesound/by.wav', { licence: 'CC BY 4.0' }),
    rec('freesound/zero.wav'),
    rec('k/by.wav', { licence: 'CC BY 4.0' }),
  ]);
  const { entries, notOffered } = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  assert.deepEqual(entries.map((e) => e.file).sort(), ['freesound/zero.wav', 'k/by.wav', 'k/licence-url-only.wav', 'k/page-only.wav']);
  const why = Object.fromEntries(notOffered.map((n) => [n.file, n.why]));
  assert.deepEqual(why, { 'k/no-licence.wav': 'licence record incomplete', 'k/no-urls.wav': 'licence record incomplete', 'freesound/by.wav': 'Freesound sound is not CC0' });
});

test('buildIndex: a reused file whose record lost its CC0 licence is not offered either', () => {
  const dir = library(['freesound/x.wav'], [rec('freesound/x.wav')]);
  const first = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions });
  assert.equal(first.entries.length, 1);
  fs.writeFileSync(path.join(dir, 'inbox', 'manifest.json'), JSON.stringify([rec('freesound/x.wav', { licence: 'CC BY-NC 4.0' })]));
  const second = buildIndex({ libraryDir: dir, measure: fakeMeasure, regionsOf: noRegions, previous: first });
  assert.deepEqual(second.entries, []);
  assert.deepEqual(second.notOffered, [{ file: 'freesound/x.wav', why: 'Freesound sound is not CC0' }]);
});
