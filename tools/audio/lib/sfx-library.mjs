// The searchable index of the local licensed sound library. The library folder holds inbox/ (the sounds and a
// manifest.json with one licence record per file), and next to it index.json (this index) and house.json (the
// owner's favourites). Search uses file and folder names only.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { fileSeconds } from '../../roughcut/lib/music.mjs';
import { peakDb } from './sfx.mjs';
import { detectRegions } from './sfx-regions.mjs';

export const PLAYABLE = /\.(wav|mp3|ogg|flac|m4a)$/i;
// sound files the browser or ffmpeg-based preview cannot be trusted with: listed, not offered
const OTHER_SOUND = /\.(aif|aiff|aifc|aac|opus|wma|mid|midi)$/i;
const STOP_WORDS = new Set(['wav', 'mp3', 'ogg', 'flac', 'm4a', 'mixkit', 'esm', 'sfx', 'the', 'and', 'of', 'a']);

/** Lower case words of a library path: split on separators and camelCase; numbers, stop words and one-letter bits are dropped. */
export function wordsOf(relPath) {
  const parts = String(relPath)
    .normalize('NFC')
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u);
  return [...new Set(parts.filter((w) => w.length > 1 && !/^\p{N}+$/u.test(w) && !STOP_WORDS.has(w)))];
}

/** A stable id for a file, or for one take of it. */
export function entryId(relPath, region = null) {
  const id = crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 12);
  return region ? `${id}@${region.start.toFixed(3)}-${region.end.toFixed(3)}` : id;
}

const inboxDir = (libraryDir) => path.join(libraryDir, 'inbox');

/** The index's format. 2: each take carries the peak of its own span. An index of another version is measured again in full. */
export const INDEX_VERSION = 2;

/** inbox/manifest.json as Map(file -> record). No file is an empty map. */
export function readManifest(libraryDir) {
  const f = path.join(inboxDir(libraryDir), 'manifest.json');
  if (!fs.existsSync(f)) return new Map();
  const list = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${f} must be a list of records`);
  // keyed by the file's NFC form, so a name written in either normal form finds its record
  return new Map(list.map((r) => [String(r.file).normalize('NFC'), r]));
}

/** Files under dir, as paths relative to it with "/" separators. */
function walk(dir, rel = '') {
  const out = [];
  for (const d of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${d.name}` : d.name;
    if (d.isDirectory()) out.push(...walk(dir, r));
    else if (d.isFile()) out.push(r);
  }
  return out;
}

const defaultMeasure = (file) => ({ durSec: fileSeconds(file), peakDb: peakDb(file) });

/**
 * The peak of one take in dB: volumedetect over start..end only. The span is cut with atrim in front of volumedetect; an
 * output-side -ss/-to would drop frames only after the filter, so volumedetect would still hear the whole file.
 */
export function regionPeakDb(file, region) {
  const af = `atrim=start=${region.start}:end=${region.end},volumedetect`;
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', af, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  const m = /max_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(r.stderr ?? '');
  if (r.status !== 0 || !m) throw new Error(`could not measure the level of ${file} from ${region.start} to ${region.end} s: ${String(r.stderr ?? '').trim().split('\n').slice(-2).join(' ')}`);
  return m[1] === '-inf' ? -Infinity : Number(m[1]);
}

/**
 * Why a sound cannot be offered or starred, or null: it needs a licence and a page or licence URL, and CC0 for a Freesound sound.
 * Works on Entry field names (licence, pageUrl, licenceUrl, source).
 */
export function licenceProblem(e) {
  if (!e.licence || (!e.pageUrl && !e.licenceUrl)) return 'licence record incomplete';
  // an Epidemic record has no page of its own: it needs the track page, or the proof text that names its id
  if (e.source === 'epidemic' && !e.pageUrl && !String(e.proof ?? '').trim()) return 'licence record incomplete';
  if (e.source === 'freesound' && e.licence !== 'CC0 1.0') return 'Freesound sound is not CC0';
  return null;
}

/**
 * The URL and licence fields of a SOURCES.md line for an entry. The URL is the page, else the licence URL. When there is no page
 * and the record's proof is text (an Epidemic id), the proof goes after the licence, so the line says which track it is.
 */
export function sourceFields(e) {
  const proof = String(e.proof ?? '').trim();
  const url = e.pageUrl || e.licenceUrl;
  const licence = !e.pageUrl && proof && proof !== e.licenceUrl && !/^https?:\/\//.test(proof) ? `${e.licence} (${proof})` : e.licence;
  return { url, licence };
}

