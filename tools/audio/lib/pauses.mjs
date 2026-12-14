// The real pauses in a voice recording, and the line edges moved onto them. Whisper's word times can sit
// up to a second off the sound (a last word stretched into the pause, or a whole stretch early), so cutting
// a continuous recording between two lines at the halfway point of those times can land inside a word: the
// owner heard a clipped syllable, then a gap, then the rest of it (gta6, 2026-11-24, 33 of 57 joins). When a
// clear pause sits between two lines, the line before ends where the pause starts and the next line starts
// where it ends, so voicePieces (retime.mjs) cuts in silence and places the first word where it is heard.
import { spawnSync } from 'node:child_process';

/** Quiet stretches at least minSec long, below noiseDb: [{ start, end }] in recording seconds. */
export function recordingPauses(file, { noiseDb = -45, minSec = 0.08 } = {}) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `silencedetect=noise=${noiseDb}dB:d=${minSec}`, '-f', 'null', '-'], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${r.stderr.trim().split('\n').at(-1)}`);
  return parseSilences(r.stderr);
}

/** silencedetect's log as [{ start, end }]. */
export function parseSilences(log) {
  const out = [];
  let start = null;
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === 'start') start = Math.max(0, Number(m[2]));
    else if (start != null) {
      out.push({ start, end: Number(m[2]) });
      start = null;
    }
  }
  return out;
}

/**
 * The spans with each join between two heard lines moved onto the longest pause near it: within windowSec of
 * both edges, at least minPauseSec long, and inside the two lines (after the first one starts, before the next
 * one ends). A join with no such pause keeps its word times. Returns new span objects; the input is not changed.
 */
export function snapToPauses(spans, pauses, { windowSec = 1.2, minPauseSec = 0.25 } = {}) {
  const out = spans.map((s) => ({ ...s }));
  const heard = out.filter((s) => s.from != null).sort((a, b) => a.from - b.from);
  for (let k = 0; k + 1 < heard.length; k++) {
    const a = heard[k];
    const b = heard[k + 1];
    // two lines with speech between them (a beat taken out of the cut): each edge snaps only to a pause beside its own
    // word, never to a pause in the speech that belongs to no beat
    if (b.from - a.to > 2 * windowSec) {
      const long = (p) => p.end - p.start >= minPauseSec;
      const after = pauses.filter((p) => long(p) && p.start > a.from && p.start >= a.to - windowSec && p.start <= a.to + windowSec);
      if (after.length) a.to = after.reduce((x, y) => (y.end - y.start > x.end - x.start ? y : x)).start;
      const before = pauses.filter((p) => long(p) && p.end < b.to && p.end >= b.from - windowSec && p.end <= b.from + windowSec);
      if (before.length) b.from = before.reduce((x, y) => (y.end - y.start > x.end - x.start ? y : x)).end;
      continue;
    }
    const lo = Math.min(a.to, b.from) - windowSec;
    const hi = Math.max(a.to, b.from) + windowSec;
    const near = pauses.filter((p) => p.end - p.start >= minPauseSec && p.start < hi && p.end > lo && p.start > a.from && p.end < b.to);
    if (!near.length) continue;
    const p = near.reduce((x, y) => (y.end - y.start > x.end - x.start ? y : x));
    a.to = p.start;
    b.from = p.end;
  }
  return out;
}

/** Where each join between two heard lines lands against the real pauses: [{ beat, next, shift, noPause }]. shift is how far
 * the word times sat from the pause (seconds, the larger edge); noPause marks a join with no clear pause near it, which
 * the cut has to make inside the sound. Same window and pause length as snapToPauses. */
export function joinDrift(spans, pauses, { windowSec = 1.2, minPauseSec = 0.25 } = {}) {
  const heard = spans.filter((s) => s.from != null).sort((a, b) => a.from - b.from);
  const snapped = snapToPauses(heard, pauses, { windowSec, minPauseSec });
  const out = [];
  for (let k = 0; k + 1 < heard.length; k++) {
    const a = heard[k];
    const b = heard[k + 1];
    const noPause = snapped[k].to === a.to && snapped[k + 1].from === b.from;
    const shift = Math.max(Math.abs(snapped[k].to - a.to), Math.abs(snapped[k + 1].from - b.from));
    out.push({ beat: a.beat, next: b.beat, shift: Number(shift.toFixed(2)), noPause });
  }
  return out;
}

/**
 * The lines of a drift report to print. A join with no pause is a warning each: the cut lands in the sound there. Joins
 * whose word times sat more than driftSec off the pause are fixed by the snapping, so they get one summary line, not a
 * warning each (51 warnings on gta6 would bury the one that matters).
 */
export function driftWarnings(drift, { driftSec = 0.3 } = {}) {
  const out = drift.filter((d) => d.noPause).map((d) => `warning: beat ${d.beat} -> ${d.next}: no pause found between the lines, so the cut there lands in the sound; check it by ear or re-record with a breath between them`);
  const far = drift.filter((d) => !d.noPause && d.shift > driftSec);
  if (far.length) {
    const worst = far.reduce((x, y) => (y.shift > x.shift ? y : x));
    out.push(`${far.length} of ${drift.length} joins had word times more than ${driftSec} s off the real pause (largest ${worst.shift.toFixed(2)} s, beat ${worst.beat} -> ${worst.next}); the cut uses the pause`);
  }
  return out;
}

/** A reader of a recording's loudness: (t, sec) -> dB over sec seconds from t (16 kHz mono). */
export function levelReader(file) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}`);
  const x = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2));
  return (t, sec) => {
    const a = Math.max(0, Math.round(t * 16000));
    const b = Math.min(x.length, a + Math.max(1, Math.round(sec * 16000)));
    let s = 0;
    for (let i = a; i < b; i++) s += (x[i] / 32768) ** 2;
    return 10 * Math.log10(s / Math.max(1, b - a) + 1e-12);
  };
}

