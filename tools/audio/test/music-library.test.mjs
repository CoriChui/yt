// The music library: conversion to 48 kHz with no clipping, filing, the index and the ranking. Temp folders only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ffFixture } from '../../core/test/ff-fixture.mjs';
import defaults from '../../../config/defaults.json' with { type: 'json' };
import { INDEX_VERSION, isSubscription, rankAlternatives } from '../lib/sfx-library.mjs';
import { exportHouse } from '../lib/sfx-house-export.mjs';
import { parseSources } from '../sfx.mjs';
import {
  MUSIC_DEFAULTS, addMusic, buildMusicIndex, convertMissing, convertReady, fileMusicDownloads, loadMusicIndex, measurePeak,
  musicLibrary, musicSettings, musicSourceLine, musicSources, rankMusic, readyName, writeMusicIndex,
} from '../lib/music-library.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const NOW = new Date(2026, 10, 13, 10);
const UUID = 'efe0683e-4f9a-4958-845a-33fc1b11000c';
const UUID2 = '0b3c1d6e-2a47-4f0e-9a1d-5c8e7f6a4b21';
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-')));
const manifestOf = (lib) => JSON.parse(fs.readFileSync(path.join(lib, 'inbox', 'manifest.json'), 'utf8'));
const probe = (f) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,codec_name,channels', '-of', 'json', f], { encoding: 'utf8' });
  return JSON.parse(r.stdout).streams[0];
};
// a sine at 96 kHz in 32-bit float, `db` dB of gain on ffmpeg's default sine (about -18 dBFS)
const sine = (f, db, sec = 3) => ffFixture(['-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}:sample_rate=96000`, '-af', `volume=${db}dB`, '-c:a', 'pcm_f32le', f]);
// a stand-in for the converter: copies the file, so tests of filing need no ffmpeg
const fakeConvert = ({ src, out }) => {
  fs.copyFileSync(src, out, fs.constants.COPYFILE_EXCL);
  return { trimDb: 0, peakDb: -3, lufs: -20, durSec: 30 };
};

test('convertReady: a 96 kHz float download above 0 dBFS comes out 48 kHz, 24-bit, at or under -1 dBFS', () => {
  const d = tmp();
  const src = path.join(d, 'loud.wav');
  sine(src, 22); // about +4 dBFS
  const srcPeak = measurePeak(src);
  assert.ok(srcPeak > 0, `fixture should clip, peak ${srcPeak}`);
  const out = path.join(d, 'ready', 'loud.wav');
  fs.mkdirSync(path.dirname(out));
  const r = convertReady({ src, out, peakDb: -1 });
  const s = probe(out);
  assert.equal(s.sample_rate, '48000');
  assert.equal(s.codec_name, 'pcm_s24le');
  assert.equal(s.channels, 2);
  assert.ok(measurePeak(out) <= -1, `ready peak ${measurePeak(out)}`);
  assert.ok(r.trimDb < 0);
  assert.ok(Math.abs(r.trimDb - (measurePeak(out) - srcPeak)) < 0.1, `trim ${r.trimDb} against ${measurePeak(out) - srcPeak}`);
  assert.ok(Math.abs(r.durSec - 3) < 0.05);
  assert.ok(Number.isFinite(r.lufs));
  assert.equal(fs.readdirSync(path.dirname(out)).length, 1, 'no part file left behind');
});

test('convertReady: a quiet file is not turned up', () => {
  const d = tmp();
  const src = path.join(d, 'quiet.wav');
  sine(src, -2); // about -20 dBFS
  const before = measurePeak(src);
  const out = path.join(d, 'quiet-ready.wav');
  const r = convertReady({ src, out, peakDb: -1 });
  assert.equal(r.trimDb, 0);
  assert.ok(Math.abs(measurePeak(out) - before) < 0.2, `${measurePeak(out)} against ${before}`);
});

test('convertReady refuses an existing out and leaves it unchanged', () => {
  const d = tmp();
  const src = path.join(d, 'a.wav');
  sine(src, 0);
  const out = path.join(d, 'out.wav');
  fs.writeFileSync(out, 'keep me');
  assert.throws(() => convertReady({ src, out, peakDb: -1 }), /already exists/);
  assert.equal(fs.readFileSync(out, 'utf8'), 'keep me');
  assert.deepEqual(fs.readdirSync(d).sort(), ['a.wav', 'out.wav']);
});

test('readyName is the title slug and the first 8 of the id, at most 60 characters of slug', () => {
  assert.equal(readyName('Quiet Hours', UUID), 'quiet-hours-efe0683e.wav');
  assert.equal(readyName('A'.repeat(100), UUID), `${'a'.repeat(60)}-efe0683e.wav`);
  assert.equal(readyName('!!!', UUID), 'track-efe0683e.wav');
});

test('settings: defaults, merged duck, and the same values in config/defaults.json', () => {
  assert.equal(MUSIC_DEFAULTS.minSec, 20);
  assert.equal(MUSIC_DEFAULTS.peakDb, -1);
  const s = musicSettings({ audio: { music: { duck: { depthDb: -8 } } } });
  assert.equal(s.duck.attackSec, 0.15);
  assert.equal(s.duck.depthDb, -8);
  // config adds a why next to the duck, dynamic and extend numbers; the numbers themselves are the defaults
  const noWhy = ({ why: _w, ...rest }) => rest;
  const m = defaults.audio.music;
  assert.deepEqual({ ...m, duck: noWhy(m.duck), dynamic: noWhy(m.dynamic), extend: noWhy(m.extend) }, MUSIC_DEFAULTS);
  assert.ok(path.isAbsolute(musicLibrary({})) && musicLibrary({}).endsWith(path.join('Movies', 'yt', 'music')));
  assert.ok(path.isAbsolute(musicSources({})) && musicSources({}).endsWith(path.join('assets', 'music', 'SOURCES.md')));
});

test('addMusic: every field, no overwrite, byte copies set aside, name clash gets (2), refusals change nothing', () => {
  const d = tmp();
  const lib = path.join(d, 'lib');
  const src = path.join(d, 'src');
  fs.mkdirSync(src);
  const a = path.join(src, 'Song.wav');
  fs.writeFileSync(a, 'first track bytes');
  const r = addMusic({ files: [a], libraryDir: lib, id: UUID, title: 'Quiet Hours', bpm: 92, moods: ['calm', 'warm'], genres: ['ambient'], now: NOW, convert: fakeConvert });
  assert.equal(r.added.length, 1);
  const [rec] = manifestOf(lib);
  assert.equal(rec.file, 'epidemic/Song.wav');
  assert.equal(rec.source, 'epidemic');
  assert.equal(rec.pack_or_category, 'epidemic-music');
  assert.equal(rec.licence, 'Epidemic Sound subscription');
  assert.equal(rec.licence_url, 'https://www.epidemicsound.com/licensing/');
  assert.equal(rec.page_url, null);
  assert.equal(rec.licence_proof, `epidemic music id ${UUID}`);
  assert.equal(rec.epidemic_id, UUID);
  assert.equal(rec.title, 'Quiet Hours');
  assert.equal(rec.fetched, '2026-11-13');
  assert.equal(rec.ready, 'ready/quiet-hours-efe0683e.wav');
  assert.equal(rec.bpm, 92);
  assert.deepEqual(rec.moods, ['calm', 'warm']);
  assert.deepEqual(rec.genres, ['ambient']);
  assert.equal(rec.edit_of, null);
  assert.equal(rec.target_sec, null);
  assert.equal(rec.trim_db, 0);
  assert.ok(fs.existsSync(path.join(lib, 'ready', 'quiet-hours-efe0683e.wav')));

  // the same bytes again: set aside, no record, no second ready file
  const again = path.join(src, 'Copy.wav');
  fs.copyFileSync(a, again);
  const r2 = addMusic({ files: [again], libraryDir: lib, id: UUID, title: 'Quiet Hours', now: NOW, convert: fakeConvert });
  assert.equal(r2.duplicates.length, 1);
  assert.ok(fs.existsSync(path.join(lib, 'raw', 'duplicates', 'Copy.wav')));
  assert.equal(manifestOf(lib).length, 1);
  assert.equal(fs.readdirSync(path.join(lib, 'ready')).length, 1);

  // other bytes under the same name: " (2)", and its own ready file
  const b = path.join(d, 'other', 'Song.wav');
  fs.mkdirSync(path.dirname(b));
  fs.writeFileSync(b, 'a different track');
  addMusic({ files: [b], libraryDir: lib, id: UUID2, title: 'Paper Lanterns', editOf: UUID, targetSec: 45, now: NOW, convert: fakeConvert });
  const recs = manifestOf(lib);
  assert.equal(recs[1].file, 'epidemic/Song (2).wav');
  assert.equal(recs[1].edit_of, UUID);
  assert.equal(recs[1].target_sec, 45);
  assert.equal(fs.readFileSync(path.join(lib, 'inbox', 'epidemic', 'Song.wav'), 'utf8'), 'first track bytes');

  // refusals copy nothing
  const c = path.join(src, 'C.wav');
  fs.writeFileSync(c, 'c');
  const snap = () => JSON.stringify([fs.readdirSync(path.join(lib, 'inbox', 'epidemic')), manifestOf(lib), fs.readdirSync(path.join(lib, 'ready'))]);
  const before = snap();
  assert.throws(() => addMusic({ files: [c], libraryDir: lib, id: UUID2, title: '', now: NOW, convert: fakeConvert }), /title/);
  assert.throws(() => addMusic({ files: [c], libraryDir: lib, id: 'not-a-uuid', title: 'X', now: NOW, convert: fakeConvert }), /id/);
  assert.throws(() => addMusic({ files: [c], libraryDir: lib, id: UUID2, title: 'X', editOf: UUID, now: NOW, convert: fakeConvert }), /target/);
  assert.throws(() => addMusic({ files: [path.join(src, 'missing.wav')], libraryDir: lib, id: UUID2, title: 'X', now: NOW, convert: fakeConvert }), /not a file/);
  assert.equal(snap(), before);
});

test('addMusic: a failed conversion keeps the inbox file and its record, and convertMissing finishes it later', () => {
  const d = tmp();
  const lib = path.join(d, 'lib');
  const a = path.join(d, 'a.wav');
  fs.writeFileSync(a, 'track bytes');
  assert.throws(() => addMusic({ files: [a], libraryDir: lib, id: UUID, title: 'Quiet Hours', now: NOW, convert: () => { throw new Error('ffmpeg broke'); } }), /ffmpeg broke/);
  assert.ok(fs.existsSync(path.join(lib, 'inbox', 'epidemic', 'a.wav')));
  assert.equal(manifestOf(lib)[0].ready ?? null, null);
  const done = convertMissing({ libraryDir: lib, peakDb: -1, convert: fakeConvert });
  assert.equal(done.length, 1);
  assert.equal(manifestOf(lib)[0].ready, 'ready/quiet-hours-efe0683e.wav');
});

test('fileMusicDownloads takes long ES_ files with no id and leaves short ones and other files', () => {
  const d = tmp();
  const downloads = path.join(d, 'Downloads');
  const lib = path.join(d, 'lib');
  fs.mkdirSync(downloads);
  fs.writeFileSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav'), '30');
  fs.writeFileSync(path.join(downloads, 'ES_Tap - Epidemic Sound.wav'), '5');
  fs.writeFileSync(path.join(downloads, 'notes.txt'), 'hello');
  const measure = (f) => Number(fs.readFileSync(f, 'utf8'));
  const r = fileMusicDownloads({ downloads, libraryDir: lib, minSec: 20, measure, now: NOW });
  assert.equal(r.filed.length, 1);
  assert.equal(path.basename(r.filed[0].from), 'ES_Long Song - Epidemic Sound.wav');
  assert.ok(r.left.some((l) => l.file === 'ES_Tap - Epidemic Sound.wav'));
  assert.ok(fs.existsSync(path.join(downloads, 'ES_Tap - Epidemic Sound.wav')));
  assert.ok(fs.existsSync(path.join(downloads, 'notes.txt')));
  assert.ok(!fs.existsSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav')));
  const [rec] = manifestOf(lib);
  assert.equal(rec.epidemic_id, null);
  assert.equal(rec.pack_or_category, 'epidemic-music');
  assert.equal(rec.licence_proof, 'epidemic download, id unknown: ES_Long Song - Epidemic Sound.wav');
  assert.equal(rec.title, 'Long Song');
  assert.equal(rec.ready, null);
  // a second copy of the same bytes is set aside
  fs.writeFileSync(path.join(downloads, 'ES_Long Song - Epidemic Sound (1).wav'), '30');
  const r2 = fileMusicDownloads({ downloads, libraryDir: lib, minSec: 20, measure, now: NOW });
  assert.equal(r2.duplicates.length, 1);
  assert.equal(manifestOf(lib).length, 1);
});

function filedLibrary() {
  const d = tmp();
  const lib = path.join(d, 'lib');
  const mk = (name, id, title, extra) => {
    const f = path.join(d, name);
    fs.writeFileSync(f, `bytes of ${name}`);
    addMusic({ files: [f], libraryDir: lib, id, title, now: NOW, convert: fakeConvert, ...extra });
  };
  mk('one.wav', UUID, 'Quiet Hours', { bpm: 92, moods: ['calm'], genres: ['ambient'] });
  mk('two.wav', UUID2, 'Paper Lanterns', { bpm: 120, moods: ['happy'], genres: ['pop'] });
  return { d, lib };
}

test('buildMusicIndex: one entry per track, never a take; a record with no ready file is not offered', () => {
  const { d, lib } = filedLibrary();
  const f = path.join(d, 'three.wav');
  fs.writeFileSync(f, 'three');
  fs.copyFileSync(f, path.join(lib, 'inbox', 'epidemic', 'three.wav'));
  const list = manifestOf(lib);
  list.push({ ...list[0], file: 'epidemic/three.wav', title: 'No Ready', ready: null, epidemic_id: null });
  fs.writeFileSync(path.join(lib, 'inbox', 'manifest.json'), JSON.stringify(list));
  const measure = () => ({ durSec: 61.5, peakDb: -3.2, lufs: -17.4 });
  const index = buildMusicIndex({ libraryDir: lib, measure });
  assert.equal(index.version, 1);
  assert.equal(index.entries.length, 2);
  const e = index.entries.find((x) => x.title === 'Quiet Hours');
  assert.equal(e.ready, 'ready/quiet-hours-efe0683e.wav');
  assert.equal(e.epidemicId, UUID);
  assert.equal(e.durSec, 61.5);
  assert.equal(e.peakDb, -3.2);
  assert.equal(e.lufs, -17.4);
  assert.equal(e.bpm, 92);
  assert.deepEqual(e.moods, ['calm']);
  assert.ok(['quiet', 'hours', 'calm', 'ambient'].every((w) => e.words.includes(w)));
  assert.equal(e.licence, 'Epidemic Sound subscription');
  assert.equal(e.proof, `epidemic music id ${UUID}`);
  assert.ok(!('region' in e) && !('takes' in e));
  assert.ok(index.notOffered.some((n) => n.file === 'epidemic/three.wav' && /ready/.test(n.why)));
  writeMusicIndex(lib, index);
  assert.deepEqual(loadMusicIndex(lib), index);
  // an unchanged ready file keeps its measurements without measuring again
  const again = buildMusicIndex({ libraryDir: lib, previous: loadMusicIndex(lib), measure: () => { throw new Error('measured again'); } });
  assert.equal(again.entries.length, 2);
});

test('rankMusic: title and mood above mood only, BPM range and minimum length honoured', () => {
  const mk = (id, title, moods, bpm, durSec) => ({ id, title, moods, bpm, durSec, words: [...new Set([...title.toLowerCase().split(' '), ...moods])] });
  const entries = [
    mk('a', 'Calm Water', ['calm'], 80, 120),
    mk('b', 'Fast Car', ['calm'], 140, 100),
    mk('c', 'Big Noise', ['loud'], 100, 90),
    mk('d', 'Calm Hills', ['calm'], 85, 15),
  ];
  const ids = (x) => x.map((e) => e.id);
  assert.deepEqual(ids(rankMusic({ entries, query: 'calm water', limit: 10 })), ['a', 'b', 'd']);
  assert.deepEqual(ids(rankMusic({ entries, query: 'calm', limit: 10, bpm: [75, 90] })), ['a', 'd', 'b']);
  assert.deepEqual(ids(rankMusic({ entries, query: 'calm', limit: 10, minSec: 30 })), ['a', 'b']);
  assert.deepEqual(ids(rankMusic({ entries, query: 'calm', limit: 1 })), ['a']);
  assert.deepEqual(ids(rankMusic({ entries, current: entries[0], limit: 10 })), ['b', 'd']);
});

test('musicSourceLine carries the id and the condition and parses with parseSources', () => {
  const { lib } = filedLibrary();
  const index = buildMusicIndex({ libraryDir: lib, measure: () => ({ durSec: 60, peakDb: -3, lufs: -18 }) });
  const e = index.entries.find((x) => x.title === 'Quiet Hours');
  const line = musicSourceLine(e, '2026-11-13');
  assert.equal(line, `- quiet-hours-efe0683e.wav | https://www.epidemicsound.com/licensing/ | Epidemic Sound subscription (epidemic music id ${UUID}) | 2026-11-13 | publish only while subscribed, on a safelisted channel`);
  const [p] = parseSources(`## In the library\n\n${line}\n`);
  assert.equal(p.file, 'quiet-hours-efe0683e.wav');
  assert.equal(p.licence, `Epidemic Sound subscription (epidemic music id ${UUID})`);
  assert.equal(p.date, '2026-11-13');
});

test('a music track can never join the sound house set or its export', () => {
  const { lib } = filedLibrary();
  const index = buildMusicIndex({ libraryDir: lib, measure: () => ({ durSec: 60, peakDb: -3, lufs: -18 }) });
  const e = index.entries[0];
  assert.equal(isSubscription(e), true);
  // the sound export reads inbox/<file>; point it at the music library to prove the subscription check holds on its own
  const asSound = { version: INDEX_VERSION, entries: [e] };
  assert.throws(() => exportHouse({ libraryDir: lib, index: asSound, house: { version: 2, sounds: [{ id: e.id, kind: 'bed' }] }, folder: path.join(tmp(), 'out') }), /subscription sound; the house set stays forever-licensed/);
  // the music library has no house set of its own
  assert.ok(!fs.existsSync(path.join(lib, 'house.json')));
});

test('an epidemic-music record in the sound library is left out of sound alternatives', () => {
  const base = { words: ['quiet', 'hours'], durSec: 30, licence: 'Epidemic Sound subscription' };
  const entries = [{ ...base, id: 'm', pack: 'epidemic-music' }, { ...base, id: 's', pack: 'epidemic' }];
  const found = rankAlternatives({ entries, house: [], current: null, query: 'quiet', limit: 5 });
  assert.deepEqual(found.map((e) => e.id), ['s']);
});

// the command line, over a temp library named by config
function cliSetup({ recording = false } = {}) {
  const dir = tmp();
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  const downloads = path.join(dir, 'Downloads');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  fs.mkdirSync(downloads);
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}');
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { music: { library: lib, downloads } } }));
  return { dir, lib, downloads };
}
// HOME is a temp folder too, so a run that wrongly falls back to the defaults' library never touches the real one
const yt = (dir, ...args) => spawnSync('node', [AUDIO, 'music', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: path.join(dir, 'home') } });

