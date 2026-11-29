// The music library: Epidemic Sound tracks outside the repo, each with a licence record, converted once to 48 kHz stereo
// 24-bit PCM that never clips, so the preview, the studio and Resolve all play the same file.
//
//   <library>/inbox/epidemic/     the downloads as they came (never changed)
//   <library>/inbox/manifest.json one record per download (the sound library's record, plus the music fields below)
//   <library>/ready/              the converted files cuts point at, written once, never overwritten
//   <library>/index.json          one entry per track (no takes)
//   <library>/raw/duplicates/     byte copies of tracks already filed
//
// There is no house set here. Subscription tracks never become house assets.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';
import { fileSeconds } from '../../roughcut/lib/music.mjs';
import { parseLoudnorm } from './loudness.mjs';
import { addEpidemic } from './sfx-add.mjs';
import { EPIDEMIC_LICENCE, EPIDEMIC_LICENCE_URL, classifyDownload, freeName, move, sameBytes } from './sfx-inbox.mjs';
import { clean, localDate } from './sfx-picks.mjs';
import { PLAYABLE, entryId, licenceProblem, readManifest, sourceFields, wordsOf } from './sfx-library.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';

export const MUSIC_DEFAULTS = {
  library: '~/Movies/yt/music',
  sources: 'assets/music/SOURCES.md',
  downloads: '~/Downloads',
  minSec: 20,
  peakDb: -1,
  candidates: 4,
  breakSec: 4,
  overlapWarnSec: 1,
  belowVoiceLu: 18,
  resolveVolume: 'baked',
  keyframeForm: 'db',
  subscriptionUntil: null,
  draftSpeech: null,
  duck: { depthDb: -12, leadSec: 0.08, attackSec: 0.15, releaseSec: 0.6, minPauseSec: 1, floorDb: -60 },
  dynamic: { enabled: true, dropBeforeSec: 0.5, returnAfterSec: 0.8, explainExtraDb: -4 },
  extend: { minSimilarity: 0.93, crossfadeSec: 1.2, minStretchSec: 30 },
};

/** config audio.music with the defaults under it (duck, dynamic and extend merge key by key). */
export const musicSettings = (config) => {
  const c = config?.audio?.music;
  return { ...MUSIC_DEFAULTS, ...c, duck: { ...MUSIC_DEFAULTS.duck, ...c?.duck }, dynamic: { ...MUSIC_DEFAULTS.dynamic, ...c?.dynamic }, extend: { ...MUSIC_DEFAULTS.extend, ...c?.extend } };
};

/** The music library folder, absolute (a relative path is inside the foundation). It lives outside the repo by default. */
export const musicLibrary = (config) => path.resolve(FOUNDATION_ROOT, expandHome(musicSettings(config).library));

/** The licence list for music (SOURCES.md), absolute. A relative path is inside the foundation. */
export const musicSources = (config) => path.resolve(FOUNDATION_ROOT, expandHome(musicSettings(config).sources));

export const MUSIC_INDEX_VERSION = 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MUSIC_CONDITION = 'publish only while subscribed, on a safelisted channel';

const slug = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The ready file's name: <title slug, at most 60 characters>-<first 8 of the id>.wav. */
export function readyName(title, id) {
  const stem = slug(title).slice(0, 60).replace(/-+$/, '') || 'track';
  return `${stem}-${String(id).slice(0, 8).toLowerCase()}.wav`;
}

/** The id part of a record's ready name: the Epidemic id, else a hash of its inbox path (a browser download has no id yet). */
const keyOf = (rec) => (rec.epidemic_id ? String(rec.epidemic_id) : entryId(String(rec.file)));

