// underline-offset: a highlight's underline (fx.kind on a footage beat) sits within qa.underline.maxRows rows of its phrase on the
// frames where the phrase is on screen once the underline is drawn. A warning. The phrase is found in the OCR lines of the
// preview's frames; the underline is looked for as pixels of the highlight's colour (config look.motion.highlight) just below
// the line. Frames: the jpgs the gate already read, scaled to qa.underline.w x h.
//
// Not ported from the older project: underline-smooth (it measured the width of the underline frame by frame on a 60 fps render
// of a terminal window with a known position; the footage underline moves with the camera, so its box is not known from the plan).
import { DEFAULT_QA } from './qa-config.mjs';
import { norm } from './verify.mjs';

/** "#f2b33d" or "f2b33d" as [r, g, b]. */
export const hexRgb = (hex) => {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
};

/**
 * Is there an underline of `rgb` colour within maxRows rows below a line of text? box is the line's OCR box ([x, y, w, h], 0..1).
 * Returns { found, offsetRows }: how far below the line's bottom the nearest underline row is, in rows of the line's own height.
 */
export function underlineBelow(frame, w, h, box, color, th = DEFAULT_QA.underline) {
  const [r0, g0, b0] = color;
  const x0 = Math.max(0, Math.floor(box[0] * w));
  const x1 = Math.min(w, Math.ceil((box[0] + box[2]) * w));
  const lh = box[3] * h;
  const bottom = (box[1] + box[3]) * h;
  const y0 = Math.max(0, Math.floor(bottom - 0.6 * lh));
  const y1 = Math.min(h - 1, Math.ceil(bottom + 1.6 * lh));
  const need = Math.max(th.minPx, th.minShare * (x1 - x0));
  let best = null;
  for (let y = y0; y <= y1; y++) {
    let n = 0;
    for (let x = x0; x < x1; x++) {
      const i = (y * w + x) * 3;
      if (Math.abs(frame[i] - r0) < th.tol && Math.abs(frame[i + 1] - g0) < th.tol && Math.abs(frame[i + 2] - b0) < th.tol) n++;
    }
    // of the underline rows near the line (the line below has its own underline), the one closest to this line's bottom
    if (n >= need && (best === null || Math.abs(y - bottom) < Math.abs(best - bottom))) best = y;
  }
  return { found: best !== null, offsetRows: best !== null ? +((best - bottom) / (lh * 1.3)).toFixed(2) : null };
}

/** The OCR line that holds the target's first words (three, then two, then one: a phrase that wraps shows only its first words), or null. */
export function phraseLine(lines, target, labelStrip = DEFAULT_QA.pixels.labelStrip) {
  const words = norm(String(target)).split(' ').filter(Boolean);
  for (const n of [3, 2, 1]) {
    const part = words.slice(0, n).join(' ');
    if (!part) continue;
    const hit = lines.find((l) => l.box && l.box[1] < labelStrip && norm(l.text).includes(part));
    if (hit) return hit;
  }
  return null;
}

/** rows: [{ beat, at, found, offsetRows }] in time order. One flag per beat, at the first frame that is off. */
export function checkUnderlineRows(rows, th = DEFAULT_QA.underline) {
  const seen = new Set();
  const flags = [];
  for (const r of rows) {
    if (seen.has(r.beat) || (r.found && Math.abs(r.offsetRows) <= th.maxRows)) continue;
    seen.add(r.beat);
    flags.push({ beat: r.beat, rule: 'underline-offset', severity: 'warn', t: r.at, evidence: r.found ? `the underline at ${r.at} s is ${r.offsetRows} rows from its phrase: it must sit within ${th.maxRows === 1 ? 'one row' : `${th.maxRows} rows`}` : `no underline within a row of its phrase at ${r.at} s (the phrase is on screen)` });
  }
  return flags;
}
