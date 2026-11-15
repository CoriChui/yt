// Glyph checks for `yt cut qa`: big outlined text (the chapter numbers) must show a clean outline.
// A plain text stroke also draws the inside lines where a variable font's contours overlap (the "4" shows
// a box inside it, the "2" does not). Two checks, both deterministic:
//   outlineHoles  pixels: count the closed regions inside the outlined digits and compare with what clean
//                 digits have (one per digit plus one per counter: 0, 4, 6, 9 have one, 8 has two)
//   lintOutlines  code: outlined text with no mask that cuts the inside half of the stroke
// Pure functions; the frame is an RGB picture ({ w, h, data }).

import fs from 'node:fs';
import path from 'node:path';

import { isHfShot } from '../../motion/lib/engine.mjs';
import { closure, hfSceneFiles, sceneFile } from '../../motion/lib/cache.mjs';
import { DEFAULT_QA } from './qa-config.mjs';
import { components, dilate, vividMask } from './qa-marks.mjs';

// Closed counters in a digit (the hole in a 0, 4, 6 or 9; two in an 8).
export const COUNTERS = { 0: 1, 1: 0, 2: 0, 3: 0, 4: 1, 5: 0, 6: 1, 7: 0, 8: 2, 9: 1 };
// A vivid outline shape this tall (share of the picture height) is one of the big digits, not a label.
// qa.glyphs.bigFrac = 0.2
// Closed regions smaller than this many pixels (at 1280 x 720) are specks where a corner joins, not a part of a glyph.
// qa.glyphs.holeMinPx = 150
// The outline is closed up by this many pixels before counting (a hairline can break under compression).
// qa.glyphs.closePx = 1
/** The closed regions (non-outline areas that do not touch the picture edge) inside the big outline shapes. */
export function outlineHoles(rgb, w, h, th = DEFAULT_QA.glyphs, marks = DEFAULT_QA.marks) {
  const ink = dilate(vividMask(rgb, w, h, marks), w, h, th.closePx);
  const c = components(ink, w, h);
  // the box of the big outline shapes
  let box = null;
  for (let i = 1; i <= c.n; i++) {
    const b = c.box[i];
    if ((b.y1 - b.y0 + 1) / h < th.bigFrac) continue;
    box = box ? { x0: Math.min(box.x0, b.x0), y0: Math.min(box.y0, b.y0), x1: Math.max(box.x1, b.x1), y1: Math.max(box.y1, b.y1) } : { ...b };
  }
  if (!box) return { found: false, holes: 0, box: null };
  // the empty area, 4-connected, inside that box only (a pixel outside it counts as the outside)
  const bw = box.x1 - box.x0 + 3;
  const bh = box.y1 - box.y0 + 3;
  const empty = new Uint8Array(bw * bh);
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
    const sx = box.x0 - 1 + x;
    const sy = box.y0 - 1 + y;
    const inside = sx >= 0 && sy >= 0 && sx < w && sy < h;
    empty[y * bw + x] = inside && ink[sy * w + sx] ? 0 : 1;
  }
  const seen = new Uint8Array(bw * bh);
  let holes = 0;
  const areas = [];
  for (let s = 0; s < bw * bh; s++) {
    if (!empty[s] || seen[s]) continue;
    const stack = [s];
    seen[s] = 1;
    let area = 0;
    let outside = false;
    while (stack.length) {
      const p = stack.pop();
      area++;
      const x = p % bw;
      const y = (p - x) / bw;
      if (x === 0 || y === 0 || x === bw - 1 || y === bh - 1) outside = true;
      for (const q of [x > 0 ? p - 1 : -1, x < bw - 1 ? p + 1 : -1, y > 0 ? p - bw : -1, y < bh - 1 ? p + bw : -1]) {
        if (q >= 0 && empty[q] && !seen[q]) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    if (!outside && area >= th.holeMinPx) {
      holes++;
      areas.push(area);
    }
  }
  return { found: true, holes, areas, box };
}

/** Closed regions a clean outline of these digits has: one for each digit's inside, plus its counters. */
export const expectedHoles = (num) => [...String(num)].filter((ch) => /\d/.test(ch)).reduce((n, ch) => n + 1 + COUNTERS[ch], 0);

/**
 * The flag for a picture of an outlined number, or null when it is clean (or no outline was found).
 * Fewer regions than expected means the outline is open somewhere; that is not an artifact and is left alone.
 */
export function checkOutline(rgb, w, h, num, th = DEFAULT_QA.glyphs, marks = DEFAULT_QA.marks) {
  const r = outlineHoles(rgb, w, h, th, marks);
  const want = expectedHoles(num);
  if (!r.found || r.holes <= want) return null;
  return { rule: 'glyph-artifact', evidence: `the outlined "${num}" shows ${r.holes} closed regions, a clean outline has ${want}: lines inside the glyphs where the font's contours overlap` };
}

/**
 * Code lint: outlined text (an SVG <text> with fill="none" and a stroke, or a CSS text stroke with a
 * transparent fill) that is not cut by a mask or clip path. Returns [{ file, line, text }].
 */
export function lintOutlines(srcFiles) {
  const out = [];
  for (const file of srcFiles) {
    const code = fs.readFileSync(file, 'utf8');
    const lines = code.split('\n');
    // an SVG text element: from "<text" to its closing ">"
    for (const m of code.matchAll(/<text\b[^>]*>/g)) {
      const tag = m[0];
      if (/fill=["']none["']/.test(tag) && /\bstroke=/.test(tag) && !/\b(mask|clipPath)=/.test(tag)) out.push({ file: path.basename(file), line: code.slice(0, m.index).split('\n').length, text: 'outlined <text> with no mask or clip path' });
    }
    lines.forEach((l, i) => {
      if (/WebkitTextStroke|-webkit-text-stroke/.test(l) && /transparent|fill=["']none/.test(l)) out.push({ file: path.basename(file), line: i + 1, text: 'text stroke on a transparent fill' });
    });
  }
  return out;
}

const SOURCE = /\.(?:mjs|js|html|css)$/;

/**
 * The code that draws a shot, for lintOutlines: for a HyperFrames shot (`engine: "hyperframes"`) the scene folder and the shared stage
 * under hfDir (text files only, the same files the render key hashes); for a Remotion shot the scene's .tsx and what it imports under
 * srcDir. [] when there is no scene code.
 */
export function outlineSources(shot, { srcDir, hfDir }) {
  const comp = shot.composition ?? 'Card';
  if (isHfShot(shot)) return hfSceneFiles(hfDir, comp).filter((f) => SOURCE.test(f));
  const entry = sceneFile(srcDir, comp);
  return entry ? closure(entry) : [];
}