/**
 * Voice pieces whose start or end cuts into the sound: [{ beat, side, at, t, db }]. pieces: [{ beat, srcSec, endSec, t }]
 * in recording seconds (t: the piece's start on the timeline). levelDb: (t, sec) -> dB. The first and last edgeSec of
 * each piece are measured; above speechDb is speech, which the listener hears as a clipped syllable, a gap, then the
 * rest of the word. The very start and end of the recording are not cuts.
 */
export function cutsInSpeech(pieces, levelDb, { speechDb = -40, edgeSec = 0.02, recordingSec = Infinity } = {}) {
  const out = [];
  for (const p of pieces) {
    const start = levelDb(p.srcSec, edgeSec);
    if (p.srcSec > edgeSec && start > speechDb) out.push({ beat: p.beat, side: 'start', at: p.srcSec, t: p.t, db: Math.round(start) });
    const end = levelDb(p.endSec - edgeSec, edgeSec);
    if (p.endSec < recordingSec - edgeSec && end > speechDb) out.push({ beat: p.beat, side: 'end', at: p.endSec, t: p.t + (p.endSec - p.srcSec), db: Math.round(end) });
  }
  return out;
}

/**
 * Voice pieces that sit on each other on the timeline: [{ beat, next, kind, severity, t, sec }], t the second piece's place.
 * pieces: [{ beat, start, end, wordsFrom, wordsTo }] in timeline seconds (the clip, and its first and last word). 'words': both
 * speak at once, an error. 'clips': a quiet head or tail covers the other clip. 'gap': less than minGapSec between the last
 * word and the next first one, unless joined(a, b) says the two are halves of one sentence. frameSec: rounding allowed.
 */
export function voiceSpacing(pieces, { minGapSec = 0.1, joined = () => false, frameSec = 0.04 } = {}) {
  const at = [...pieces].sort((a, b) => a.start - b.start);
  const out = [];
  const add = (a, b, kind, severity, t, sec) => out.push({ beat: a.beat, next: b.beat, kind, severity, t, sec });
  at.forEach((b, k) => {
    if (!k) return;
    // against the piece that reaches furthest so far, so a long clip over several others is found for each
    const a = at.slice(0, k).reduce((x, y) => (y.wordsTo > x.wordsTo ? y : x));
    const words = a.wordsTo - b.wordsFrom;
    if (words > frameSec) return add(a, b, 'words', 'error', b.wordsFrom, words);
    const clips = a.end - b.start;
    if (clips > frameSec) return add(a, b, 'clips', 'warn', b.start, clips);
    if (-words < minGapSec - 1e-6 && !joined(a.beat, b.beat)) add(a, b, 'gap', 'warn', b.wordsFrom, Math.max(0, -words));
  });
  return out;
}
