// The marker log, <video output>/state/markers.jsonl. OBS writes chapters into the file only when the
// recording stops, and a chapter can't be removed, so this log is the record the edit reads: it
// survives a crash, and an undo voids a marker here. Lines:
//   { "id": "k-3", "at": ISO, "name": "...", "chapter": true }            a marker
//   { "id": "k-4", "at": ISO, "name": "...", "chapter": false, "error": "..." }   logged, no OBS chapter
//   { "at": ISO, "void": "k-3" }                                          an undo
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

/** The markers that still count: every logged marker that no undo voided. */
export function readMarkers(text) {
  const entries = parse(text);
  const voided = new Set(entries.filter((e) => e.void).map((e) => e.void));
  return entries.filter((e) => typeof e.id === 'string' && e.name !== undefined && !voided.has(e.id));
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const append = (file, entry) => {
  mkdirSync(dirname(file), { recursive: true });
  appendFileSync(file, JSON.stringify(entry) + '\n');
};

/** Logs a marker and asks OBS for a chapter. chapter(name) throws when OBS can't make one; the marker is logged anyway. */
export async function addMarker(file, name, { chapter, now = () => new Date() }) {
  const ids = parse(read(file)).map((e) => Number(/^k-(\d+)$/.exec(e.id ?? '')?.[1])).filter(Number.isFinite);
  const id = `k-${Math.max(0, ...ids) + 1}`;
  const at = now().toISOString();
  let entry;
  try {
    await chapter(name);
    entry = { id, at, name, chapter: true };
  } catch (e) {
    entry = { id, at, name, chapter: false, error: e.message };
  }
  append(file, entry);
  return entry;
}

/** Voids the newest marker that still counts. Returns it, or null (and writes nothing) when there is none. */
export async function undoMarker(file, { now = () => new Date() } = {}) {
  const live = readMarkers(read(file));
  const last = live.at(-1);
  if (!last) return null;
  append(file, { at: now().toISOString(), void: last.id });
  return last;
}
