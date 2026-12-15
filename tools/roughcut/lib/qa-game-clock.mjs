// same-game-moment and clock-step-back: the game clock of each footage beat, read at the joins.
// Owner rule (AGENTS.md, 2026-12-14): "Never show the same moment from two cameras back to back". Owner, ai-vs-ai-rts
// 2026-12-15: a round's shots went 3:45, 3:30, 3:34 (the game clock steps back). replayed-footage and same-moment-zoom
// compare source frames or windows, so two cameras of one moment (different recordings) pass them. This one compares the game
// clock instead. Warnings only; the beats and times are named.
//
// A beat's game clock: `gameClock` ("12:49" or seconds) on the beat, else the first "(M:SS" in its label, else its note.
// Its round: `round` on the beat, else "m-rN-" / "mk-rN-" / "round N" in the label, else RN at the start of its source key.
// Its camera: `cam` on the beat, else "<name> cam" in the label, else the C or G after RN in the source key.
import { DEFAULT_QA } from './qa-config.mjs';
import { fmtTimeline } from './timeline.mjs';

/** "12:49", "12:49.5" or seconds -> seconds, or null. */
export function parseClock(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const m = /^\s*(\d+):(\d{1,2})(?:\.(\d+))?\s*$/.exec(String(v ?? ''));
  if (m) return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? Number(`0.${m[3]}`) : 0);
  const n = Number(v);
  return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : null;
}

/** { clock, round, cam } from a raw cut beat (its fields, label, note and source key), each null when not known. */
export function momentOf(raw) {
  const text = `${raw.label ?? ''}`;
  const clockText = raw.gameClock ?? (/\((\d+:\d\d(?:\.\d+)?)/.exec(text) ?? /\((\d+:\d\d(?:\.\d+)?)/.exec(raw.note ?? ''))?.[1];
  const clock = parseClock(clockText);
  const roundM = /\b(?:m|mk)-r(\d+)-/i.exec(text) ?? /\bround (\d+)\b/i.exec(text) ?? /^R(\d+)/.exec(raw.src ?? '');
  const round = raw.round ?? (roundM ? Number(roundM[1]) : null);
  const camText = /\b(\w+)\s+cam\b/i.exec(text)?.[1]?.toLowerCase();
  const key = /^R\d+B?([CG])/.exec(raw.src ?? '')?.[1];
  const cam = raw.cam ?? camText ?? (key ? key.toLowerCase() : null);
  return { clock, round, cam };
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/**
 * beats in cut order: [{ n, kind, footage, src, durSec, speed, start, refrain, clock, round, cam }]. Neighbours only (beat n-1 and n).
 * Returns [{ beat, rule, severity: 'warn', evidence, t }] on the later beat of each pair.
 */
export function checkGameClock(beats, th = DEFAULT_QA.gameClock) {
  const T = { ...DEFAULT_QA.gameClock, ...(th ?? {}) };
  const out = [];
  for (let i = 1; i < beats.length; i++) {
    const [a, b] = [beats[i - 1], beats[i]];
    if (b.refrain || a.footage === false || b.footage === false || a.kind !== 'clip' || b.kind !== 'clip') continue;
    if (a.clock === null || b.clock === null || a.clock === undefined || b.clock === undefined) continue;
    if (a.round === null || a.round !== b.round) continue;
    const dur = (x) => (x.durSec > 0 ? x.durSec / (x.speed || 1) : 0);
    const at = Number.isFinite(b.start) ? fmtTimeline(b.start) : null;
    const pair = `beat ${a.n} (game ${fmt(a.clock)}) and beat ${b.n} (game ${fmt(b.clock)})${at ? `, at ${at}` : ''}`;
    // two cameras on one moment: the game-clock windows overlap by more than overlapSec and the cameras differ
    const overlap = Math.min(a.clock + dur(a), b.clock + dur(b)) - Math.max(a.clock, b.clock);
    const otherCam = a.cam && b.cam ? a.cam !== b.cam : a.src !== b.src;
    if (otherCam && a.src !== b.src && overlap > T.overlapSec) {
      out.push({ beat: b.n, rule: 'same-game-moment', severity: 'warn', t: b.start,
        evidence: `${pair} show the same game moment (${overlap.toFixed(1)} s of the game clock in common) from two cameras back to back. Show different moments, or waive it with the reason` });
      continue;
    }
    if (b.clock < a.clock - T.stepBackSec) {
      out.push({ beat: b.n, rule: 'clock-step-back', severity: 'warn', t: b.start,
        evidence: `${pair}: the game clock steps back ${(a.clock - b.clock).toFixed(0)} s at this join (limit ${T.stepBackSec} s). Put the beats in game order, or waive it with the reason (a flashback or a replay)` });
    }
  }
  return out;
}
