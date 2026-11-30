// Music cues name beats by number, so an inserted, removed or moved beat leaves a cue over the wrong beats. A record of the beats
// each cue was set over finds them again: yt cut lint warns, yt audio music follow moves the ranges.
//
// The record is <output>/build/music-anchors-<list name>.json (a Short has its own output):
//   { version: 1, cues: [{ src, from, to, in, beats: [{ voice, label, src, in }] }] }
// one entry per cue, with every beat of the cut as it was. It is written by a yt cut timeline that worked and by yt audio music
// apply and follow with --write. A cue whose src, from, to or in changed since was set by someone, so it is recorded again as it
// is now. A cue that should move keeps its old entry until it is moved or kept, so the warning stays.
import fs from 'node:fs';
import path from 'node:path';

import { rawSpan } from '../../roughcut/lib/timeline.mjs';

export const anchorsPath = (config, file) => path.join(config.paths.output, 'build', `music-anchors-${path.basename(file, '.json')}.json`);

/** The saved record, or null when there is none or it cannot be read (it is only a memory of the last build). */
export function readAnchors(config, file) {
  try {
    const r = JSON.parse(fs.readFileSync(anchorsPath(config, file), 'utf8'));
    return r?.version === 1 && Array.isArray(r.cues) ? r : null;
  } catch {
    return null;
  }
}

const words = (s) => (typeof s === 'string' ? s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : '');

/** What tells one beat of a raw cut list from another: its line, its label and where its clip starts. */
export const beatKeys = (raw) => (raw.beats ?? []).map((b) => ({ voice: words(b?.voice), label: words(b?.label), src: b?.src ?? null, in: rawSpan(b)?.inSec ?? null }));

// how sure it is that two keys are one beat; 0 is not the same
function alike(a, b) {
  let n = 0;
  if (a.voice && a.voice === b.voice) n += 3;
  if (a.src !== null && a.src === b.src && a.in === b.in) n += 3;
  if (a.label && a.label === b.label && a.src === b.src) n += 2;
  return n;
}

/**
 * Where each old beat is now: the alignment in order with the most likeness. Returns for every old index { at } (its index now)
 * or { lo, hi } (it has no sure place: the new beats between its found neighbours are lo to hi, none when hi < lo).
 */
export function alignBeats(old, now) {
  const n = old.length;
  const m = now.length;
  const best = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = alike(old[i], now[j]);
      best[i][j] = Math.max(best[i + 1][j], best[i][j + 1], s ? s + best[i + 1][j + 1] : 0);
    }
  }
  const pairs = [];
  for (let i = 0, j = 0; i < n && j < m;) {
    const s = alike(old[i], now[j]);
    if (s && best[i][j] === s + best[i + 1][j + 1]) pairs.push([i++, j++]);
    else if (best[i + 1][j] >= best[i][j + 1]) i++;
    else j++;
  }
  const out = new Array(n);
  let pi = -1;
  let pj = -1;
  for (const [i, j] of [...pairs, [n, m]]) {
    const same = i - pi === j - pj;
    // as many new beats as old ones between two found neighbours: they are the same beats, edited in place
    for (let k = pi + 1; k < i; k++) out[k] = same ? { at: pj + (k - pi) } : { lo: pj + 1, hi: j - 1 };
    if (i < n) out[i] = { at: j };
    pi = i;
    pj = j;
  }
  return out;
}

const sameRef = (c, r) => c?.src === r.src && c?.from === r.from && (c?.to ?? null) === r.to && (c?.in ?? null) === r.in;
const range = (from, to) => (to === null || to === from ? `beat ${from}` : `beats ${from} to ${to}`);

/**
 * The cues of raw.music whose beats are elsewhere now: [{ index, src, from, to, newFrom, newTo, gone, hole }]. newTo is null for a
 * cue without a `to`. gone: none of its beats are left, so there is nothing to move it to. hole: the beats now between this cue and
 * the next one when the two touched before, as [first, last], else null.
 */
