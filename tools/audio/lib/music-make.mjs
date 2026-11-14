// New versions of a filed track, made here from what Epidemic gave: a sum of some of its stems (yt audio music stems) and a
// longer version that repeats a long stretch from a matched bar (yt audio music extend). Each is a library entry of its own,
// with a licence record that names the recording it is made from, so its SOURCES line says so.
//
//   <library>/inbox/stems/<entry id>/   the stems of a track, copied as they came (never changed)
//   <library>/inbox/derived/            the made versions, float WAV, written once; converted to ready/ like a download
//
// Subtracting a stem from the full mix is never offered: Epidemic's full mix is mastered, so the mix is not the sum of its
// stems, and nes-rebuild episode 1 found the drums 3 dB louder after subtracting them. Summing the other stems works.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { EPIDEMIC_LICENCE, EPIDEMIC_LICENCE_URL, classifyDownload, sameBytes } from './sfx-inbox.mjs';
import { PLAYABLE } from './sfx-library.mjs';
import { localDate } from './sfx-picks.mjs';
import { MUSIC_DEFAULTS, addDerived } from './music-library.mjs';

export const RATE = 48000;

/** The stem a bundle file holds ({ title, stem: 'bass' }), or null for any other file (the full mix is not a stem). */
export function parseStemName(name) {
  const c = classifyDownload(name);
  return c?.source === 'epidemic' && c.stem ? { title: c.title, stem: c.stem } : null;
}

const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** A list of names as words: "bass", "bass and melody", "bass, instruments and melody". */
export const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

// ---- samples ----

/** A file as 48 kHz stereo float samples, interleaved (left, right, left, ...). */
export function decodeStereo(file, run = spawnSync) {
  const r = run('ffmpeg', ['-v', 'error', '-i', file, '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { maxBuffer: 2 ** 31 - 1 });
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim().split('\n').slice(-2).join(' ')}`);
  const b = r.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 8)));
}

/** Writes interleaved stereo float samples as a 48 kHz 32-bit float WAV, via a part file; an existing file is refused. */
export function writeStereoFloat(file, samples) {
  if (fs.existsSync(file)) throw new Error(`${file} already exists; a made version is written once`);
  const data = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(3, 20); // IEEE float
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 8, 28);
  h.writeUInt16LE(8, 32);
  h.writeUInt16LE(32, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  const part = `${file}.part`;
  try {
    fs.writeFileSync(part, Buffer.concat([h, data]));
    fs.linkSync(part, file); // EEXIST if another writer got there first: never replaces
  } finally {
    fs.rmSync(part, { force: true });
  }
}

// ---- stems ----

const stemsDir = (libraryDir, entry) => path.join(libraryDir, 'inbox', 'stems', entry.id);

/** The stems filed for a track: Map(stem -> absolute file). */
export function filedStems(libraryDir, entry) {
  const dir = stemsDir(libraryDir, entry);
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const n of fs.readdirSync(dir).sort()) {
    const p = parseStemName(n);
    if (p && !out.has(p.stem)) out.set(p.stem, path.join(dir, n));
  }
  return out;
}

/** The sound files of a bundle: a .zip (unpacked into a new temp folder, paths dropped), a folder, or one file. */
function bundleFiles(from, run) {
  if (!fs.existsSync(from)) throw new Error(`${from} does not exist`);
  if (fs.statSync(from).isDirectory()) return { files: fs.readdirSync(from).filter((n) => PLAYABLE.test(n)).map((n) => path.join(from, n)), cleanup: () => {} };
  if (/\.zip$/i.test(from)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-stems-'));
    const cleanup = () => fs.rmSync(dir, { recursive: true, force: true });
    const r = run('unzip', ['-j', '-q', '-o', from, '-d', dir], { encoding: 'utf8' });
    if (r.error || r.status !== 0) {
      cleanup();
      throw new Error(`could not unpack ${from}: ${r.error?.message ?? String(r.stderr).trim()}`);
    }
    return { files: fs.readdirSync(dir).filter((n) => PLAYABLE.test(n)).map((n) => path.join(dir, n)), cleanup };
  }
  return { files: [from], cleanup: () => {} };
}

/**
 * Copies the stems in `from` (Epidemic's bundle .zip, a folder, or one stem file) into inbox/stems/<entry id>/. Every stem must be
 * as long as the track (within 0.5 s), or nothing is copied: a stem of another track or another edit is refused. The full mix and
 * other files in the bundle are skipped. A stem already filed (same bytes) is skipped. Returns { filed: [stem], skipped: [name] }.
 */
export function fileStems({ libraryDir, entry, from, measure, run = spawnSync }) {
  const { files, cleanup } = bundleFiles(from, run);
  try {
    const stems = [];
    const skipped = [];
    for (const f of files) {
      const p = parseStemName(path.basename(f));
      if (!p) skipped.push(path.basename(f));
      else stems.push({ ...p, file: f });
    }
    if (!stems.length) throw new Error(`no stems in ${from}: Epidemic names them "ES_<title> STEMS <BASS|DRUMS|...> - <artist>.wav"`);
    for (const s of stems) {
      const sec = measure(s.file);
      if (!(Math.abs(sec - entry.durSec) <= 0.5)) throw new Error(`the ${s.stem} stem is ${sec.toFixed(1)} s and ${entry.title} is ${entry.durSec.toFixed(1)} s: it is not this track's stem; nothing was filed`);
    }
    const dir = stemsDir(libraryDir, entry);
    fs.mkdirSync(dir, { recursive: true });
    const filed = [];
    for (const s of stems) {
      if (sameBytes(dir, s.file)) {
        skipped.push(path.basename(s.file));
        continue;
      }
      fs.copyFileSync(s.file, path.join(dir, path.basename(s.file)), fs.constants.COPYFILE_EXCL);
      filed.push(s.stem);
    }
    return { filed, skipped };
  } finally {
    cleanup();
  }
}