const ffmpeg = (run, args) => {
  const r = run('ffmpeg', ['-hide_banner', '-nostats', ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  return r;
};
const tail = (r) => String(r.stderr ?? '').trim().split('\n').slice(-2).join(' ');

/** The highest sample of a file in dB, to more than 0.1 dB (ffmpeg astats, the overall line). -Infinity for silence. */
export function measurePeak(file, run = spawnSync) {
  const r = ffmpeg(run, ['-i', file, '-vn', '-af', 'astats=metadata=0:reset=0', '-f', 'null', '-']);
  const all = [...String(r.stderr ?? '').matchAll(/Peak level dB:\s*(-?[\d.]+|-inf)/g)];
  if (r.status !== 0 || !all.length) throw new Error(`could not measure the level of ${file}: ${tail(r)}`);
  const last = all.at(-1)[1];
  return last === '-inf' ? -Infinity : Number(last);
}

export function measureLufs(file, run) {
  const r = ffmpeg(run, ['-i', file, '-vn', '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-']);
  if (r.status !== 0) return null;
  try {
    return parseLoudnorm(String(r.stderr ?? '')).i;
  } catch {
    return null; // silence or too short for loudnorm
  }
}

/** The channel count of the first audio stream, or 2 when ffprobe cannot say. */
function channelsOf(file, run) {
  const r = run('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const n = Number(String(r.stdout ?? '').trim());
  return r.status === 0 && Number.isInteger(n) && n > 0 ? n : 2;
}

const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Converts `src` to `out`: 48 kHz stereo pcm_s24le. A source whose sample peak is above `peakDb` is turned down by the difference
 * (never turned up), then measured again; if the result is still above, it is turned down a little more once, and after that the
 * call refuses. Writes <out> via a part file and a hard link, so an existing `out` is refused and never replaced.
 * Returns { trimDb (0 or less), peakDb (the result's), lufs (integrated, or null), durSec }.
 */
export function convertReady({ src, out, peakDb, run = spawnSync }) {
  if (fs.existsSync(out)) throw new Error(`${out} already exists; a ready file is written once`);
  const srcPeak = measurePeak(src, run);
  let trim = srcPeak > peakDb ? Math.floor((peakDb - srcPeak) * 100) / 100 : 0;
  // a mono source is copied to both sides at full level; ffmpeg's own upmix would lower it by 3 dB
  const mono = channelsOf(src, run) === 1;
  const part = out.replace(/\.wav$/i, '') + '.part.wav';
  try {
    for (let attempt = 0; ; attempt++) {
      fs.rmSync(part, { force: true });
      const args = ['-y', '-i', src, '-vn'];
      const chain = [...(mono ? ['pan=stereo|c0=c0|c1=c0'] : []), ...(trim < 0 ? [`volume=${trim}dB`] : [])];
      if (chain.length) args.push('-af', chain.join(','));
      args.push('-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', part);
      const r = ffmpeg(run, args);
      if (r.status !== 0 || !fs.existsSync(part)) throw new Error(`could not convert ${src}: ${tail(r)}`);
      const got = measurePeak(part, run);
      if (got <= peakDb) {
        fs.linkSync(part, out); // EEXIST if another writer got there first: never replaces
        return { trimDb: trim || 0, peakDb: got, lufs: measureLufs(out, run), durSec: fileSeconds(out) };
      }
      if (attempt >= 1) throw new Error(`${src} still peaks at ${got.toFixed(2)} dB after turning it down ${trim} dB (limit ${peakDb} dB)`);
      trim = round2(trim - (got - peakDb) - 0.05);
    }
  } finally {
    fs.rmSync(part, { force: true });
  }
}

// ---- the manifest ----

const manifestFile = (libraryDir) => path.join(libraryDir, 'inbox', 'manifest.json');

function readList(libraryDir) {
  const f = manifestFile(libraryDir);
  if (!fs.existsSync(f)) return [];
  let list;
  try {
    list = JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch (e) {
    throw new Error(`${f} is not valid JSON (${e.message}); nothing was changed`);
  }
  if (!Array.isArray(list)) throw new Error(`${f} must be a list of records; nothing was changed`);
  return list;
}

function writeList(libraryDir, list) {
  const f = manifestFile(libraryDir);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.part`, `${JSON.stringify(list, null, 2)}\n`);
  fs.renameSync(`${f}.part`, f);
}

const readyAbs = (libraryDir, rec) => path.join(libraryDir, rec.ready);

/** Converts one record's inbox file into ready/ and returns the record with `ready` and `trim_db` set. */
function convertRecord(libraryDir, rec, { peakDb, convert }) {
  const readyDir = path.join(libraryDir, 'ready');
  fs.mkdirSync(readyDir, { recursive: true });
  const name = freeName(readyDir, readyName(rec.title, keyOf(rec)));
  const r = convert({ src: path.join(libraryDir, 'inbox', rec.file), out: path.join(readyDir, name), peakDb });
  return { ...rec, ready: `ready/${name}`, trim_db: r.trimDb };
}

const needsReady = (libraryDir, rec) => !rec.ready || !fs.existsSync(readyAbs(libraryDir, rec));

/**
 * Converts every record that has no ready file (a failed add, a browser download) and writes the manifest once at the end.
 * A conversion that fails stops the run; the ones done before it are still written. Returns the records converted.
 */
export function convertMissing({ libraryDir, peakDb = MUSIC_DEFAULTS.peakDb, convert = convertReady }) {
  const list = readList(libraryDir);
  const done = [];
  let failure = null;
  const next = list.map((rec) => {
    if (failure || !needsReady(libraryDir, rec)) return rec;
    try {
      const r = convertRecord(libraryDir, rec, { peakDb, convert });
      done.push(r);
      return r;
    } catch (e) {
      failure = e;
      return rec;
    }
  });
  if (done.length) writeList(libraryDir, next);
  if (failure) throw Object.assign(failure, { converted: done });
  return done;
}

const list2 = (x) => (Array.isArray(x) ? x.map((s) => String(s).trim()).filter(Boolean) : []);

/**
 * Files Epidemic music downloads into <libraryDir>/inbox/epidemic/ with a licence record each (addEpidemic does the copying and the
 * checks), converts each to ready/ and adds the music fields: ready, bpm, moods, genres, edit_of, target_sec, trim_db.
 * Nothing is overwritten. A byte copy of a filed track goes to raw/duplicates/. A conversion that fails leaves the inbox file and
 * its record (without `ready`); `yt audio music index` finishes it. The error then carries `added`.
 * Returns { added: [{from, to, record}], duplicates, updated }.
 */
export function addMusic({ files, libraryDir, id, title, bpm = null, moods = [], genres = [], editOf = null, targetSec = null, peakDb = MUSIC_DEFAULTS.peakDb, now = new Date(), convert = convertReady }) {
  if (!UUID.test(String(id ?? ''))) throw new Error('the Epidemic id is missing or is not a UUID (like efe0683e-4f9a-4958-845a-33fc1b11000c)');
  if (bpm !== null && !(Number.isFinite(bpm) && bpm > 0 && bpm < 400)) throw new Error('bpm must be a number between 1 and 399');
  if (editOf !== null && !UUID.test(String(editOf))) throw new Error('--edit-of must be the original track id (a UUID)');
  if ((editOf === null) !== (targetSec === null)) throw new Error('--edit-of and --target-sec go together');
  if (targetSec !== null && !(Number.isFinite(targetSec) && targetSec > 0)) throw new Error('--target-sec must be a length in seconds');
  const result = addEpidemic({ files, libraryDir, id, title, kind: 'music', now });

  const touched = new Set([...result.added.map((a) => a.record.file), ...result.updated.map((u) => u.file)].map((f) => f.normalize('NFC')));
  if (!touched.size) return result;
  // what was given overrides; what was not given keeps the record's value (a browser download filed earlier may have some)
  const given = (v, empty) => (empty ? {} : v);
  const extra = {
    ...given({ bpm }, bpm === null),
    ...given({ moods: list2(moods) }, !list2(moods).length),
    ...given({ genres: list2(genres) }, !list2(genres).length),
    ...given({ edit_of: editOf, target_sec: targetSec }, editOf === null),
  };
  const withFields = (r) => ({ bpm: null, moods: [], genres: [], edit_of: null, target_sec: null, ...r, ...extra, ready: r.ready ?? null, trim_db: r.trim_db ?? null });
  let list = readList(libraryDir).map((r) => (touched.has(String(r.file).normalize('NFC')) ? withFields(r) : r));
  let failure = null;
  list = list.map((r) => {
    if (failure || !touched.has(String(r.file).normalize('NFC')) || !needsReady(libraryDir, r)) return r;
    try {
      return convertRecord(libraryDir, r, { peakDb, convert });
    } catch (e) {
      failure = e;
      return r;
    }
  });
  writeList(libraryDir, list);
  const byFile = new Map(list.map((r) => [String(r.file).normalize('NFC'), r]));
  for (const a of result.added) a.record = byFile.get(a.record.file.normalize('NFC')) ?? a.record;
  if (failure) throw Object.assign(new Error(`${failure.message}; the track is filed, run yt audio music index to convert it`), { added: result.added, duplicates: result.duplicates, updated: result.updated, recorded: true });
  return result;
}

/**
 * Records a version made here (music-make.mjs: a stem sum, a longer version) whose file is already in the inbox, converts it to
 * ready/ and writes the manifest. A record for the same file is refused. A conversion that fails keeps the record without
 * `ready`, so `yt audio music index` can finish it. Returns the record.
 */
export function addDerived({ libraryDir, record, peakDb = MUSIC_DEFAULTS.peakDb, convert = convertReady }) {
  const list = readList(libraryDir);
  if (list.some((r) => String(r.file).normalize('NFC') === record.file.normalize('NFC'))) throw new Error(`${record.file} is already in the library`);
  let rec = record;
  let failure = null;
  try {
    rec = convertRecord(libraryDir, record, { peakDb, convert });
  } catch (e) {
    failure = e;
  }
  writeList(libraryDir, [...list, rec]);
  if (failure) throw new Error(`${failure.message}; the version is filed, run yt audio music index to convert it`);
  return rec;
}

/**
 * Moves Epidemic browser downloads (ES_<title> - Epidemic Sound.wav|mp3) that are at least `minSec` long from `downloads` into
 * <libraryDir>/inbox/epidemic/, with epidemic_id null and the proof "epidemic download, id unknown: <file name>". Shorter ES_ files
 * and every other file stay (shorter ones are for yt audio sfx inbox). A byte copy of a filed track goes to raw/duplicates/.
 * A file ffprobe cannot read is left. The manifest is written once at the end; a failed move still writes the records of what moved.
 * Returns { filed: [{from, to, record}], left: [{file, why}], duplicates: [{from, to}] }.
 */
export function fileMusicDownloads({ downloads, libraryDir, minSec = MUSIC_DEFAULTS.minSec, measure = fileSeconds, now = new Date(), moveFile = move }) {
  const filed = [];
  const left = [];
  const duplicates = [];
  if (!fs.existsSync(downloads)) return { filed, left, duplicates };
  const list = readList(libraryDir);
  const targetDir = path.join(libraryDir, 'inbox', 'epidemic');
  const dupDir = path.join(libraryDir, 'raw', 'duplicates');
  // plain names before their " (1)" copies, so the copy is the one set aside
  const key = (n) => n.replace(/ \(\d+\)(?=\.[^.]+$)/, '');
  const names = fs.readdirSync(downloads)
    .filter((n) => fs.statSync(path.join(downloads, n)).isFile() && classifyDownload(n)?.source === 'epidemic')
    .sort((a, b) => (key(a) === key(b) ? (a === key(a) ? -1 : 1) || (a < b ? -1 : 1) : key(a) < key(b) ? -1 : 1));
  let failure = null;
  try {
    for (const name of names) {
      const from = path.join(downloads, name);
      const stem = classifyDownload(name).stem;
      if (stem) {
        left.push({ file: name, why: `the ${stem} stem of ${classifyDownload(name).title}: file the bundle with yt audio music stems <track id> --from <folder>` });
        continue;
      }
      let sec;
      try {
        sec = measure(from);
      } catch {
        left.push({ file: name, why: 'could not be read as sound' });
        continue;
      }
      if (!(sec >= minSec)) {
        left.push({ file: name, why: `shorter than ${minSec} s: run yt audio sfx inbox` });
        continue;
      }
      if (sameBytes(targetDir, from)) {
        fs.mkdirSync(dupDir, { recursive: true });
        const to = path.join(dupDir, freeName(dupDir, name));
        moveFile(from, to);
        duplicates.push({ from, to });
        continue;
      }
      fs.mkdirSync(targetDir, { recursive: true });
      const final = freeName(targetDir, name);
      const to = path.join(targetDir, final);
      moveFile(from, to);
      filed.push({
        from,
        to,
        record: {
          file: `epidemic/${final}`,
          source: 'epidemic',
          pack_or_category: 'epidemic-music',
          licence: EPIDEMIC_LICENCE,
          licence_url: EPIDEMIC_LICENCE_URL,
          page_url: null,
          licence_proof: `epidemic download, id unknown: ${name}`,
          epidemic_id: null,
          title: classifyDownload(name).title,
          fetched: localDate(now),
          ready: null,
          bpm: null,
          moods: [],
          genres: [],
          edit_of: null,
          target_sec: null,
          trim_db: null,
        },
      });
    }
  } catch (e) {
    failure = e;
  } finally {
    if (filed.length) writeList(libraryDir, [...list, ...filed.map((f) => f.record)]);
  }
  if (failure) throw Object.assign(failure, { filed, left, duplicates });
  return { filed, left, duplicates };
}

// ---- the index ----

const defaultMeasure = (file) => ({ durSec: fileSeconds(file), peakDb: measurePeak(file), lufs: measureLufs(file, spawnSync) });

/**
 * The offered tracks: { version: 1, entries, notOffered }. A track is offered when its record is complete (licenceProblem) and its
 * ready file exists. A ready file whose size and mtime match `previous` keeps its measurements.
 * Entry = { id, file, ready, title, epidemicId, source, durSec, peakDb, lufs, bpm, moods, genres, words, licence, licenceUrl, pageUrl, proof, size, mtimeMs }.
 * `id` is a stable hash of the inbox path (an edited version shares its original's Epidemic id, so that id is a field).
 */
export function buildMusicIndex({ libraryDir, measure = defaultMeasure, previous = null }) {
  const manifest = readManifest(libraryDir);
  const reusable = previous?.version === MUSIC_INDEX_VERSION ? previous.entries ?? [] : [];
  const before = new Map(reusable.map((e) => [e.id, e]));
  const entries = [];
  const notOffered = [];
  const inbox = path.join(libraryDir, 'inbox');
  const onDisk = fs.existsSync(path.join(inbox, 'epidemic')) ? fs.readdirSync(path.join(inbox, 'epidemic')).filter((n) => PLAYABLE.test(n)).map((n) => `epidemic/${n}`) : [];
  const known = new Set();
  for (const [file, rec] of manifest) {
    known.add(file);
    const problem = licenceProblem({ licence: rec.licence, pageUrl: rec.page_url, licenceUrl: rec.licence_url, source: rec.source, proof: rec.licence_proof });
    if (problem) {
      notOffered.push({ file, why: problem });
      continue;
    }
    if (!rec.ready || !fs.existsSync(path.join(libraryDir, rec.ready))) {
      notOffered.push({ file, why: 'no ready file; run yt audio music index' });
      continue;
    }
    if (!fs.existsSync(path.join(inbox, file))) {
      notOffered.push({ file, why: 'file missing' });
      continue;
    }
    const abs = path.join(libraryDir, rec.ready);
    const st = fs.statSync(abs);
    const id = entryId(file);
    const meta = {
      id,
      file,
      ready: rec.ready,
      title: rec.title,
      epidemicId: rec.epidemic_id ?? null,
      source: rec.source,
      bpm: rec.bpm ?? null,
      moods: list2(rec.moods),
      genres: list2(rec.genres),
      words: wordsOf([rec.title, ...list2(rec.moods), ...list2(rec.genres)].join(' ')),
      licence: rec.licence,
      licenceUrl: rec.licence_url,
      pageUrl: rec.page_url ?? null,
      proof: rec.licence_proof ?? null,
    };
    const old = before.get(id);
    let m;
    if (old && old.ready === rec.ready && old.size === st.size && old.mtimeMs === st.mtimeMs) m = { durSec: old.durSec, peakDb: old.peakDb, lufs: old.lufs };
    else {
      try {
        m = measure(abs);
      } catch (e) {
        notOffered.push({ file, why: `could not be read: ${String(e.message).split('\n')[0].slice(0, 120)}` });
        continue;
      }
    }
    entries.push({ ...meta, durSec: m.durSec, peakDb: m.peakDb, lufs: m.lufs ?? null, size: st.size, mtimeMs: st.mtimeMs });
  }
  for (const file of onDisk) if (!known.has(file.normalize('NFC'))) notOffered.push({ file, why: 'no licence record' });
  return { version: MUSIC_INDEX_VERSION, entries, notOffered };
}

const indexFile = (libraryDir) => path.join(libraryDir, 'index.json');

export function writeMusicIndex(libraryDir, index) {
  fs.mkdirSync(libraryDir, { recursive: true });
  fs.writeFileSync(`${indexFile(libraryDir)}.part`, `${JSON.stringify(index, null, 2)}\n`);
  fs.renameSync(`${indexFile(libraryDir)}.part`, indexFile(libraryDir));
}

export const loadMusicIndex = (libraryDir) => (fs.existsSync(indexFile(libraryDir)) ? JSON.parse(fs.readFileSync(indexFile(libraryDir), 'utf8')) : null);

/**
 * Tracks for a spot or a search, best first. With words (`query`, else the `current` track's), only tracks that share a word are listed;
 * with none, every track is. Order: more shared words, then BPM inside the range `bpm: [lo, hi]`, then the length (closest to the
 * current track's, else the longest). `minSec` drops short tracks; the current track is left out.
 */
export function rankMusic({ entries, query = null, current = null, limit = 8, bpm = null, minSec = null }) {
  const words = new Set(query !== null && query !== undefined ? wordsOf(query) : current?.words ?? []);
  const inRange = (e) => (bpm && Number.isFinite(e.bpm) && e.bpm >= bpm[0] && e.bpm <= bpm[1] ? 1 : 0);
  const scored = entries
    .filter((e) => e.id !== current?.id && (minSec === null || e.durSec >= minSec))
    .map((e) => ({ e, shared: e.words.filter((w) => words.has(w)).length }))
    .filter((x) => words.size === 0 || x.shared > 0);
  const gap = (e) => (current ? Math.abs(e.durSec - current.durSec) : -e.durSec);
  scored.sort((a, b) => b.shared - a.shared || inRange(b.e) - inRange(a.e) || gap(a.e) - gap(b.e));
  return scored.slice(0, limit).map((x) => x.e);
}

/** The SOURCES.md line for a track: name | URL | licence (with its proof) | date | condition. */
export function musicSourceLine(entry, date) {
  const f = sourceFields(entry);
  return `- ${clean(path.basename(entry.ready))} | ${clean(f.url)} | ${clean(f.licence)} | ${date} | ${MUSIC_CONDITION}`;
}

// ---- the spots ----

// a beat counts as voiced when the timed speech covers more of it than this (a word's tail over a beat edge does not count)
const VOICED_OVERLAP_SEC = 0.1;
// a silent stretch at a scene change is a break only from this long; a shorter one is too short for music
const SCENE_BREAK_MIN_SEC = 1;

/**
 * The places music fits by default, for /yt:music: the intro (the beats before the first voiced beat), the breaks (a run of
 * silent beats between voiced ones that lasts breakSec or more, or that sits at a scene change and lasts 1 s or more) and the end (the beats after
 * the last voiced one). cut is the read cut (readCut). speech: the timed voice as [{ start, end }] timeline seconds, or null
 * before the voice is timed; then voicedBeats (beat numbers from 1 whose beat has a voice line) decides. A cut with no voice
 * at all is one intro spot over every beat. Spots are whole beats, because music cues start and end on beats.
 * Returns [{ kind: 'intro'|'break'|'end', from, to, startSec, durSec }], from and to inclusive, in timeline order.
 */
export function musicSpots(cut, { speech = null, voicedBeats = [], breakSec = MUSIC_DEFAULTS.breakSec } = {}) {
  const beats = timelineStarts(cut);
  if (!beats.length) return [];
  const listed = new Set(voicedBeats);
  const voiced = beats.map((b) => {
    if (!speech) return listed.has(b.beat);
    let covered = 0;
    for (const s of speech) covered += Math.max(0, Math.min(b.end, s.end) - Math.max(b.start, s.start));
    return covered > VOICED_OVERLAP_SEC;
  });
  const spot = (kind, i, j) => ({ kind, from: i + 1, to: j + 1, startSec: beats[i].start, durSec: Math.round((beats[j].end - beats[i].start) * 1000) / 1000 });
  const first = voiced.indexOf(true);
  if (first < 0) return [spot('intro', 0, beats.length - 1)];
  const last = voiced.lastIndexOf(true);
  const scene = (i) => String(cut.beats[i]?.scene ?? '').trim();
  const sceneChange = (i, j) => {
    for (let k = i; k <= j + 1 && k < beats.length; k++) if (scene(k) && scene(k - 1) && scene(k) !== scene(k - 1)) return true;
    return false;
  };
  const out = [];
  if (first > 0) out.push(spot('intro', 0, first - 1));
  for (let i = first + 1; i < last; i++) {
    if (voiced[i]) continue;
    let j = i;
    while (j + 1 < last && !voiced[j + 1]) j++;
    const s = spot('break', i, j);
    if (s.durSec >= breakSec - 1e-9 || (s.durSec >= SCENE_BREAK_MIN_SEC - 1e-9 && sceneChange(i, j))) out.push(s);
    i = j;
  }
  if (last < beats.length - 1) out.push(spot('end', last + 1, beats.length - 1));
  return out;
}
