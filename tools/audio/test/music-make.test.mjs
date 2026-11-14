// New versions of a filed track: the stem sum and the longer version with a matched repeat. Temp folders and generated audio only.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { classifyDownload } from '../lib/sfx-inbox.mjs';
import { buildMusicIndex, fileMusicDownloads, loadMusicIndex, musicSourceLine } from '../lib/music-library.mjs';
import { RATE, bandFeatures, decodeStereo, findRepeat, parseStemName, renderRepeat, sumSamples, writeStereoFloat } from '../lib/music-make.mjs';

const AUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'audio.mjs');
const UUID = '838ded4c-3187-3285-ba74-da2a36329eee';
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-music-make-')));
const manifestOf = (lib) => JSON.parse(fs.readFileSync(path.join(lib, 'inbox', 'manifest.json'), 'utf8'));

/** Interleaved stereo: a sum of sines (hz, amp), `sec` long, left and right the same. */
function tones(parts, sec) {
  const n = Math.round(sec * RATE);
  const x = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (const [hz, amp] of parts) v += amp * Math.sin((2 * Math.PI * hz * i) / RATE);
    x[2 * i] = v;
    x[2 * i + 1] = v;
  }
  return x;
}

// a made-up track at 120 BPM (a bar is 2 s): each bar is a chord of four tones of its own
const FREQS = Array.from({ length: 40 }, (_, i) => Math.round(110 * 2 ** (i / 6)));
function chordOf(seed) {
  let s = seed * 9301 + 49297;
  const pick = new Set();
  while (pick.size < 4) {
    s = (s * 9301 + 49297) % 233280;
    pick.add(FREQS[s % FREQS.length]);
  }
  return [...pick].map((hz) => [hz, 0.08]);
}
function barTrack(chords) {
  const bars = chords.map((c) => tones(c, 2));
  const x = new Float32Array(bars.reduce((n, b) => n + b.length, 0));
  let o = 0;
  for (const b of bars) {
    x.set(b, o);
    o += b.length;
  }
  return x;
}
const monoOf = (x) => {
  const m = new Float32Array(x.length / 2);
  for (let i = 0; i < m.length; i++) m[i] = (x[2 * i] + x[2 * i + 1]) / 2;
  return m;
};

test('Epidemic names: a music download carries its artist, a bundle names its stems, a sound effect is as before', () => {
  assert.deepEqual(classifyDownload('ES_Computer Wiz - Marten Moses.wav'), { source: 'epidemic', title: 'Computer Wiz', artist: 'Marten Moses' });
  assert.deepEqual(classifyDownload('ES_Computer Wiz STEMS BASS - Marten Moses.wav'), { source: 'epidemic', title: 'Computer Wiz', artist: 'Marten Moses', stem: 'bass' });
  assert.deepEqual(classifyDownload('ES_Soft Tap - Epidemic Sound (1).mp3'), { source: 'epidemic', title: 'Soft Tap' });
  assert.deepEqual(parseStemName('ES_All Is Good STEMS INSTRUMENTS - Sarah, the Illstrumentalist.wav'), { title: 'All Is Good', stem: 'instruments' });
  assert.equal(parseStemName('ES_Computer Wiz - Marten Moses.wav'), null);
});

test('music inbox leaves a stem in Downloads and says how to file it', () => {
  const d = tmp();
  const downloads = path.join(d, 'Downloads');
  fs.mkdirSync(downloads);
  fs.writeFileSync(path.join(downloads, 'ES_Computer Wiz STEMS DRUMS - Marten Moses.wav'), 'x');
  const r = fileMusicDownloads({ downloads, libraryDir: path.join(d, 'lib'), measure: () => 132 });
  assert.equal(r.filed.length, 0);
  assert.match(r.left[0].why, /the drums stem of Computer Wiz: file the bundle with yt audio music stems/);
  assert.ok(fs.existsSync(path.join(downloads, 'ES_Computer Wiz STEMS DRUMS - Marten Moses.wav')));
});

test('sumSamples adds sample by sample and pads a shorter one with silence', () => {
  assert.deepEqual([...sumSamples([new Float32Array([0.25, 0.5, 0.125, 0]), new Float32Array([0.5, -0.25])])], [0.75, 0.25, 0.125, 0]);
});

test('renderRepeat: the track to the jump, the stretch again, then on to the end; the music after a join is the music after `from`', () => {
  const sec = 10;
  const x = new Float32Array(sec * RATE * 2).map((_, i) => ((i >> 1) % 977) / 977 - 0.5);
  const y = renderRepeat(x, { from: 2, to: 6, repeats: 2, crossfadeSec: 0.4 });
  assert.equal(y.length / 2, (sec + 2 * 4) * RATE);
  const ic = 0.2 * RATE;
  for (const at of [6, 10]) {
    // just after each crossfade: the samples are the track's from `from` + half the crossfade on
    const o = Math.round((at + 0.2) * RATE);
    for (let i = 0; i < 100; i++) assert.equal(y[(o + i) * 2], x[(2 * RATE + ic + i) * 2]);
  }
  // the end of the version is the end of the track
  assert.equal(y.at(-1), x.at(-1));
});