/**
 * The offered sounds of <libraryDir>/inbox: { version, entries, notOffered }. A sound is offered when it is a playable file with a
 * complete record in manifest.json (licenceProblem). A file whose size and mtime match `previous` (of this INDEX_VERSION) keeps its
 * measurements and takes. A take's peakDb is measured over that take only (regionPeak).
 * Entry = { id, file, source, pack, licence, licenceUrl, pageUrl, proof, durSec, peakDb, words, region|null, size, mtimeMs }.
 */
export function buildIndex({ libraryDir, measure = defaultMeasure, regionsOf = detectRegions, regionPeak = regionPeakDb, previous = null }) {
  const inbox = inboxDir(libraryDir);
  const manifest = readManifest(libraryDir);
  const onDisk = fs.existsSync(inbox) ? walk(inbox).filter((f) => PLAYABLE.test(f) || OTHER_SOUND.test(f)) : [];
  const before = new Map();
  const reusable = previous?.version === INDEX_VERSION ? previous.entries ?? [] : [];
  for (const e of reusable) before.set(e.file, [...(before.get(e.file) ?? []), e]);

  const entries = [];
  const notOffered = [];
  for (const file of onDisk) {
    const rec = manifest.get(file.normalize('NFC'));
    if (!PLAYABLE.test(file)) {
      notOffered.push({ file, why: 'not a playable format' });
      continue;
    }
    if (!rec) {
      notOffered.push({ file, why: 'no licence record' });
      continue;
    }
    const problem = licenceProblem({ licence: rec.licence, pageUrl: rec.page_url, licenceUrl: rec.licence_url, source: rec.source, proof: rec.licence_proof });
    if (problem) {
      notOffered.push({ file, why: problem });
      continue;
    }
    const abs = path.join(inbox, file);
    const st = fs.statSync(abs);
    const meta = { source: rec.source, pack: rec.pack_or_category, licence: rec.licence, licenceUrl: rec.licence_url, pageUrl: rec.page_url, proof: rec.licence_proof ?? null };
    const old = before.get(file);
    if (old?.every((e) => e.size === st.size && e.mtimeMs === st.mtimeMs)) {
      for (const e of old) entries.push({ ...e, ...meta });
      continue;
    }
    let m;
    let takes;
    let peaks;
    try {
      m = measure(abs);
      takes = regionsOf(abs);
      peaks = takes.map((region) => regionPeak(abs, region));
    } catch (e) {
      notOffered.push({ file, why: `could not be read: ${String(e.message).split('\n')[0].slice(0, 120)}` });
      continue;
    }
    const base = { file, ...meta, peakDb: m.peakDb, words: wordsOf(file), size: st.size, mtimeMs: st.mtimeMs };
    if (!takes.length) entries.push({ id: entryId(file), ...base, durSec: m.durSec, region: null });
    else takes.forEach((region, i) => entries.push({ id: entryId(file, region), ...base, peakDb: peaks[i], durSec: Math.round((region.end - region.start) * 1000) / 1000, region }));
  }
  const onDiskNfc = new Set(onDisk.map((f) => f.normalize('NFC')));
  for (const file of manifest.keys()) if (!onDiskNfc.has(file) && !fs.existsSync(path.join(inbox, file))) notOffered.push({ file, why: 'file missing' });
  return { version: INDEX_VERSION, entries, notOffered };
}

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(`${file}.part`, file);
};
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

export const writeIndex = (libraryDir, index) => writeJson(path.join(libraryDir, 'index.json'), index);
export const loadIndex = (libraryDir) => readJson(path.join(libraryDir, 'index.json'));
export const HOUSE_VERSION = 2;
const houseFile = (libraryDir) => path.join(libraryDir, 'house.json');

/** A kind as a safe lower case name: anything outside letters, marks and digits becomes "-", at most 24 letters (code points), or null when nothing is left. */
export function normKind(word) {
  const k = String(word ?? '')
    .normalize('NFC')
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  const cut = Array.from(k).slice(0, 24).join('').replace(/-+$/g, '');
  return cut || null;
}

