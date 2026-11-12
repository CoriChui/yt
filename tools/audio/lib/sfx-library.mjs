// The searchable index of the local licensed sound library. The library folder holds inbox/ (the sounds and a
// manifest.json with one licence record per file), and next to it index.json (this index) and house.json (the
// owner's favourites). Search uses file and folder names only.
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

/** inbox/manifest.json as Map(file -> record). No file is an empty map. */
export function readManifest(libraryDir) {
  const f = path.join(inboxDir(libraryDir), 'manifest.json');
  if (!fs.existsSync(f)) return new Map();
  const list = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!Array.isArray(list)) throw new Error(`${f} must be a list of records`);
  return new Map(list.map((r) => [r.file, r]));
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
 * The offered sounds of <libraryDir>/inbox: { entries, notOffered }. A sound is offered when it is a playable file with a
 * record in manifest.json. A file whose size and mtime match `previous` keeps its measurements and takes.
 * Entry = { id, file, source, pack, licence, licenceUrl, pageUrl, proof, durSec, peakDb, words, region|null, size, mtimeMs }.
 */
export function buildIndex({ libraryDir, measure = defaultMeasure, regionsOf = detectRegions, previous = null }) {
  const inbox = inboxDir(libraryDir);
  const manifest = readManifest(libraryDir);
  const onDisk = fs.existsSync(inbox) ? walk(inbox).filter((f) => PLAYABLE.test(f) || OTHER_SOUND.test(f)) : [];
  const before = new Map();
  for (const e of previous?.entries ?? []) before.set(e.file, [...(before.get(e.file) ?? []), e]);

  const entries = [];
  const notOffered = [];
  for (const file of onDisk) {
    const rec = manifest.get(file);
    if (!PLAYABLE.test(file)) {
      notOffered.push({ file, why: 'not a playable format' });
      continue;
    }
    if (!rec) {
      notOffered.push({ file, why: 'no licence record' });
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
    try {
      m = measure(abs);
      takes = regionsOf(abs);
    } catch (e) {
      notOffered.push({ file, why: `could not be read: ${String(e.message).split('\n')[0].slice(0, 120)}` });
      continue;
    }
    const base = { file, ...meta, peakDb: m.peakDb, words: wordsOf(file), size: st.size, mtimeMs: st.mtimeMs };
    if (!takes.length) entries.push({ id: entryId(file), ...base, durSec: m.durSec, region: null });
    else for (const region of takes) entries.push({ id: entryId(file, region), ...base, durSec: Math.round((region.end - region.start) * 1000) / 1000, region });
  }
  for (const file of manifest.keys()) if (!onDisk.includes(file) && !fs.existsSync(path.join(inbox, file))) notOffered.push({ file, why: 'file missing' });
  return { entries, notOffered };
}

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.part`, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(`${file}.part`, file);
};
const readJson = (file) => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);

export const writeIndex = (libraryDir, index) => writeJson(path.join(libraryDir, 'index.json'), index);
export const loadIndex = (libraryDir) => readJson(path.join(libraryDir, 'index.json'));
export const readHouse = (libraryDir) => readJson(path.join(libraryDir, 'house.json')) ?? [];
export const writeHouse = (libraryDir, ids) => writeJson(path.join(libraryDir, 'house.json'), ids);

/**
 * Alternatives for a cue, best first. Only entries that share a word with `current` (or with `query`, when given) are listed.
 * House entries come first, then more shared words, then the length closest to the current one. The current entry is left out.
 */
export function rankAlternatives({ entries, house, current, query = null, limit }) {
  const words = new Set(query !== null && query !== undefined ? wordsOf(query) : current?.words ?? []);
  const inHouse = new Set(house);
  const scored = entries
    .filter((e) => e.id !== current?.id)
    .map((e) => ({ e, shared: e.words.filter((w) => words.has(w)).length }))
    .filter((x) => x.shared > 0);
  const gap = (e) => (current ? Math.abs(e.durSec - current.durSec) : 0);
  scored.sort((a, b) => inHouse.has(b.e.id) - inHouse.has(a.e.id) || b.shared - a.shared || gap(a.e) - gap(b.e));
  return scored.slice(0, limit).map((x) => x.e);
}