test('findRepeat: on a track with a known repeat, the jump is a whole number of bars inside it, at a near-perfect match', () => {
  // bars 14 to 17 are bars 3 to 6 again: jumping from inside 14..17 back the same place in 3..6 is seamless
  const chords = Array.from({ length: 20 }, (_, i) => chordOf(i + 1));
  for (let k = 0; k < 4; k++) chords[14 + k] = chords[3 + k];
  const x = barTrack(chords);
  const { feat, frames } = bandFeatures(monoOf(x));
  const r = findRepeat({ feat, frames, durSec: 40, bpm: 120, minSimilarity: 0.93, minStretchSec: 10, crossfadeSec: 1.2 });
  assert.equal(r.bars, 11);
  assert.ok(Math.abs(r.to - r.from - 22) < 0.03, `stretch ${r.to - r.from}`);
  assert.ok(r.from >= 6 - 0.03 && r.from <= 11.03, `from ${r.from}`);
  assert.ok(r.similarity >= 0.99, `similarity ${r.similarity}`);
});

test('findRepeat: a track with no good match is refused with the best match found', () => {
  const x = barTrack(Array.from({ length: 20 }, (_, i) => chordOf(i + 1)));
  const { feat, frames } = bandFeatures(monoOf(x));
  assert.throws(
    () => findRepeat({ feat, frames, durSec: 40, bpm: 120, minSimilarity: 0.93, minStretchSec: 10, crossfadeSec: 1.2 }),
    (e) => /no repeat matches well enough: the best is 0\.\d+ for [\d.]+-[\d.]+ s \(\d+ bars\), the minimum is 0\.93/.test(e.message) && e.best.similarity < 0.93,
  );
  assert.throws(() => findRepeat({ feat, frames, durSec: 40, bpm: 120, minSimilarity: 0.93, minStretchSec: 60, crossfadeSec: 1.2 }), /too short for a repeat of 60 s/);
});

// ---- end to end: yt audio music stems and extend on a temp library ----

function cliSetup() {
  const dir = tmp();
  const out = path.join(dir, 'out');
  const lib = path.join(dir, 'lib');
  fs.mkdirSync(path.join(out, 'state'), { recursive: true });
  const extend = { minSimilarity: 0.93, crossfadeSec: 1.2, minStretchSec: 10 };
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: out }, audio: { music: { library: lib, downloads: path.join(dir, 'Downloads'), extend } } }));
  return { dir, lib };
}
// HOME is the temp folder too: a config problem falls back to the default library under ~, and a test must never reach the real one
const yt = (dir, ...args) => {
  const r = spawnSync('node', [AUDIO, 'music', ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, HOME: dir } });
  assert.doesNotMatch(r.stderr, /config problem/);
  return r;
};

test('music stems files a bundle, names a missing stem, and sums the kept stems sample for sample into a new entry', () => {
  const { dir, lib } = cliSetup();
  const bundle = path.join(dir, 'bundle');
  fs.mkdirSync(bundle);
  const parts = { BASS: [[55, 0.2]], DRUMS: [[2000, 0.1]], INSTRUMENTS: [[330, 0.15]], MELODY: [[660, 0.1]] };
  const stems = {};
  for (const [k, p] of Object.entries(parts)) {
    stems[k] = tones(p, 3);
    writeStereoFloat(path.join(bundle, `ES_Test Song STEMS ${k} - Some Artist.wav`), stems[k]);
  }
  writeStereoFloat(path.join(bundle, 'ES_Test Song - Some Artist.wav'), sumSamples(Object.values(stems)));
  const add = yt(dir, 'add', path.join(bundle, 'ES_Test Song - Some Artist.wav'), '--id', UUID, '--title', 'Test Song', '--bpm', '120');
  assert.equal(add.status, 0, add.stderr);
  const [track] = loadMusicIndex(lib).entries;

  const filed = yt(dir, 'stems', track.id, '--from', bundle);
  assert.equal(filed.status, 0, filed.stderr);
  assert.match(filed.stdout, /4 stem\(s\) filed for Test Song: bass, drums, instruments and melody/);
  assert.match(filed.stdout, /skipped: ES_Test Song - Some Artist\.wav/);

  const missing = yt(dir, 'stems', track.id, '--keep', 'bass,vocals');
  assert.notEqual(missing.status, 0);
  assert.match(missing.stderr, /no vocals stem filed for Test Song; filed: bass, drums, instruments and melody/);

  const made = yt(dir, 'stems', track.id, '--keep', 'bass,instruments,melody');
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /made: Test Song \(no drums\) -> ready\/test-song-no-drums-838ded4c\.wav/);
  const rec = manifestOf(lib).find((r) => r.file === 'derived/test-song-no-drums.wav');
  assert.deepEqual(rec.made_from, { entry: track.id, how: 'stems', keep: ['bass', 'instruments', 'melody'], dropped: ['drums'] });
  const got = decodeStereo(path.join(lib, 'inbox', rec.file));
  const want = sumSamples([stems.BASS, stems.INSTRUMENTS, stems.MELODY]);
  assert.equal(got.length, want.length);
  for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) assert.fail(`sample ${i}: ${got[i]} against ${want[i]}`);

  const entry = buildMusicIndex({ libraryDir: lib, previous: loadMusicIndex(lib) }).entries.find((e) => e.file === rec.file);
  assert.equal(entry.title, 'Test Song (no drums)');
  assert.match(musicSourceLine(entry, '2026-11-14'), /^- test-song-no-drums-838ded4c\.wav \| https:\/\/www\.epidemicsound\.com\/licensing\/ \| Epidemic Sound subscription \(made from the bass, instruments and melody stems of epidemic music id 838ded4c-3187-3285-ba74-da2a36329eee\) \| 2026-11-14 \| publish only while subscribed/);

  const again = yt(dir, 'stems', track.id, '--keep', 'bass,instruments,melody');
  assert.notEqual(again.status, 0);
  assert.match(again.stderr, /already exists/);
});