/** Sums interleaved sample arrays sample by sample; a shorter one counts as silence after its end. */
export function sumSamples(list) {
  const n = Math.max(...list.map((x) => x.length));
  const out = new Float32Array(n);
  for (const x of list) for (let i = 0; i < x.length; i++) out[i] += x[i];
  return out;
}

const needsId = (entry) => {
  if (!entry.epidemicId) throw new Error(`${entry.title} has no Epidemic id yet: record it with yt audio music add <file> --id <uuid> --title "${entry.title}" first`);
};

/**
 * Sums the kept stems of a filed track into a new library entry: inbox/derived/<name>.wav, named by `as` or by the title,
 * "<title> (no <the stems left out>)". Its record names the recording and the stems it is made from. Returns the derived record.
 */
export function makeFromStems({ libraryDir, entry, keep, as = null, peakDb = MUSIC_DEFAULTS.peakDb, now = new Date(), decode = decodeStereo, convert }) {
  needsId(entry);
  const stems = filedStems(libraryDir, entry);
  if (!stems.size) throw new Error(`no stems filed for ${entry.title}: download its stem bundle and run yt audio music stems ${entry.id} --from <bundle.zip>`);
  const missing = keep.filter((k) => !stems.has(k));
  if (missing.length) throw new Error(`no ${andList(missing)} stem filed for ${entry.title}; filed: ${andList([...stems.keys()])}`);
  if (new Set(keep).size !== keep.length) throw new Error('--keep names a stem twice');
  const dropped = [...stems.keys()].filter((k) => !keep.includes(k));
  if (!dropped.length) throw new Error(`--keep names every filed stem of ${entry.title}: the sum would be the track itself`);
  const title = as ?? `${entry.title} (no ${andList(dropped)})`;
  const name = slug(title);
  if (!name) throw new Error('--as needs letters or digits');
  const sum = sumSamples(keep.map((k) => decode(stems.get(k))));
  const dir = path.join(libraryDir, 'inbox', 'derived');
  fs.mkdirSync(dir, { recursive: true });
  const file = `derived/${name}.wav`;
  writeStereoFloat(path.join(libraryDir, 'inbox', file), sum);
  return addDerived({
    libraryDir,
    record: derivedRecord(entry, {
      file,
      title,
      proof: `made from the ${andList(keep)} stems of epidemic music id ${entry.epidemicId}`,
      madeFrom: { entry: entry.id, how: 'stems', keep, dropped },
      now,
    }),
    peakDb,
    convert,
  });
}

