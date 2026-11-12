// House export, over temp folders only. Sounds are lavfi sines; the recording state is a fake state file.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { exportHouse } from '../lib/sfx-house-export.mjs';
import { INDEX_VERSION } from '../lib/sfx-library.mjs';
import { cutToWav48 } from '../lib/sfx-picks.mjs';
import { RECORDING } from '../sfx.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-house-export-')));

function sine(file, { dur, rate = 44100 }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${dur}:sample_rate=${rate}`, file]);
  assert.equal(r.status, 0, String(r.stderr));
}
const probe = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=sample_rate:format=duration,format_name', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout);
  return { rate: Number(j.streams[0].sample_rate), dur: Number(j.format.duration), format: j.format.format_name };
};
const entry = (o) => ({ source: 'kenney', pack: 'p', licence: 'CC0 1.0', licenceUrl: 'https://x/l', pageUrl: 'https://x/p', peakDb: -6, region: null, ...o });

function setup() {
  const lib = path.join(tmp(), 'lib');
  sine(path.join(lib, 'inbox', 'a', 'long.wav'), { dur: 6 });
  sine(path.join(lib, 'inbox', 'a', 'beep.ogg'), { dur: 0.3 });
  sine(path.join(lib, 'inbox', 'a', 'cd.wav'), { dur: 0.4, rate: 44100 });
  sine(path.join(lib, 'inbox', 'a', 'ok.wav'), { dur: 0.5, rate: 48000 });
  const entries = [
    entry({ id: 'e1', file: 'a/beep.ogg', durSec: 0.3 }),
    entry({ id: 'e2', file: 'a/long.wav', durSec: 2, region: { start: 1, end: 3 }, pageUrl: '' }),
    entry({ id: 'e3', file: 'a/cd.wav', durSec: 0.4 }),
    entry({ id: 'e4', file: 'a/ok.wav', durSec: 0.5 }),
  ];
  const house = { version: 2, sounds: [{ id: 'e2', kind: 'tap' }, { id: 'e1', kind: 'tap' }, { id: 'e3', kind: 'swish' }] };
  return { libraryDir: lib, index: { version: INDEX_VERSION, entries }, house, folder: path.join(tmp(), 'out'), now: new Date('2026-11-13T10:00:00Z') };
}
const names = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null);

test('export writes kind-n wav files in star order with a SOURCES line each', () => {
  const s = setup();
  const r = exportHouse(s);
  assert.deepEqual(r.files.map((f) => [f.name, f.id]), [['tap-1.wav', 'e2'], ['tap-2.wav', 'e1'], ['swish-1.wav', 'e3']]);
  assert.deepEqual(names(s.folder), ['SOURCES.md', 'swish-1.wav', 'tap-1.wav', 'tap-2.wav']);
  for (const f of r.files) {
    const p = probe(path.join(s.folder, f.name));
    assert.equal(p.rate, 48000, f.name);
    assert.match(p.format, /wav/);
  }
  assert.ok(Math.abs(probe(path.join(s.folder, 'tap-1.wav')).dur - 2) < 0.02);
  const lines = fs.readFileSync(path.join(s.folder, 'SOURCES.md'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], '- tap-1.wav | https://x/l | CC0 1.0 | 2026-11-13 | library e2 (a/long.wav)');
  assert.equal(lines[1], '- tap-2.wav | https://x/p | CC0 1.0 | 2026-11-13 | library e1 (a/beep.ogg)');
  assert.match(lines[2], /^- swish-1\.wav \| .+ \| .+ \| \d{4}-\d{2}-\d{2} \| library e3 \(a\/cd\.wav\)$/);
  assert.equal(r.sources, `${lines.join('\n')}\n`);
});

test('a 48 kHz wav is copied whole', () => {
  const s = setup();
  s.house = { version: 2, sounds: [{ id: 'e4', kind: 'pop' }] };
  let calls = 0;
  exportHouse({ ...s, run: (...a) => (calls++, spawnSync(...a)) });
  assert.equal(calls, 0);
  assert.deepEqual(fs.readFileSync(path.join(s.folder, 'pop-1.wav')), fs.readFileSync(path.join(s.libraryDir, 'inbox', 'a', 'ok.wav')));
});

test('--kinds limits the export and numbering has no gaps', () => {
  const s = setup();
  const r = exportHouse({ ...s, kinds: ['swish'] });
  assert.deepEqual(r.files.map((f) => f.name), ['swish-1.wav']);
  assert.deepEqual(names(s.folder), ['SOURCES.md', 'swish-1.wav']);
});

test('--max-len names longer sounds and trims nothing', () => {
  const s = setup();
  const r = exportHouse({ ...s, maxLen: 0.2 });
  assert.deepEqual(r.files.map((f) => f.overMax), [true, true, true]);
  const r2 = exportHouse({ ...setup(), maxLen: 1 });
  assert.deepEqual(r2.files.map((f) => f.overMax), [true, false, false]);
  assert.ok(Math.abs(probe(path.join(s.folder, 'tap-1.wav')).dur - 2) < 0.02);
});

test('the same sound under two kinds is written once per kind', () => {
  const s = setup();
  s.house = { version: 2, sounds: [{ id: 'e1', kind: 'tap' }, { id: 'e1', kind: 'click' }] };
  const r = exportHouse(s);
  assert.deepEqual(r.files.map((f) => f.name), ['tap-1.wav', 'click-1.wav']);
});

function refuses(mut, pattern, { kinds = null, prepare } = {}) {
  const s = setup();
  fs.mkdirSync(s.folder, { recursive: true });
  prepare?.(s);
  mut?.(s);
  const before = names(s.folder);
  assert.throws(() => exportHouse({ ...s, kinds }), pattern);
  assert.deepEqual(names(s.folder), before);
}

test('refusals leave the folder exactly as it was', () => {
  refuses(null, /already holds tap-1\.ogg/, { prepare: (s) => fs.writeFileSync(path.join(s.folder, 'tap-1.ogg'), 'x') });
  refuses(null, /already holds SOURCES\.md/, { prepare: (s) => fs.writeFileSync(path.join(s.folder, 'SOURCES.md'), 'x') });
  refuses((s) => { s.index.entries = s.index.entries.filter((e) => e.id !== 'e1'); }, /tap: e1 is no longer in the library; unstar it in yt audio sfx house/);
  refuses((s) => { s.index.entries[2].licence = 'Sonniss Subscription'; }, /swish: cd\.wav is a subscription sound; the house set stays forever-licensed/);
  refuses((s) => { s.house.sounds.push({ id: 'e4', kind: null }, { id: 'e1', kind: null }); }, /2 starred sounds have no kind yet; give them one in yt audio sfx house/);
  refuses(null, /no house sounds of kind fail/, { kinds: ['swish', 'fail'] });
  refuses(null, /nothing starred for fail/, { kinds: ['fail'], prepare: (s) => { s.house = { version: 2, sounds: [] }; } });
});

test('a folder inside a git repo is refused, and kind-null stars are fine when --kinds is given', () => {
  const s = setup();
  const repo = tmp();
  fs.mkdirSync(path.join(repo, '.git'));
  assert.throws(() => exportHouse({ ...s, folder: path.join(repo, 'sounds') }), /inside a git repo/);
  assert.equal(fs.existsSync(path.join(repo, 'sounds')), false);
  s.house.sounds.push({ id: 'e4', kind: null });
  assert.deepEqual(exportHouse({ ...s, kinds: ['swish'] }).files.map((f) => f.name), ['swish-1.wav']);
});

const escRe = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('a kind in house.json that is not a safe name is refused, writing nothing', () => {
  for (const bad of ['../x', '', 'Tap']) {
    const s = setup();
    s.house.sounds.push({ id: 'e4', kind: bad });
    assert.throws(() => exportHouse(s), new RegExp(`house\\.json has a kind "${bad.replace('.', '\\.')}" that is not a safe name; fix it in ${escRe(path.join(s.libraryDir, 'house.json'))}`));
    assert.equal(fs.existsSync(s.folder), false);
  }
});

test('a render failure half way leaves the folder exactly as it was, with no file and no part', () => {
  const s = setup();
  fs.mkdirSync(s.folder, { recursive: true });
  fs.writeFileSync(path.join(s.folder, 'keep.txt'), 'x');
  let n = 0;
  const run = (...a) => (++n === 3 ? { status: 1, stderr: 'boom' } : spawnSync(...a));
  assert.throws(() => exportHouse({ ...s, run }), /boom/);
  assert.deepEqual(names(s.folder), ['keep.txt']);
});

test('a link failure after some files are linked removes the parts and names what was written', () => {
  const s = setup();
  fs.mkdirSync(s.folder, { recursive: true });
  let n = 0;
  const link = (a, b) => {
    if (++n === 2) throw Object.assign(new Error('disk says no'), { code: 'EIO' });
    fs.linkSync(a, b);
  };
  assert.throws(() => exportHouse({ ...s, link }), (e) => /disk says no/.test(e.message) && /tap-1\.wav/.test(e.message));
  assert.deepEqual(names(s.folder), ['tap-1.wav']);
});

test('a link that the drive does not support falls back to a copy', () => {
  const s = setup();
  const link = () => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' });
  };
  const r = exportHouse({ ...s, link });
  assert.equal(r.files.length, 3);
  assert.deepEqual(names(s.folder), ['SOURCES.md', 'swish-1.wav', 'tap-1.wav', 'tap-2.wav']);
  assert.equal(probe(path.join(s.folder, 'tap-2.wav')).rate, 48000);
});

test('a folder that is a symlink into a git repo is refused, writing nothing', () => {
  const s = setup();
  const repo = tmp();
  fs.mkdirSync(path.join(repo, '.git'));
  fs.mkdirSync(path.join(repo, 'assets'));
  const link = path.join(tmp(), 'sounds');
  fs.symlinkSync(path.join(repo, 'assets'), link);
  assert.throws(() => exportHouse({ ...s, folder: link }), /inside a git repo/);
  assert.deepEqual(fs.readdirSync(path.join(repo, 'assets')), []);
  // a folder that does not exist yet under such a link is refused too
  assert.throws(() => exportHouse({ ...s, folder: path.join(link, 'new') }), /inside a git repo/);
  assert.deepEqual(fs.readdirSync(path.join(repo, 'assets')), []);
});

test('a planted part file, even a symlink, is refused and nothing it points to changes', () => {
  const s = setup();
  fs.mkdirSync(s.folder, { recursive: true });
  const victim = path.join(tmp(), 'victim.wav');
  fs.writeFileSync(victim, 'precious');
  fs.symlinkSync(victim, path.join(s.folder, '.tap-1.wav.part.wav'));
  const before = names(s.folder);
  assert.throws(() => exportHouse(s), /\.tap-1\.wav\.part\.wav/);
  assert.equal(fs.readFileSync(victim, 'utf8'), 'precious');
  assert.deepEqual(names(s.folder), before);
  assert.ok(fs.lstatSync(path.join(s.folder, '.tap-1.wav.part.wav')).isSymbolicLink());
});

test('a starred sound whose file is gone is refused before anything is written', () => {
  const s = setup();
  fs.rmSync(path.join(s.libraryDir, 'inbox', 'a', 'cd.wav'));
  assert.throws(() => exportHouse(s), /swish: cd\.wav has no file in the library right now \(a\/cd\.wav\); check the library drive, or unstar it in yt audio sfx house/);
  assert.equal(fs.existsSync(s.folder), false);
});

test('cutToWav48 with overwrite false fails on an existing file and leaves it unchanged', () => {
  const s = setup();
  const out = path.join(tmp(), 'o.wav');
  fs.writeFileSync(out, 'mine');
  const r = cutToWav48({ src: path.join(s.libraryDir, 'inbox', 'a', 'cd.wav'), out, overwrite: false });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /already exists/);
  assert.equal(fs.readFileSync(out, 'utf8'), 'mine');
  const ok = cutToWav48({ src: path.join(s.libraryDir, 'inbox', 'a', 'cd.wav'), out: path.join(tmp(), 'n.wav'), overwrite: false });
  assert.equal(ok.status, 0);
});

test('a failure on the first file removes the folder it made', () => {
  const s = setup();
  assert.throws(() => exportHouse({ ...s, run: () => ({ status: 1, stderr: 'boom' }) }), /boom/);
  assert.equal(fs.existsSync(s.folder), false);
});

function cli({ recording = false, args }) {
  const dir = tmp();
  const out = path.join(dir, 'out');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  if (recording) fs.writeFileSync(path.join(out, 'state', 'recording.json'), '{}');
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { sfx: { library: path.join(dir, 'lib') } } }));
  return spawnSync('node', [AUDIO, 'sfx', 'house', 'export', ...args], { cwd: dir, encoding: 'utf8' });
}

test('the command with no folder prints the usage', () => {
  const r = cli({ args: [] });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /usage: yt audio sfx house export <folder> \[--kinds a,b\] \[--max-len S\]/);
});

test('the command refuses while OBS records', () => {
  const r = cli({ recording: true, args: [path.join(tmp(), 'x')] });
  assert.notEqual(r.status, 0);
  assert.ok(r.stderr.includes(RECORDING), r.stderr);
});

test('SOURCES carries the local date, not the UTC one', () => {
  const was = process.env.TZ;
  process.env.TZ = 'Asia/Tashkent'; // UTC+5: 00:30 on the 13th here is still the 12th in UTC
  try {
    const s = setup();
    exportHouse({ ...s, now: new Date(2026, 10, 13, 0, 30) });
    assert.match(fs.readFileSync(path.join(s.folder, 'SOURCES.md'), 'utf8'), / \| 2026-11-13 \| /);
  } finally {
    if (was === undefined) delete process.env.TZ;
    else process.env.TZ = was;
  }
});

test('a pipe or a newline in a licence stays on one SOURCES line', () => {
  const s = setup();
  s.index.entries[0].licence = 'CC0 1.0 | custom\nterms';
  s.index.entries[0].pageUrl = 'https://x/p|q';
  exportHouse(s);
  const lines = fs.readFileSync(path.join(s.folder, 'SOURCES.md'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '- tap-2.wav | https://x/p q | CC0 1.0   custom terms | 2026-11-13 | library e1 (a/beep.ogg)');
});

test('the export checks the licence record itself and the index version, writing nothing', () => {
  refuses((s) => { s.index.entries[0].licence = ''; }, /tap: beep\.ogg has an incomplete licence record \(licence record incomplete\); run yt audio sfx index again/);
  refuses((s) => { Object.assign(s.index.entries[0], { source: 'freesound', licence: 'CC BY 4.0' }); }, /tap: beep\.ogg has an incomplete licence record \(Freesound sound is not CC0\); run yt audio sfx index again/);
  refuses((s) => { Object.assign(s.index.entries[0], { pageUrl: '', licenceUrl: '' }); }, /incomplete licence record/);
  refuses((s) => { s.index.version = 1; }, /the library index is from an older version; run yt audio sfx index again/);
  refuses((s) => { delete s.index.version; }, /the library index is from an older version/);
});

test('a copy that fails half way leaves no half file', () => {
  const s = setup();
  s.house = { version: 2, sounds: [{ id: 'e1', kind: 'tap' }] };
  const link = () => {
    throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' });
  };
  const copy = (src, dst, flags) => {
    if (!/\.part\.wav$/.test(dst)) {
      fs.writeFileSync(dst, 'half');
      throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    }
    fs.copyFileSync(src, dst, flags);
  };
  assert.throws(() => exportHouse({ ...s, link, copy }), /could not write tap-1\.wav: disk full/);
  assert.deepEqual(names(s.folder), []);
});
