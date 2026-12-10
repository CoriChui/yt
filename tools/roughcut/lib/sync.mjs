// yt cut sync: does the picture show what the voice names, at the moment it names it? Generic: the video supplies an events
// file and the voice's word times; nothing here knows any game.
//
// events file (JSON lines, one event per line):
//   { "src": "R1C", "t": 77.2, "kind": "death", "label": "Grizzly", "x": 812, "y": 400 }
//   src    a media key of the cut list; t the event's time in that source, seconds; kind death, sale, order, build ...;
//   label  what it names ("Grizzly"); x, y optional, a position in the source frame (shown, not judged).
// words file (JSON): [{ "word": "Grizzlies", "start": 31.2, "end": 31.7, "line": "..." }] with start in TIMELINE seconds.
//
// Each beat's source range (in, dur, speed) puts the events it plays on the timeline: te = beat start + (t - in) / speed.
// For every word that names an event (its stem equals a stem of the event's label, or it is one of the kind's own words,
// qa.sync.kindWords: "lost" for death) within `nearSec` of the word, in the source the beat under the word plays:
//   off-sync       |event time - word start| is more than `maxLagSec` (0.7 s)
//   not-on-screen  the event is outside the source range the beat under the word plays (the picture never shows it)
// A word with no such event is not judged. Label matches win over kind-word matches.

export function readEvents(text) {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l, i) => {
    let e;
    try { e = JSON.parse(l); } catch { throw new Error(`events line ${i + 1} is not JSON`); }
    if (typeof e.src !== 'string' || typeof e.t !== 'number' || typeof e.kind !== 'string') throw new Error(`events line ${i + 1} needs src (a string), t (seconds) and kind`);
    return e;
  });
}

const norm = (w) => String(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** A word without its plural: Grizzlies -> grizzly, tanks -> tank. */
export function stem(w) {
  const n = norm(w);
  if (n.length > 4 && n.endsWith('ies')) return `${n.slice(0, -3)}y`;
  if (n.length > 3 && n.endsWith('s') && !n.endsWith('ss')) return n.slice(0, -1);
  return n;
}
const labelStems = (label) => String(label ?? '').split(/\s+/).map(stem).filter((s) => s.length >= 3);

/**
 * cut: readCut(raw) with timelineStarts as `starts`. events, words: as above. th: qa.sync.
 * Returns rows by timeline time: { word, wordAt, beat, event, eventAt, delta, onScreen, flags: [] }.
 */
export function syncRows({ beats, starts }, events, words, th) {
  const rows = [];
  const kindOf = new Map();
  for (const [kind, list] of Object.entries(th.kindWords ?? {})) for (const w of list) kindOf.set(stem(w), kind);
  for (const w of words) {
    if (typeof w.start !== 'number') continue;
    const i = starts.findIndex((s) => s.start <= w.start + 1e-9 && w.start < s.end - 1e-9);
    const b = beats[i];
    if (!b || b.kind !== 'clip') continue;
    const speed = b.speed ?? 1;
    const at = (e) => starts[i].start + (e.t - b.inSec) / speed;
    const mine = events.filter((e) => e.src === b.src && Math.abs(at(e) - w.start) <= th.nearSec);
    const s = stem(w.word);
    let hits = mine.filter((e) => labelStems(e.label).includes(s));
    if (!hits.length && kindOf.has(s)) hits = mine.filter((e) => e.kind === kindOf.get(s));
    if (!hits.length) continue;
    const e = hits.reduce((a, c) => (Math.abs(at(c) - w.start) < Math.abs(at(a) - w.start) ? c : a));
    const eventAt = at(e);
    const onScreen = e.t >= b.inSec - 1e-6 && e.t <= b.inSec + b.durSec + 1e-6;
    const delta = eventAt - w.start;
    const flags = [];
    if (!onScreen) flags.push('not-on-screen');
    if (Math.abs(delta) > th.maxLagSec) flags.push('off-sync');
    rows.push({ word: w.word, wordAt: w.start, beat: i + 1, event: e, eventAt, delta, onScreen, flags });
  }
  return rows.sort((a, b) => a.wordAt - b.wordAt);
}