function derivedRecord(entry, { file, title, proof, madeFrom, now }) {
  return {
    file,
    source: 'epidemic',
    pack_or_category: 'epidemic-music',
    licence: EPIDEMIC_LICENCE,
    licence_url: EPIDEMIC_LICENCE_URL,
    page_url: null,
    licence_proof: proof,
    epidemic_id: entry.epidemicId,
    title,
    fetched: localDate(now),
    made_from: madeFrom,
    ready: null,
    bpm: entry.bpm ?? null,
    moods: entry.moods ?? [],
    genres: entry.genres ?? [],
    edit_of: null,
    target_sec: null,
    trim_db: null,
  };
}

// ---- extend: the matched repeat ----

/** An in-place radix-2 FFT of re/im (length a power of two). */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

// the measure nes-rebuild episode 1 used for its long repeat: 40 log-spaced band energies from 40 Hz to 12 kHz in 20 ms frames
export const FRAME_SEC = 0.02;
const WIN = 4096;
const BANDS = 40;

/** Log band energies of mono samples: { feat: Float32Array(frames * BANDS), frames }. */
export function bandFeatures(mono, rate = RATE) {
  const hop = Math.round(FRAME_SEC * rate);
  const frames = Math.max(0, Math.floor((mono.length - WIN) / hop) + 1);
  const hann = new Float64Array(WIN).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WIN - 1)));
  const edges = Array.from({ length: BANDS + 1 }, (_, i) => 40 * (12000 / 40) ** (i / BANDS));
  const binOf = (hz) => Math.ceil((hz * WIN) / rate);
  const lo = edges.slice(0, -1).map(binOf);
  const hi = edges.slice(1).map(binOf);
  const feat = new Float32Array(frames * BANDS);
  const re = new Float64Array(WIN);
  const im = new Float64Array(WIN);
  for (let f = 0; f < frames; f++) {
    const o = f * hop;
    for (let i = 0; i < WIN; i++) {
      re[i] = mono[o + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let b = 0; b < BANDS; b++) {
      let s = 0;
      for (let k = lo[b]; k < hi[b]; k++) s += Math.hypot(re[k], im[k]);
      feat[f * BANDS + b] = Math.log(s + 1e-6);
    }
  }
  return { feat, frames };
}

const LOOK_SEC = 3; // what plays in the 3 s after each point is compared

/** How alike the music sounds in the LOOK_SEC after frames ia and ib: the correlation of their band energies, -1 to 1. */
function similarity(feat, ia, ib, look) {
  const n = look * BANDS;
  const pa = ia * BANDS;
  const pb = ib * BANDS;
  let sa = 0;
  let sb = 0;
  for (let i = 0; i < n; i++) {
    sa += feat[pa + i];
    sb += feat[pb + i];
  }
  const ma = sa / n;
  const mb = sb / n;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < n; i++) {
    const x = feat[pa + i] - ma;
    const y = feat[pb + i] - mb;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return dot / (Math.sqrt(na * nb) + 1e-9);
}

/**
 * The repeat for a longer version: the jump goes from `to` back to `from`, a whole number of bars earlier (bars of 4 beats at
 * `bpm`), where the music after both points sounds most alike. Of the stretches at least minStretchSec long whose match is
 * minSimilarity or more, the longest wins (then the best match). Both points leave room for half the crossfade and the
 * comparison; the jump is before the end, so the version still ends on the track's own ending.
 * Returns { from, to, bars, similarity } in seconds, or throws with the best match found.
 */