/** The house set: { version: 2, sounds: [{ id, kind|null }] } in star order. A missing file is empty; an old list of ids has no kinds. */
export function readHouseSet(libraryDir) {
  const raw = readJson(houseFile(libraryDir));
  if (raw === null) return { version: HOUSE_VERSION, sounds: [] };
  if (Array.isArray(raw) && raw.every((x) => typeof x === 'string')) return { version: HOUSE_VERSION, sounds: raw.map((id) => ({ id, kind: null })) };
  const ok = raw && !Array.isArray(raw) && Array.isArray(raw.sounds) && raw.sounds.every((x) => x && typeof x.id === 'string' && (x.kind === null || typeof x.kind === 'string'));
  if (!ok) throw new Error(`${houseFile(libraryDir)} is not a house set (a list of ids, or { version, sounds: [{ id, kind }] })`);
  return { version: HOUSE_VERSION, sounds: raw.sounds.map((x) => ({ id: x.id, kind: x.kind })) };
}
export const writeHouseSet = (libraryDir, set) => writeJson(houseFile(libraryDir), { version: HOUSE_VERSION, sounds: set.sounds });
/** The house ids, each once, in file order. */
export const readHouse = (libraryDir) => [...new Set(readHouseSet(libraryDir).sounds.map((x) => x.id))];

/** Star or unstar one (id, kind) pair. On adds it at the end of its kind; off removes that pair, or every pair of the id when no kind is given. */
export function starHouse(libraryDir, { id, kind = null, on }) {
  const set = readHouseSet(libraryDir);
  let sounds = set.sounds;
  if (on) {
    if (!sounds.some((x) => x.id === id && x.kind === kind)) {
      let at = sounds.length;
      for (let i = sounds.length - 1; i >= 0; i--) if (sounds[i].kind === kind) { at = i + 1; break; }
      sounds = [...sounds.slice(0, at), { id, kind }, ...sounds.slice(at)];
    }
  } else {
    sounds = sounds.filter((x) => !(x.id === id && (kind === null || x.kind === kind)));
  }
  const next = { version: HOUSE_VERSION, sounds };
  writeHouseSet(libraryDir, next);
  return next;
}

/** Move a pair one place up (-1) or down (1) among the sounds of its kind. At either end nothing changes. */
export function moveHouse(libraryDir, { id, kind, by }) {
  const set = readHouseSet(libraryDir);
  const slots = set.sounds.map((x, i) => (x.kind === kind ? i : -1)).filter((i) => i >= 0);
  const at = slots.findIndex((i) => set.sounds[i].id === id);
  const to = at + by;
  if (at < 0 || to < 0 || to >= slots.length) return set;
  const sounds = [...set.sounds];
  [sounds[slots[at]], sounds[slots[to]]] = [sounds[slots[to]], sounds[slots[at]]];
  const next = { version: HOUSE_VERSION, sounds };
  writeHouseSet(libraryDir, next);
  return next;
}

/** Each entry's name for a page: the file's name, and "<name> take <n>" for a take, numbered in time order within its file. */
export function entryNames(entries) {
  const names = new Map();
  const byFile = new Map();
  for (const e of entries) {
    names.set(e.id, path.basename(e.file));
    if (e.region) byFile.set(e.file, [...(byFile.get(e.file) ?? []), e]);
  }
  for (const takes of byFile.values()) takes.sort((a, b) => a.region.start - b.region.start).forEach((e, i) => names.set(e.id, `${path.basename(e.file)} take ${i + 1}`));
  return names;
}

/** A sound under a subscription licence never joins the house set. */
export const isSubscription = (entry) => /subscription/i.test(entry?.licence ?? '');

/**
 * Alternatives for a cue, best first. Only entries that share a word with `current` (or with `query`, when given) are listed.
 * House entries come first, then more shared words, then the length closest to the current one. The current entry is left out.
 */
export function rankAlternatives({ entries, house, current, query = null, limit }) {
  const words = new Set(query !== null && query !== undefined ? wordsOf(query) : current?.words ?? []);
  const inHouse = new Set(house);
  const scored = entries
    // tracks filed as epidemic-music before the music library existed stay in the sound index but are not offered for a sound cue
    .filter((e) => e.id !== current?.id && e.pack !== 'epidemic-music')
    .map((e) => ({ e, shared: e.words.filter((w) => words.has(w)).length }))
    .filter((x) => x.shared > 0);
  const gap = (e) => (current ? Math.abs(e.durSec - current.durSec) : 0);
  scored.sort((a, b) => inHouse.has(b.e.id) - inHouse.has(a.e.id) || b.shared - a.shared || gap(a.e) - gap(b.e));
  return scored.slice(0, limit).map((x) => x.e);
}