export function movedCues(raw, record) {
  const music = Array.isArray(raw?.music) ? raw.music : [];
  if (!record || !music.length) return [];
  const now = beatKeys(raw);
  const maps = new Map();
  const places = music.map((c) => {
    const r = record.cues.find((x) => sameRef(c, x));
    if (!r || !Number.isInteger(r.from)) return null;
    const text = JSON.stringify(r.beats);
    if (!maps.has(text)) maps.set(text, alignBeats(r.beats, now));
    const map = maps.get(text);
    const first = map[r.from - 1];
    const last = map[(r.to ?? r.from) - 1];
    if (!first || !last) return null;
    const from = (first.at ?? first.lo) + 1;
    const to = r.to === null ? null : (last.at ?? last.hi) + 1;
    const gone = r.to === null ? first.at === undefined && first.hi < first.lo : to < from;
    return { from, to, gone };
  });
  const out = [];
  music.forEach((c, i) => {
    const p = places[i];
    if (!p || (p.from === c.from && p.to === (c.to ?? null) && !p.gone)) return;
    out.push({ index: i, src: c.src, from: c.from, to: c.to ?? null, newFrom: p.from, newTo: p.to, gone: p.gone, hole: null });
  });
  // two cues that touched and no longer do
  const at = (i) => out.find((m) => m.index === i);
  for (const m of out) {
    if (m.gone || m.to === null) continue;
    const next = music.findIndex((c) => c?.from === m.to + 1);
    if (next === -1 || at(next)?.gone) continue;
    const start = at(next)?.newFrom ?? music[next].from;
    if (start > m.newTo + 1) m.hole = [m.newTo + 1, start - 1];
  }
  music.forEach((c, i) => {
    if (at(i) || !Number.isInteger(c?.to)) return;
    const next = out.find((m) => !m.gone && m.from === c.to + 1);
    if (next && next.newFrom > c.to + 1) next.hole = [c.to + 1, next.newFrom - 1];
  });
  return out;
}

/** One line for a moved cue. */
export function movedLine(m) {
  const cue = `music cue ${m.index + 1} (${m.src}, ${range(m.from, m.to)})`;
  if (m.gone) return `${cue}: the beats it was set over are gone`;
  return `${cue}: its beats are now ${range(m.newFrom, m.newTo)}${m.hole ? `, which leaves no music on ${range(...m.hole)} (the cues touched before)` : ''}`;
}

/** The lint warnings for a cut list. Reads the record, writes nothing. */
export function musicFollowWarnings(raw, { config, file }) {
  if (!file || !config?.paths?.output) return [];
  return movedCues(raw, readAnchors(config, file)).map((m) => `${movedLine(m)}. Beats were added, removed or moved since the cue was set; yt audio music follow --write moves it, --keep says it is right as it is`);
}

/** Saves what each cue sits over. A cue that should move keeps its old entry, unless keep is true. */
export function recordAnchors(raw, { config, file, keep = false }) {
  const music = Array.isArray(raw?.music) ? raw.music : [];
  const before = readAnchors(config, file);
  if (!music.length && !before) return;
  const moved = keep ? [] : movedCues(raw, before).map((m) => m.index);
  const beats = beatKeys(raw);
  const cues = music.map((c, i) => (moved.includes(i) ? before.cues.find((x) => sameRef(c, x)) : { src: c?.src ?? null, from: c?.from ?? null, to: c?.to ?? null, in: c?.in ?? null, beats }));
  const f = anchorsPath(config, file);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.part`, `${JSON.stringify({ version: 1, cues })}\n`);
  fs.renameSync(`${f}.part`, f);
}

/** The cut list with every moved cue on its beats (a gone one stays as it is). Only from and to change. */
export function followMusic(raw, moved) {
  const by = new Map(moved.filter((m) => !m.gone).map((m) => [m.index, m]));
  return { ...raw, music: raw.music.map((c, i) => (by.has(i) ? { ...c, from: by.get(i).newFrom, ...(by.get(i).newTo === null ? {} : { to: by.get(i).newTo }) } : c)) };
}