export function findRepeat({ feat, frames, durSec, bpm, minSimilarity, minStretchSec, crossfadeSec }) {
  const bar = 240 / bpm;
  const look = Math.round(LOOK_SEC / FRAME_SEC);
  const fr = (t) => Math.round(t / FRAME_SEC);
  const first = Math.max(fr(crossfadeSec / 2), 1);
  const lastTo = Math.min(frames - look - 1, fr(durSec - LOOK_SEC - crossfadeSec));
  const minBars = Math.max(1, Math.ceil(minStretchSec / bar - 1e-9));
  const best = { similarity: -Infinity };
  let good = null;
  const better = (c, o) => !o || c.bars > o.bars || (c.bars === o.bars && c.similarity > o.similarity);
  const consider = (ia, k) => {
    const ib = fr(ia * FRAME_SEC + k * bar);
    if (ib > lastTo) return;
    const s = similarity(feat, ia, ib, look);
    const c = { ia, ib, bars: k, similarity: s };
    if (s > best.similarity) Object.assign(best, c);
    if (s >= minSimilarity && better(c, good)) good = c;
  };
  // a coarse pass every 0.1 s, then every frame around the winner
  for (let ia = first; ia <= lastTo; ia += 5) for (let k = minBars; ia * FRAME_SEC + k * bar <= lastTo * FRAME_SEC; k++) consider(ia, k);
  if (good) {
    const { ia: a0, bars } = good;
    for (let ia = Math.max(first, a0 - 5); ia <= a0 + 5; ia++) {
      const ib = fr(ia * FRAME_SEC + bars * bar);
      if (ib > lastTo) continue;
      const s = similarity(feat, ia, ib, look);
      if (s > good.similarity) good = { ia, ib, bars, similarity: s };
    }
  }
  const out = (c) => ({ from: c.ia * FRAME_SEC, to: c.ib * FRAME_SEC, bars: c.bars, similarity: Math.round(c.similarity * 1000) / 1000 });
  if (good) return out(good);
  if (!Number.isFinite(best.similarity)) throw Object.assign(new Error(`the track is too short for a repeat of ${minStretchSec} s or more`), { best: null });
  const b = out(best);
  throw Object.assign(new Error(`no repeat matches well enough: the best is ${b.similarity} for ${b.from.toFixed(1)}-${b.to.toFixed(1)} s (${b.bars} bars), the minimum is ${minSimilarity} (audio.music.extend.minSimilarity)`), { best: b });
}

/** Moves `to` by up to 15 ms so the samples after it line up with those after `from` (the BPM is never exact). */
export function finePhase(mono, from, to, rate = RATE) {
  const ia = Math.round(from * rate);
  const ib = Math.round(to * rate);
  const w = Math.min(Math.round(0.5 * rate), mono.length - ib - Math.round(0.015 * rate) - 1, mono.length - ia - 1);
  if (w <= 0) return to;
  const n = Math.round(0.015 * rate);
  let best = -Infinity;
  let shift = 0;
  for (let d = -n; d <= n; d += 4) {
    if (ib + d < 0) continue;
    let s = 0;
    for (let i = 0; i < w; i++) s += mono[ia + i] * mono[ib + d + i];
    if (s > best) {
      best = s;
      shift = d;
    }
  }
  return (ib + shift) / rate;
}

/**
 * The longer version, as interleaved stereo samples: the track up to `to`, then from `from` again, `repeats` times, then on to
 * its end. Each jump is an equal-power crossfade of crossfadeSec centred on it.
 */