test('music add, index, find and the guard, end to end on a temp library', () => {
  const { dir, lib } = cliSetup();
  const src = path.join(dir, 'Song.wav');
  sine(src, 22);
  const r = yt(dir, 'add', src, '--id', UUID, '--title', 'Quiet Hours', '--bpm', '92', '--moods', 'calm,warm', '--genres', 'ambient');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 added/);
  assert.match(r.stdout, /1 tracks offered/);
  const [rec] = manifestOf(lib);
  assert.ok(rec.trim_db < 0);
  assert.ok(measurePeak(path.join(lib, rec.ready)) <= -1);
  const f = yt(dir, 'find', 'quiet', '--min-sec', '2', '--bpm', '80-100');
  assert.equal(f.status, 0, f.stderr);
  assert.match(f.stdout, /Quiet Hours/);
  assert.match(f.stdout, /92 bpm/);
  const none = yt(dir, 'find', 'quiet', '--min-sec', '60');
  assert.match(none.stdout, /nothing in the music library matches/);
  const idx = yt(dir, 'index');
  assert.equal(idx.status, 0, idx.stderr);
  assert.match(idx.stdout, /1 tracks offered/);
});

test('music add refuses a video.json that fails the schema and writes nothing, not even to the default library', () => {
  const { dir, lib } = cliSetup();
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, 'video.json'), 'utf8'));
  cfg.audio.music.nope = 1;
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify(cfg));
  const src = path.join(dir, 'Song.wav');
  sine(src, 0);
  const r = yt(dir, 'add', src, '--id', UUID, '--title', 'T');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /yt audio: video\.json has a problem, so nothing was run:\n.*additional properties: nope/);
  assert.ok(!fs.existsSync(lib));
  // the defaults' library sits under HOME, which yt() points at a temp folder
  assert.ok(!fs.existsSync(path.join(dir, 'home', 'Movies', 'yt', 'music')));
});

