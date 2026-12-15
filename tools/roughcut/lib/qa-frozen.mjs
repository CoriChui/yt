// Frozen frame: a footage or artifact beat whose picture does not change at all for a stretch. `still-picture`
// reads a window of qa.stillPicture.maxSec (3 s) and so passes a 2 s freeze (a "hold" beat that repeats the last
// frame of the shot before it). This one reads the longest run of frames where next to nothing changed, at any
// length from qa.frozenFrame.warnSec. Owner, 2026-12-15 (C395): "this selected beat is frozen frame" (a 2.3 s
// hold of the dogs-first-try reply card at 2:06, waived as still-picture and under the 3 s limit anyway).
import { DEFAULT_QA } from './qa-config.mjs';

/** Longest run of frames in [k0, k1) of the gray clip g where at most `maxPx` pixels changed by more than `level`: { sec, t }. */
export function frozenRun(g, k0, k1, { level = DEFAULT_QA.inBeat.changedLevel, maxPx = DEFAULT_QA.frozenFrame.maxPx } = {}) {
  let best = { sec: 0, t: 0 };
  let from = null;
  const end = Math.min(k1, g.count);
  const close = (k) => {
    if (from === null) return;
    const sec = (k - from) / g.fps;
    if (sec > best.sec) best = { sec, t: from / g.fps };
    from = null;
  };
  for (let k = Math.max(1, k0 + 1); k < end; k++) {
    const a = (k - 1) * g.n;
    const b = k * g.n;
    let c = 0;
    for (let i = 0; i < g.n && c <= maxPx; i++) if (Math.abs(g.buf[a + i] - g.buf[b + i]) > level) c++;
    if (c <= maxPx) { if (from === null) from = k - 1; } else close(k - 1);
  }
  close(end - 1);
  return best;
}

/** The verdict for a beat, or null. beat: { shows, held, peak, voice, len }, run: frozenRun, heldShown: the held label is on screen. */
export function frozenVerdict(beat, run, heldShown, cfg = DEFAULT_QA) {
  const F = cfg.frozenFrame;
  if (!F || (beat.shows !== 'artifact' && beat.shows !== 'person')) return null;
  if (run.sec < F.warnSec) return null;
  if (beat.held && heldShown) return null;
  if (beat.peak === 'reveal' && !String(beat.voice ?? '').trim() && beat.len <= cfg.stillPicture.revealHoldMaxSec) return null;
  const sev = run.sec >= F.errorSec ? 'error' : 'warn';
  return { severity: sev, evidence: `frozen frame: the picture does not change at all for ${run.sec.toFixed(1)} s from ${run.t.toFixed(1)} s in (a repeated last frame or a held card); cut the hold, give the shot motion, or label a held result with "held"` };
}