export function renderRepeat(x, { from, to, repeats, crossfadeSec, rate = RATE }) {
  const ia = Math.round(from * rate);
  const ib = Math.round(to * rate);
  const ic = Math.round((crossfadeSec / 2) * rate);
  const frames = x.length / 2;
  if (ia - ic < 0 || ib + ic > frames || ib - ia <= 2 * ic) throw new Error('the repeat leaves no room for its crossfade');
  const stretch = ib - ia;
  const total = frames + repeats * stretch;
  const y = new Float32Array(total * 2);
  let o = 0;
  const copy = (s, e) => {
    y.set(x.subarray(s * 2, e * 2), o * 2);
    o += e - s;
  };
  copy(0, ib - ic);
  for (let r = 0; r < repeats; r++) {
    for (let i = 0; i < 2 * ic; i++) {
      const t = (i + 0.5) / (2 * ic);
      const gOut = Math.sqrt(1 - t);
      const gIn = Math.sqrt(t);
      for (let c = 0; c < 2; c++) y[(o + i) * 2 + c] = x[(ib - ic + i) * 2 + c] * gOut + x[(ia - ic + i) * 2 + c] * gIn;
    }
    o += 2 * ic;
    copy(ia + ic, r + 1 < repeats ? ib - ic : frames);
  }
  return y;
}

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/**
 * A version of a filed track at least `sec` long, as a new library entry (inbox/derived/<name>.wav, named by `as` or by the title,
 * "<title> (m:ss)"):
 * the track with one long stretch repeated from a matched bar (findRepeat), as often as needed. Needs the track's BPM.
 * Returns { record, repeat: { from, to, bars, similarity }, repeats, durSec }.
 */
export function makeLonger({ libraryDir, entry, sec, as = null, settings, peakDb = MUSIC_DEFAULTS.peakDb, now = new Date(), decode = decodeStereo, convert }) {
  needsId(entry);
  if (!(entry.bpm > 0)) throw new Error(`no BPM recorded for ${entry.title}: the repeat needs its bar length; record it with yt audio music add <file> --id ${entry.epidemicId} --title "${entry.title}" --bpm N`);
  if (entry.durSec >= sec) throw new Error(`${entry.title} is already ${entry.durSec.toFixed(1)} s, at least ${sec} s`);
  if (as !== null && !slug(as)) throw new Error('--as needs letters or digits');
  const x = decode(path.join(libraryDir, entry.ready));
  const durSec = x.length / 2 / RATE;
  const mono = new Float32Array(x.length / 2);
  for (let i = 0; i < mono.length; i++) mono[i] = (x[2 * i] + x[2 * i + 1]) / 2;
  const { feat, frames } = bandFeatures(mono);
  const repeat = findRepeat({ feat, frames, durSec, bpm: entry.bpm, minSimilarity: settings.minSimilarity, minStretchSec: settings.minStretchSec, crossfadeSec: settings.crossfadeSec });
  repeat.to = Math.round(finePhase(mono, repeat.from, repeat.to) * 1000) / 1000;
  repeat.from = Math.round(repeat.from * 1000) / 1000;
  const stretch = repeat.to - repeat.from;
  const repeats = Math.max(1, Math.ceil((sec - durSec) / stretch - 1e-9));
  const title = as ?? `${entry.title} (${mmss(durSec + repeats * stretch)})`;
  const file = `derived/${slug(title)}.wav`;
  if (fs.existsSync(path.join(libraryDir, 'inbox', file))) throw new Error(`${file} already exists in the library; give another name with --as`);
  const y = renderRepeat(x, { from: repeat.from, to: repeat.to, repeats, crossfadeSec: settings.crossfadeSec });
  fs.mkdirSync(path.join(libraryDir, 'inbox', 'derived'), { recursive: true });
  writeStereoFloat(path.join(libraryDir, 'inbox', file), y);
  const times = repeats === 1 ? 'once' : `${repeats} times`;
  const record = addDerived({
    libraryDir,
    record: derivedRecord(entry, {
      file,
      title,
      proof: `made from epidemic music id ${entry.epidemicId}: ${entry.title} with ${repeat.from.toFixed(1)}-${repeat.to.toFixed(1)} s repeated ${times}`,
      madeFrom: { entry: entry.id, how: 'extend', from: repeat.from, to: repeat.to, bars: repeat.bars, similarity: repeat.similarity, repeats, crossfadeSec: settings.crossfadeSec },
      now,
    }),
    peakDb,
    convert,
  });
  return { record, repeat, repeats, durSec: y.length / 2 / RATE };
}