test('music add, inbox and index refuse while OBS records and change nothing', () => {
  const { dir, lib, downloads } = cliSetup({ recording: true });
  const src = path.join(dir, 'Song.wav');
  sine(src, 0);
  fs.writeFileSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav'), 'x');
  for (const args of [['add', src, '--id', UUID, '--title', 'T'], ['inbox'], ['index']]) {
    const r = yt(dir, ...args);
    assert.notEqual(r.status, 0, args[0]);
    assert.match(r.stderr, /OBS is recording/);
  }
  assert.ok(!fs.existsSync(lib));
  assert.ok(fs.existsSync(path.join(downloads, 'ES_Long Song - Epidemic Sound.wav')));
});

test('music inbox files a long ES_ download, converts it, and prints the add command for the id', () => {
  const { dir, lib, downloads } = cliSetup();
  const name = 'ES_Long Song - Epidemic Sound.wav';
  sine(path.join(downloads, name), 0, 25);
  sine(path.join(downloads, 'ES_Soft Tap - Epidemic Sound.wav'), 0, 2);
  const r = yt(dir, 'inbox');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 filed, 1 left in Downloads/);
  assert.match(r.stdout, /filed without an Epidemic id: ES_Long Song - Epidemic Sound\.wav; run yt audio music add .*--id <uuid>/);
  assert.match(r.stdout, /left: ES_Soft Tap - Epidemic Sound\.wav \(shorter than 20 s: run yt audio sfx inbox\)/);
  assert.match(r.stdout, /1 tracks offered/);
  assert.ok(fs.existsSync(path.join(downloads, 'ES_Soft Tap - Epidemic Sound.wav')));
  assert.ok(fs.existsSync(path.join(lib, 'ready', fs.readdirSync(path.join(lib, 'ready'))[0])));
});