test('music stems refuses a stem of another length and files nothing', () => {
  const { dir, lib } = cliSetup();
  const src = path.join(dir, 'ES_Test Song - Some Artist.wav');
  writeStereoFloat(src, tones([[220, 0.2]], 5));
  assert.equal(yt(dir, 'add', src, '--id', UUID, '--title', 'Test Song').status, 0);
  const [track] = loadMusicIndex(lib).entries;
  const bundle = path.join(dir, 'b');
  fs.mkdirSync(bundle);
  writeStereoFloat(path.join(bundle, 'ES_Test Song STEMS BASS - Some Artist.wav'), tones([[55, 0.2]], 3));
  const r = yt(dir, 'stems', track.id, '--from', bundle);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /the bass stem is 3\.0 s and Test Song is 5\.0 s: it is not this track's stem; nothing was filed/);
  assert.ok(!fs.existsSync(path.join(lib, 'inbox', 'stems', track.id)));
});

test('music extend makes a version at least S long that ends on the track\'s own end, and --epidemic prints the edit steps', () => {
  const { dir, lib } = cliSetup();
  const chords = Array.from({ length: 20 }, (_, i) => chordOf(i + 1));
  for (let k = 0; k < 4; k++) chords[14 + k] = chords[3 + k];
  const src = path.join(dir, 'ES_Bar Song - Some Artist.wav');
  writeStereoFloat(src, barTrack(chords));
  const plain = path.join(dir, 'ES_Plain Song - Some Artist.wav');
  writeStereoFloat(plain, tones([[220, 0.2]], 4));
  assert.equal(yt(dir, 'add', plain, '--id', UUID, '--title', 'Plain Song').status, 0);
  const add = yt(dir, 'add', src, '--id', UUID, '--title', 'Bar Song', '--bpm', '120');
  assert.equal(add.status, 0, add.stderr);
  const entries = loadMusicIndex(lib).entries;
  const track = entries.find((e) => e.title === 'Bar Song');
  const refused = yt(dir, 'extend', entries.find((e) => e.title === 'Plain Song').id, '--sec', '70');
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /no BPM recorded for Plain Song/);

  const r = yt(dir, 'extend', track.id, '--sec', '70');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /made: Bar Song \(1:24\) -> ready\/bar-song-1-24-838ded4c\.wav, 84\.0 s/);
  assert.match(r.stdout, /\(11 bars, match (?:1\.000|0\.99\d)\) 2 times, with 1\.2 s crossfades/);
  const rec = manifestOf(lib).find((x) => x.file === 'derived/bar-song-1-24.wav');
  assert.equal(rec.made_from.how, 'extend');
  assert.match(rec.licence_proof, /^made from epidemic music id 838ded4c-3187-3285-ba74-da2a36329eee: Bar Song with [\d.]+-[\d.]+ s repeated 2 times$/);
  const y = decodeStereo(path.join(lib, 'inbox', rec.file));
  assert.ok(y.length / 2 / RATE >= 70);
  // the version is made from the ready file, and its last sample is the ready file's last
  const x = decodeStereo(path.join(lib, track.ready));
  assert.equal(y.at(-1), x.at(-1));

  const ep = yt(dir, 'extend', track.id, '--sec', '320', '--epidemic');
  assert.equal(ep.status, 0, ep.stderr);
  assert.match(ep.stdout, /EditRecording with recording 838ded4c-3187-3285-ba74-da2a36329eee and a length of 320 s \(Epidemic edits are at most 300 s/);
  assert.match(ep.stdout, /yt audio music add <the edit file> --id <the edit's id> --title "Bar Song \(edit\)" --edit-of 838ded4c-3187-3285-ba74-da2a36329eee --target-sec 300/);
});
