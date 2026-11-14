// Where each voice line sits in a reading, for yt audio level, shape and calibrate.
//
// A position set is { lines: [{ n, slug?, start, end }], pieces: [{ start, end, lines: [n] }] }, seconds in the file.
// A piece is audio cut from one place and laid down whole (a run of lines read in one take is one piece); nothing the
// shaping does to a piece reaches outside it.
//
// Three sources, nearest first:
//   <stem>.lines.json        written by yt audio shape next to its output (the lines moved when the tempo changed)
//   voice-assembled.json     the report of yt voice assemble: lines in take time, pieces with `at` in the reading
//   a words file + the cut   one take: each voiced beat's first and last word (voiceSpans in retime.mjs)
import fs from 'node:fs';
import path from 'node:path';

const round3 = (x) => Math.round(x * 1000) / 1000;
export const CHAIN = /^(.*)\.(level|shape|clean|loud)$/;

/** The reading's report as positions. A line's place in the reading is its piece's `at` plus its offset into the piece. */
export function readingPositions(report) {
  if (!Array.isArray(report?.lines) || !Array.isArray(report?.pieces)) throw new Error('not an assemble report (needs lines and pieces)');
  const byN = new Map(report.lines.filter((l) => !l.missing).map((l) => [l.n, l]));
  const lines = [];
  const pieces = [];
  for (const p of report.pieces) {
    if (!Number.isFinite(p.at) || !Number.isFinite(p.sec) || !Number.isFinite(p.from)) throw new Error('a piece of the report has no at, sec or from; run yt voice assemble again');
    const mine = [];
    for (const n of p.lines) {
      const l = byN.get(n);
      if (!l) continue;
      lines.push({ n, slug: l.slug, start: round3(p.at + (l.from - p.from)), end: round3(p.at + (l.to - p.from)) });
      mine.push(n);
    }
    pieces.push({ start: round3(p.at), end: round3(p.at + p.sec), lines: mine });
  }
  return finish({ lines, pieces });
}

/**
 * One take, from its heard words: spans are [{ beat, from, to }] (voiceSpans; null when never heard). Each line is its own
 * piece, with beforeSec and afterSec of air around it, cut back to the midpoint where two lines come close.
 */
export function spanPositions(spans, { beforeSec = 0.12, afterSec = 0.25, total = Infinity } = {}) {
  const heard = spans.filter((s) => Number.isFinite(s.from) && Number.isFinite(s.to)).sort((a, b) => a.from - b.from);
  const lines = heard.map((s) => ({ n: s.beat, start: round3(s.from), end: round3(s.to) }));
  const pieces = heard.map((s) => ({ start: Math.max(0, s.from - beforeSec), end: Math.min(total, s.to + afterSec), lines: [s.beat] }));
  for (let i = 0; i + 1 < pieces.length; i++) {
    if (pieces[i].end > pieces[i + 1].start) pieces[i].end = pieces[i + 1].start = (heard[i].to + heard[i + 1].from) / 2;
  }
  for (const p of pieces) { p.start = round3(p.start); p.end = round3(p.end); }
  return finish({ lines, pieces });
}

function finish(pos) {
  pos.lines.sort((a, b) => a.start - b.start);
  pos.pieces.sort((a, b) => a.start - b.start);
  if (!pos.lines.length) throw new Error('no lines with a place in the reading');
  return pos;
}

/** A saved lines file (yt audio shape writes one) or an assemble report. */
export function parsePositions(json) {
  if (Array.isArray(json?.lines) && json.lines.length && json.lines.every((l) => Number.isFinite(l.start) && Number.isFinite(l.end)) && Array.isArray(json.pieces)) return finish({ lines: json.lines, pieces: json.pieces });
  return readingPositions(json);
}

/**
 * The file that says where the lines of `file` are. The chain adds a suffix at each step (.clean, .shape, .level, .loud), so
 * the name is stripped one suffix at a time, looking for <stem>.lines.json first and, last, the assemble report <stem>.json.
 * dirs: other folders to look in (the output's audio folder). Returns a path or null.
 */
export function locate(file, dirs = [], exists = fs.existsSync) {
  const where = [...new Set([path.dirname(file), ...dirs])];
  let s = path.basename(file, path.extname(file));
  for (;;) {
    for (const d of where) if (exists(path.join(d, `${s}.lines.json`))) return path.join(d, `${s}.lines.json`);
    const m = CHAIN.exec(s);
    if (!m) break;
    s = m[1];
  }
  for (const d of where) if (exists(path.join(d, `${s}.json`))) return path.join(d, `${s}.json`);
  return null;
}

/** The words file that goes with a take, by the same suffix stripping: <stem>.words.json. */
export function locateWords(file, dirs = [], exists = fs.existsSync) {
  const where = [...new Set([path.dirname(file), ...dirs])];
  let s = path.basename(file, path.extname(file));
  for (;;) {
    for (const d of where) if (exists(path.join(d, `${s}.words.json`))) return path.join(d, `${s}.words.json`);
    const m = CHAIN.exec(s);
    if (!m) return null;
    s = m[1];
  }
}

/** The stem of a chain file with its step suffixes removed (voice-assembled.clean.shape -> voice-assembled). */
export function baseStem(file) {
  let s = path.basename(file, path.extname(file));
  for (let m = CHAIN.exec(s); m; m = CHAIN.exec(s)) s = m[1];
  return s;
}
