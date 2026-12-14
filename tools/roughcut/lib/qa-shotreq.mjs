// Checks for lines of a video's shot-requirements.md that the cut list and motion list can answer (all warnings: the owner
// decides). See tools/shotreq/lib/map.mjs for how each line maps to them.
//   footage-full-width  a footage beat on a source with no screens crop, or a crop that does not fill the frame's width
//   repeat-mark         the same kind (and colour) of mark on the same subject again within the next 3 beats
//   label-repeat        a label text that was already on a mark in one of the two beats before
import { fmtTimeline } from './timeline.mjs';

const centre = (m) => {
  const b = m.box ?? m.keys?.find((k) => Array.isArray(k.box))?.box, t = m.target ?? m.keys?.find((k) => k.target)?.target ?? m.pos;
  if (Array.isArray(b) && b.length === 4) return [b[0] + b[2] / 2, b[1] + b[3] / 2];
  return Array.isArray(t) && t.length === 2 ? t : null;
};
const marksOf = (shot) => (Array.isArray((shot?.props ?? shot)?.marks) ? (shot.props ?? shot).marks.filter((m) => m && typeof m === 'object') : []);

/** beats: [{ n, kind, footage, src, start, terminal }]; screens: { src: { crop } }; frame: { width, height }. */
export function checkFullWidth(beats, screens, frame, { tol = 0.02 } = {}) {
  const out = [];
  const want = frame.width / frame.height;
  for (const b of beats) {
    if (b.kind !== 'clip' || b.footage === false || b.terminal) continue;
    const at = Number.isFinite(b.start) ? ` (${fmtTimeline(b.start)})` : '';
    const crop = screens?.[b.src]?.crop;
    if (!crop) {
      out.push({ beat: b.n, rule: 'footage-full-width', severity: 'warn', t: b.start, evidence: `beat ${b.n}${at} shows ${b.src} with no screens crop, so the recording's sidebar or margins can show. Add a crop to its picture in cut.json screens (owner: every game shot fills the frame width)` });
    } else if (Math.abs(crop[2] / crop[3] - want) / want > tol) {
      out.push({ beat: b.n, rule: 'footage-full-width', severity: 'warn', t: b.start, evidence: `beat ${b.n}${at}: the ${b.src} crop is ${crop[2]}x${crop[3]} (${(crop[2] / crop[3]).toFixed(2)}), the frame is ${want.toFixed(2)}, so it is letterboxed or cut instead of filling the width` });
    }
  }
  return out;
}

/** items: [{ beat, shot }] in any order. Returns repeat-mark and label-repeat flags. */
export function checkMarkRepeats(items, { near = 60, stretch = 3 } = {}) {
  const by = new Map();
  for (const it of items) by.set(it.beat, [...(by.get(it.beat) ?? []), ...marksOf(it.shot)]);
  const out = [];
  for (const n of [...by.keys()].sort((a, b) => a - b)) {
    const back = [];
    for (let d = 1; d <= stretch; d++) for (const p of by.get(n - d) ?? []) back.push({ ...p, _d: d });
    for (const m of by.get(n)) {
      const same = back.find((p) => p.kind === m.kind && (!p.color || !m.color || p.color === m.color) && ((p.label && p.label === m.label) || (!p.label && !m.label && centre(p) && centre(m) && Math.hypot(centre(p)[0] - centre(m)[0], centre(p)[1] - centre(m)[1]) <= near)));
      if (same) out.push({ beat: n, rule: 'repeat-mark', severity: 'warn', evidence: `beat ${n} marks ${m.label ? `"${m.label}"` : 'the same spot'} with a ${m.kind} again; beat ${n - same._d} did the same. Keep one mark per subject in a stretch: vary it or drop the repeat` });
      if (m.label) {
        const seen = [1, 2].some((d) => (by.get(n - d) ?? []).some((p) => p.label === m.label));
        if (seen) out.push({ beat: n, rule: 'label-repeat', severity: 'warn', evidence: `beat ${n} labels "${m.label}" again within two beats; a thing already named needs no tag (labels only when it is not clear what or whose it is)` });
      }
    }
  }
  return out;
}
