// inner-source-cut: a camera cut inside a footage beat's window, or a footage shot under a second.
// Owner, 2026-12-14, ai-vs-ai-rts C295: "shot flickers <1 s across the whole video", the picture jumping A-B-A inside one beat.
// The follow cameras cut to another view in the middle of a take; the cut times come from lib/source-cuts.mjs
// (or cut.sourceCuts). Fix: move or trim the window so no cut is inside it, or end the beat at the cut and let the
// neighbouring shot run on. Pieces under qa.innerCut.minShotSec count as flicker.
import { DEFAULT_QA } from './qa-config.mjs';
import { recordingOf } from './qa-jerk.mjs';
import { fmtTimeline } from './timeline.mjs';

/** beats: [{ n, kind, footage, src, inSec, durSec, speed, start, refrain, flashOk }]. Returns [{ beat, rule, severity, evidence, t }]. */
export function checkInnerSourceCuts(beats, { media = {}, excerpts = {}, sourceCuts = {} } = {}, th = DEFAULT_QA.innerCut) {
  const C = { ...DEFAULT_QA.innerCut, ...(th ?? {}) };
  const out = [];
  for (const b of beats) {
    if (b.kind !== 'clip' || b.footage === false || !b.src || b.refrain || !Number.isFinite(b.inSec) || !(b.durSec > 0)) continue;
    const speed = b.speed || 1;
    const r = recordingOf(b.src, media, excerpts);
    const from = r.off + b.inSec;
    const to = from + b.durSec;
    const at = Number.isFinite(b.start) ? ` (${fmtTimeline(b.start)})` : '';
    const cuts = (sourceCuts?.[r.rec] ?? sourceCuts?.[b.src] ?? []).filter((c) => c > from + C.edgeSec && c < to - C.edgeSec).sort((x, y) => x - y);
    if (cuts.length) {
      const bounds = [from, ...cuts, to];
      const pieces = bounds.slice(1).map((e, i) => (e - bounds[i]) / speed);
      out.push({ beat: b.n, rule: 'inner-source-cut', severity: 'error', t: Number.isFinite(b.start) ? b.start + (cuts[0] - from) / speed : undefined,
        evidence: `beat ${b.n}${at} plays ${pieces.length} shots: its source camera cuts at ${cuts.map((c) => c.toFixed(2)).join(', ')} s of the recording, inside the window ${from.toFixed(2)} to ${to.toFixed(2)} s (pieces ${pieces.map((p) => p.toFixed(2)).join(', ')} s${pieces.some((p) => p < C.minShotSec) ? `, under ${C.minShotSec} s is a flicker` : ''}). Move the window off the cut, or end the beat at it and extend the shot next to it, or waive it with the reason` });
    } else if (!b.flashOk && b.durSec / speed < C.minShotSec - 1e-9) {
      out.push({ beat: b.n, rule: 'inner-source-cut', severity: 'error', t: b.start,
        evidence: `beat ${b.n}${at} is a footage shot of ${(b.durSec / speed).toFixed(2)} s, under ${C.minShotSec} s: it flickers like a filler. Hold it longer, drop it and extend the shot next to it, or waive it with the reason` });
    }
  }
  return out;
}
