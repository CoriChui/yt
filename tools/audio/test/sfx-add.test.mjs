// yt audio sfx add: filing Epidemic Sound downloads with a licence record, on temp folders only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addEpidemic, epidemicProof } from '../lib/sfx-add.mjs';
import { buildIndex, isSubscription, licenceProblem, loadIndex, rankAlternatives, sourceFields, starHouse, writeIndex } from '../lib/sfx-library.mjs';
import { exportHouse } from '../lib/sfx-house-export.mjs';
import { applyPicks } from '../lib/sfx-picks.mjs';
import { parseSources } from '../sfx.mjs';
import { cutStampOf } from '../../roughcut/lib/stamp.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const NOW = new Date(2026, 10, 13, 10);
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-sfx-add-')));
const manifestOf = (lib) => JSON.parse(fs.readFileSync(path.join(lib, 'inbox', 'manifest.json'), 'utf8'));
const sine = (f, hz = 440) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=0.3`, f]);
  assert.equal(r.status, 0, String(r.stderr));
};

function setup() {
  const dir = tmp();
  const lib = path.join(dir, 'lib');
  const src = path.join(dir, 'src');
  fs.mkdirSync(src);
  fs.mkdirSync(path.join(lib, 'inbox'), { recursive: true });
  return { dir, lib, src };
}

const UUID = 'efe0683e-4f9a-4958-845a-33fc1b11000c';

test('epidemicProof names the kind and the id', () => {
  assert.equal(epidemicProof(UUID, 'sfx'), `epidemic sfx id ${UUID}`);
  assert.equal(epidemicProof(UUID, 'music'), `epidemic music id ${UUID}`);
});

test('addEpidemic copies the file and writes the record', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.src, 'Whoosh Fast.wav'), 'bytes one');
  const r = addEpidemic({ files: [path.join(s.src, 'Whoosh Fast.wav')], libraryDir: s.lib, id: UUID, title: 'Whoosh Fast', now: NOW });
  assert.equal(r.added.length, 1);
  assert.equal(fs.readFileSync(path.join(s.lib, 'inbox', 'epidemic', 'Whoosh Fast.wav'), 'utf8'), 'bytes one');
  assert.ok(fs.existsSync(path.join(s.src, 'Whoosh Fast.wav')), 'the source stays');
  assert.deepEqual(manifestOf(s.lib), [{
    file: 'epidemic/Whoosh Fast.wav',
    source: 'epidemic',
    pack_or_category: 'epidemic',
    licence: 'Epidemic Sound subscription',
    licence_url: 'https://www.epidemicsound.com/licensing/',
    page_url: null,
    licence_proof: `epidemic sfx id ${UUID}`,
    epidemic_id: UUID,
    title: 'Whoosh Fast',
    fetched: '2026-11-13',
  }]);
});

test('music kind and an explicit page', () => {
  const s = setup();
  fs.writeFileSync(path.join(s.src, 'song.mp3'), 'm');
  fs.writeFileSync(path.join(s.src, 'fx.wav'), 'f');
  addEpidemic({ files: [path.join(s.src, 'song.mp3')], libraryDir: s.lib, id: 'm1', title: 'Song', kind: 'music', now: NOW });
  addEpidemic({ files: [path.join(s.src, 'fx.wav')], libraryDir: s.lib, id: 'x9', title: 'Fx', page: 'https://www.epidemicsound.com/x/', now: NOW });
  const [m, f] = manifestOf(s.lib);
  assert.equal(m.pack_or_category, 'epidemic-music');
  assert.equal(m.page_url, null);
  assert.equal(m.licence_proof, 'epidemic music id m1');
  assert.equal(f.page_url, 'https://www.epidemicsound.com/x/');
  assert.equal(f.licence_proof, 'https://www.epidemicsound.com/x/');
});

test('a name clash gets (2), exact copies go to raw/duplicates and get no record', () => {
  const s = setup();
  const a = path.join(s.src, 'Hit.wav');
  fs.writeFileSync(a, 'first');
  addEpidemic({ files: [a], libraryDir: s.lib, id: 'i1', title: 'Hit', now: NOW });
  fs.writeFileSync(a, 'second, different');
  const b = path.join(s.dir, 'other', 'Hit.wav');
  fs.mkdirSync(path.dirname(b));
  fs.writeFileSync(b, 'first');
  const r = addEpidemic({ files: [a, b], libraryDir: s.lib, id: 'i2', title: 'Hit 2', now: NOW });
  assert.equal(r.added.length, 1);
  assert.equal(r.duplicates.length, 1);
  assert.equal(fs.readFileSync(path.join(s.lib, 'inbox', 'epidemic', 'Hit.wav'), 'utf8'), 'first');
  assert.equal(fs.readFileSync(path.join(s.lib, 'inbox', 'epidemic', 'Hit (2).wav'), 'utf8'), 'second, different');
  assert.deepEqual(fs.readdirSync(path.join(s.lib, 'raw', 'duplicates')), ['Hit.wav']);
  assert.deepEqual(manifestOf(s.lib).map((x) => x.file), ['epidemic/Hit.wav', 'epidemic/Hit (2).wav']);
  assert.ok(fs.existsSync(b), 'a source is never deleted');
});

test('refusals happen before any copy and keep the manifest as it was', () => {
  const s = setup();
  const a = path.join(s.src, 'a.wav');
  fs.writeFileSync(a, 'a');
  const mf = path.join(s.lib, 'inbox', 'manifest.json');
  const base = { files: [a], libraryDir: s.lib, id: 'i', title: 't', now: NOW };
  assert.throws(() => addEpidemic({ ...base, files: [a, path.join(s.src, 'missing.wav')] }), /missing\.wav/);
  assert.throws(() => addEpidemic({ ...base, id: '' }), /id/);
  assert.throws(() => addEpidemic({ ...base, id: 'a b/c' }), /id/);
  assert.throws(() => addEpidemic({ ...base, title: ' ' }), /title/);
  assert.throws(() => addEpidemic({ ...base, kind: 'loop' }), /kind/);
  for (const bad of ['ftp://x', 'http://www.epidemicsound.com/x/', 'https://epidemicsound.com.evil.example/x/', 'https://evil.example/www.epidemicsound.com/', 'https://www.epidemicsound.com@evil.example/', 'https://other.epidemicsound.com/x', 'not a url']) {
    assert.throws(() => addEpidemic({ ...base, page: bad }), /page/, bad);
  }
  fs.writeFileSync(path.join(s.src, 'notes.txt'), 'x');
  assert.throws(() => addEpidemic({ ...base, files: [path.join(s.src, 'notes.txt')] }), /not a sound file/);
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'epidemic')), false);
  fs.writeFileSync(mf, '{nope');
  assert.throws(() => addEpidemic(base), /manifest\.json.*nothing was copied/);
  fs.writeFileSync(mf, '{"a":1}');
  assert.throws(() => addEpidemic(base), /manifest\.json.*nothing was copied/);
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'epidemic')), false);
  assert.equal(fs.readFileSync(mf, 'utf8'), '{"a":1}');
});

test('a copy that fails part-way records what was copied and removes only its own half-written target', () => {
  const s = setup();
  const a = path.join(s.src, 'a.wav');
  const b = path.join(s.src, 'b.wav');
  fs.writeFileSync(a, 'a');
  fs.writeFileSync(b, 'bb');
  fs.mkdirSync(path.join(s.lib, 'inbox', 'epidemic'));
  fs.writeFileSync(path.join(s.lib, 'inbox', 'epidemic', 'keep.wav'), 'someone else');
  let n = 0;
  const copyFile = (from, to) => {
    if (++n === 2) {
      fs.writeFileSync(to, 'half');
      throw new Error('ENOSPC');
    }
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  };
  assert.throws(() => addEpidemic({ files: [a, b], libraryDir: s.lib, id: 'i', title: 't', now: NOW, copyFile }), (e) => /ENOSPC/.test(e.message) && e.added.length === 1);
  assert.deepEqual(manifestOf(s.lib).map((x) => x.file), ['epidemic/a.wav']);
  assert.deepEqual(fs.readdirSync(path.join(s.lib, 'inbox', 'epidemic')).sort(), ['a.wav', 'keep.wav']);
});

test('a failed manifest write keeps the original error, names the copied files and says they are not recorded', () => {
  const s = setup();
  const a = path.join(s.src, 'a.wav');
  fs.writeFileSync(a, 'a');
  fs.mkdirSync(path.join(s.lib, 'inbox', 'manifest.json.part')); // the temp file cannot be written
  assert.throws(
    () => addEpidemic({ files: [a], libraryDir: s.lib, id: 'i', title: 't', now: NOW }),
    (e) => /EISDIR/.test(e.message) && /epidemic\/a\.wav/.test(e.message) && /not recorded/.test(e.message) && e.added.length === 1 && e.recorded === false,
  );
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'manifest.json')), false);
  // a copy failure and a write failure together: both are told
  const b = path.join(s.src, 'b.wav');
  fs.writeFileSync(b, 'b');
  let n = 0;
  const copyFile = (from, to) => {
    if (++n === 2) throw new Error('ENOSPC');
    fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
  };
  const c = path.join(s.src, 'c.wav');
  fs.writeFileSync(c, 'cc');
  assert.throws(() => addEpidemic({ files: [c, b], libraryDir: s.lib, id: 'i', title: 't', now: NOW, copyFile }), (e) => /ENOSPC/.test(e.message) && /EISDIR/.test(e.message));
});

test('names with an apostrophe, a comma, Cyrillic and NFD marks are filed and offered', () => {
  const s = setup();
  const names = ["Don't Stop.wav", 'Games, Video, Negative Answer.wav', 'Звук клика.wav', 'Cafe\u0301 bell.wav'];
  names.forEach((n, i) => sine(path.join(s.src, n), 300 + i * 100));
  addEpidemic({ files: names.map((n) => path.join(s.src, n)), libraryDir: s.lib, id: 'i', title: 't', now: NOW });
  const m = manifestOf(s.lib);
  assert.equal(m.length, 4);
  const index = buildIndex({ libraryDir: s.lib });
  assert.equal(index.entries.length, 4, JSON.stringify(index.notOffered));
  assert.deepEqual(index.notOffered, []);
  // the same name in the other normal form is the same name: it clashes, it does not overwrite
  const nfc = path.join(s.dir, 'other', 'Caf\u00e9 bell.wav');
  fs.mkdirSync(path.dirname(nfc));
  sine(nfc, 999);
  addEpidemic({ files: [nfc], libraryDir: s.lib, id: 'j', title: 'u', now: NOW });
  assert.equal(buildIndex({ libraryDir: s.lib }).entries.length, 5);
});

test('add on a file inbox filed without an id records the id on that entry and adds no copy', () => {
  const s = cliSetup();
  const dl = path.join(s.dir, 'Downloads');
  fs.mkdirSync(dl);
  fs.copyFileSync(path.join(s.src, 'Whoosh Fast.wav'), path.join(dl, 'ES_Soft Tap - Epidemic Sound.wav'));
  assert.equal(yt(s.dir, 'inbox').status, 0);
  assert.equal(manifestOf(s.lib)[0].epidemic_id, null);
  const filed = path.join(s.lib, 'inbox', 'epidemic', 'ES_Soft Tap - Epidemic Sound.wav');
  const r = yt(s.dir, 'add', filed, '--source', 'epidemic', '--id', UUID, '--title', 'Soft Tap');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /0 added, 0 duplicate\(s\) set aside, 1 given an id/);
  const m = manifestOf(s.lib);
  assert.equal(m.length, 1);
  assert.equal(m[0].epidemic_id, UUID);
  assert.equal(m[0].licence_proof, `epidemic sfx id ${UUID}`);
  assert.deepEqual(fs.readdirSync(path.join(s.lib, 'inbox', 'epidemic')), ['ES_Soft Tap - Epidemic Sound.wav']);
  assert.equal(fs.existsSync(path.join(s.lib, 'raw', 'duplicates')), false);
});

test('licenceProblem asks for nothing (owner, 2026-12-15) and the SOURCES fields for records without a page', () => {
  const base = { source: 'epidemic', licence: 'Epidemic Sound subscription', licenceUrl: 'https://www.epidemicsound.com/licensing/', pageUrl: null, proof: `epidemic sfx id ${UUID}` };
  assert.equal(licenceProblem(base), null);
  assert.equal(licenceProblem({ ...base, proof: 'epidemic download, id unknown: ES_x - Epidemic Sound.wav' }), null);
  assert.equal(licenceProblem({ ...base, proof: null }), null);
  assert.equal(licenceProblem({ ...base, proof: '' }), null);
  assert.equal(licenceProblem({ ...base, pageUrl: 'https://www.epidemicsound.com/x/', proof: null }), null);
  assert.deepEqual(sourceFields(base), { url: 'https://www.epidemicsound.com/licensing/', licence: `Epidemic Sound subscription (epidemic sfx id ${UUID})` });
  assert.deepEqual(sourceFields({ ...base, pageUrl: 'https://www.epidemicsound.com/x/' }), { url: 'https://www.epidemicsound.com/x/', licence: 'Epidemic Sound subscription' });
  assert.deepEqual(sourceFields({ source: 'kenney', licence: 'CC0 1.0', licenceUrl: 'https://x/l', pageUrl: null, proof: 'https://x/l' }), { url: 'https://x/l', licence: 'CC0 1.0' });
});

// the command line
const cliSetup = (opts = {}) => {
  const s = setup();
  const out = path.join(s.dir, 'out');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  if (opts.recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}');
  fs.writeFileSync(path.join(s.dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { sfx: { library: s.lib, downloads: path.join(s.dir, 'Downloads') } } }));
  sine(path.join(s.src, 'Whoosh Fast.wav'));
  return s;
};
const yt = (dir, ...args) => spawnSync('node', [AUDIO, 'sfx', ...args], { cwd: dir, encoding: 'utf8' });

test('add refuses while OBS records and copies nothing', () => {
  const s = cliSetup({ recording: true });
  const r = yt(s.dir, 'add', path.join(s.src, 'Whoosh Fast.wav'), '--source', 'epidemic', '--id', 'abc', '--title', 'Whoosh');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /OBS is recording/);
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'epidemic')), false);
});

test('add usage errors', () => {
  const s = cliSetup();
  const f = path.join(s.src, 'Whoosh Fast.wav');
  const cases = [
    [f, '--source', 'epidemic', '--title', 't'],
    [f, '--source', 'epidemic', '--id', 'a'],
    [f, '--id', 'a', '--title', 't'],
    ['--source', 'epidemic', '--id', 'a', '--title', 't'],
    [f, '--source', 'mixkit', '--id', 'a', '--title', 't'],
    [f, '--source', 'epidemic', '--id', 'a', '--title', 't', '--bogus', 'x'],
  ];
  for (const args of cases) {
    const r = yt(s.dir, 'add', ...args);
    assert.notEqual(r.status, 0, args.join(' '));
    assert.match(r.stderr, /usage: yt audio sfx add|--source/);
  }
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'epidemic')), false);
});

test('add files, re-indexes, and the sound is offered by find with its subscription licence', () => {
  const s = cliSetup();
  const f = path.join(s.src, 'Whoosh Fast.wav');
  const r = yt(s.dir, 'add', f, '--source', 'epidemic', '--id', 'abc123', '--title', 'Whoosh Fast');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 added, 0 duplicate\(s\) set aside/);
  assert.match(r.stdout, /1 sounds offered \(epidemic 1\)/);
  const found = yt(s.dir, 'find', 'whoosh');
  assert.equal(found.status, 0, found.stderr);
  assert.match(found.stdout, /epidemic {2}Epidemic Sound subscription {2}epidemic\/Whoosh Fast\.wav/);
  const again = yt(s.dir, 'add', f, '--source', 'epidemic', '--id', 'abc123', '--title', 'Whoosh Fast');
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /0 added, 1 duplicate\(s\) set aside/);
});

test('a multi-file add that fails part-way still re-indexes what was copied', () => {
  const s = cliSetup();
  const good = path.join(s.src, 'Whoosh Fast.wav');
  const bad = path.join(s.src, 'Locked.wav');
  sine(bad, 800);
  fs.chmodSync(bad, 0o000);
  try {
    const r = yt(s.dir, 'add', good, bad, '--source', 'epidemic', '--id', UUID, '--title', 'Two');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /1 sounds offered \(epidemic 1\)/);
    assert.deepEqual(manifestOf(s.lib).map((x) => x.file), ['epidemic/Whoosh Fast.wav']);
    assert.deepEqual(fs.readdirSync(path.join(s.lib, 'inbox', 'epidemic')), ['Whoosh Fast.wav']);
    assert.ok(fs.existsSync(path.join(s.lib, 'index.json')));
  } finally {
    fs.chmodSync(bad, 0o644);
  }
});

// licence safety: an added entry, through the real index
test('an added Epidemic sound is subscription: offered in find, never exported to the house, and apply --write keeps the licence in SOURCES', () => {
  const s = setup();
  const f = path.join(s.src, 'Whoosh Fast.wav');
  sine(f);
  addEpidemic({ files: [f], libraryDir: s.lib, id: UUID, title: 'Whoosh Fast', now: NOW });
  const index = buildIndex({ libraryDir: s.lib });
  writeIndex(s.lib, index);
  assert.equal(index.entries.length, 1);
  const e = loadIndex(s.lib).entries[0];
  assert.equal(isSubscription(e), true);
  assert.equal(e.licence, 'Epidemic Sound subscription');
  assert.equal(rankAlternatives({ entries: [e], house: [], current: null, query: 'whoosh', limit: 5 }).length, 1);

  // even if a star got into house.json, the export refuses
  starHouse(s.lib, { id: e.id, kind: 'whoosh', on: true });
  const folder = path.join(s.dir, 'export');
  assert.throws(() => exportHouse({ libraryDir: s.lib, index, house: { version: 2, sounds: [{ id: e.id, kind: 'whoosh' }] }, folder, kinds: null, maxLen: null }), /subscription sound; the house set stays forever-licensed/);

  // apply --write
  const cues = path.join(s.dir, 'cues');
  fs.mkdirSync(cues);
  const sources = path.join(s.dir, 'SOURCES.md');
  fs.writeFileSync(sources, '# Sources\n\n## In the library\n\n- tick.wav | https://x/t | CC0 1.0 | 2026-01-01\n');
  sine(path.join(cues, 'tick.wav'));
  const raw = { name: 'T', fps: 30, width: 1920, height: 1080, beats: [{ scene: 'S1', label: 'A', placeholder: 10 }], sfx: [{ at: '0:07.5', file: 'tick.wav', gain: -9 }] };
  const cutFile = path.join(s.dir, 'cut.json');
  fs.writeFileSync(cutFile, `${JSON.stringify(raw)}\n`);
  const config = { paths: { output: path.join(s.dir, 'out') }, audio: { sfx: { dir: cues, sources, library: s.lib } } };
  const picks = { cut: cutFile, stamp: cutStampOf({ raw, file: cutFile, root: s.dir }), base: raw.sfx, proposed: [{ at: 7.5, id: e.id, gain: -9, pitch: 0 }], updated: '2026-11-13T00:00:00Z' };
  const r = applyPicks({ config, root: s.dir, cutFile, raw, picks, index, write: true, now: NOW });
  assert.equal(r.copies[0].licence, 'Epidemic Sound subscription');
  const line = parseSources(fs.readFileSync(sources, 'utf8')).find((l) => l.file.includes('whoosh'));
  assert.ok(line, 'a SOURCES line');
  assert.equal(line.licence, `Epidemic Sound subscription (epidemic sfx id ${UUID})`);
  assert.equal(line.url, 'https://www.epidemicsound.com/licensing/');
  assert.doesNotMatch(fs.readFileSync(sources, 'utf8'), /null|\|\s*\|/);
});

test('sfx add --kind music refuses and points to yt audio music add', () => {
  const s = cliSetup();
  const r = yt(s.dir, 'add', path.join(s.src, 'Whoosh Fast.wav'), '--source', 'epidemic', '--id', UUID, '--title', 'Song', '--kind', 'music');
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /yt audio music add/);
  assert.equal(fs.existsSync(path.join(s.lib, 'inbox', 'epidemic')), false);
});
