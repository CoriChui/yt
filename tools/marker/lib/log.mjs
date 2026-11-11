// The marker log, <video output>/state/markers.jsonl. OBS writes chapters into the file only when the
// recording stops, and a chapter can't be removed, so this log is the record the edit reads: it
// survives a crash, and an undo voids a marker here. Lines:
//   { "id": "k-3", "at": ISO, "name": "...", "source": "owner" }        a marker (source: owner or watchdog)
//   { "id": "k-3", "chapter": true }                                    OBS made its chapter
//   { "id": "k-4", "chapter": false, "error": "..." }                   logged, no OBS chapter
//   { "at": ISO, "void": "k-3" }                                        an undo
// The marker line goes in before the slow chapter call, so a second marker made meanwhile (the
// watchdog's and the owner's) always sees it and takes the next id. Older logs have one line per
// marker with "chapter" in it; they read the same.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';

function parse(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    try {
      const e = JSON.parse(line);
      if (e && typeof e === 'object') out.push(e);
    } catch {}
  }
  return out;
}

const isMarker = (e) => typeof e.id === 'string' && e.name !== undefined;

/** The markers that still count: every logged marker that no undo voided, with its chapter result. */
export function readMarkers(text) {
  const entries = parse(text);
  const voided = new Set(entries.filter((e) => e.void).map((e) => e.void));
  const results = new Map(entries.filter((e) => typeof e.id === 'string' && e.name === undefined && 'chapter' in e).map((e) => [e.id, e]));
  return entries
    .filter((e) => isMarker(e) && !voided.has(e.id))
    .map((e) => {
      const r = results.get(e.id);
      if (r) return { ...e, chapter: r.chapter, ...(r.error ? { error: r.error } : {}) };
      // no result line (a crash during the chapter call): OBS may or may not have made one
      return 'chapter' in e ? e : { ...e, chapter: null };
    });
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const append = (file, entry) => {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + '\n');
};

/**
 * Logs a marker and asks OBS for a chapter. chapter(name) throws when OBS can't make one; the marker is
 * logged anyway. source: 'owner' (yt marker) or 'watchdog'. The id is picked and the line written in
 * one synchronous step, before the chapter call.
 */
export async function addMarker(file, name, { chapter, now = () => new Date(), source = 'owner' }) {
  const ids = parse(read(file)).map((e) => Number(/^k-(\d+)$/.exec(e.id ?? '')?.[1])).filter(Number.isFinite);
  const id = `k-${Math.max(0, ...ids) + 1}`;
  const entry = { id, at: now().toISOString(), name, source };
  append(file, entry);
  let result;
  try {
    await chapter(name);
    result = { id, chapter: true };
  } catch (e) {
    result = { id, chapter: false, error: e.message };
  }
  append(file, result);
  return { ...entry, ...result };
}

/**
 * Voids the newest owner marker that still counts (the watchdog's markers are not the owner's to
 * undo). Returns it, or null (and writes nothing) when there is none.
 */
export async function undoMarker(file, { now = () => new Date() } = {}) {
  const live = readMarkers(read(file)).filter((m) => m.source !== 'watchdog');
  const last = live.at(-1);
  if (!last) return null;
  append(file, { at: now().toISOString(), void: last.id });
  return last;
}
