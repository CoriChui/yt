// Snap a text box from OCR to the ink actually on the frame. OCR line boxes are loose, and a target
// inside a line is placed by character count, so a spotlight drawn from them can start inside the
// word before or run into the next one. This finds the word runs on the pixels and moves each edge
// to the nearest word boundary. Pure function on a grayscale frame (one byte per pixel).

/** The most common gray in a region: the terminal background behind the text. */
function background(gray, W, x0, y0, x1, y1) {
  const hist = new Uint32Array(256);
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) hist[gray[y * W + x]]++;
  let best = 0;
  for (let v = 1; v < 256; v++) if (hist[v] > hist[best]) best = v;
  return best;
}

/** The share (0..1) of the sampled pixels in a window that have the most common gray. A screen of text on a pane has one dominant background; a busy picture has none. */
function backgroundShare(gray, W, x0, y0, x1, y1) {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { hist[gray[y * W + x]]++; n++; }
  return n ? Math.max(...hist) / n : 0;
}

// Pane borders are only looked for where one background dominates the rows around the text: in a picture
// of bars of colour every column "differs from the background" and the gaps between glyphs look like borders.
const MIN_BG_SHARE = 0.3;

/** Runs of true values, joining gaps shorter than `join`: [[start, end], ...] with end inclusive. */
export function runs(flags, join = 0) {
  const out = [];
  for (let i = 0; i < flags.length; i++) {
    if (!flags[i]) continue;
    const last = out[out.length - 1];
    if (last && i - last[1] - 1 <= join) last[1] = i;
    else out.push([i, i]);
  }
  return out;
}

/**
 * box and result are in 0..1 of the frame: [x, y, w, h]. Returns the box tightened to its glyphs, or
 * the box unchanged when the pixels don't show clear text there.
 * - Vertically: the run of inked rows that overlaps the box's middle (so a neighbor line's descenders
 *   stay out).
 * - Horizontally: word runs (letters joined across gaps under ~half a character, so punctuation glued
 *   to a word belongs to it). Neither edge may split a word, so each moves to the nearest word boundary on the right side of it, at most two
 *   characters away. Runs thinner than a quarter character (pane borders) don't count.
 */
export function snapToInk(gray, W, H, box, { contrast = 45 } = {}) {
  const [bx, by, bw, bh] = [box[0] * W, box[1] * H, box[2] * W, box[3] * H];
  if (!(bw > 4 && bh > 4)) return box;
  const cw = bh * 0.5; // a monospaced character is about half a line high
  const X0 = Math.max(0, Math.floor(bx - 2 * cw));
  const X1 = Math.min(W, Math.ceil(bx + bw + 2 * cw));
  const Y0 = Math.max(0, Math.floor(by - 0.15 * bh));
  const Y1 = Math.min(H, Math.ceil(by + bh * 1.15));
  if (X1 - X0 < 4 || Y1 - Y0 < 4) return box;
  const bg = background(gray, W, X0, Y0, X1, Y1);
  const ink = (x, y) => Math.abs(gray[y * W + x] - bg) > contrast;

  // word runs on some rows: letters joined across gaps under half a character, thin runs (a pane
  // border, a cursor bar) dropped
  const wordsOn = (y0, y1) => {
    const flags = [];
    for (let x = X0; x < X1; x++) {
      let on = false;
      for (let y = y0; y < y1 && !on; y++) on = ink(x, y);
      flags.push(on);
    }
    return runs(flags, Math.round(cw * 0.5))
      .filter(([a, b]) => b - a + 1 >= cw * 0.25)
      .map(([a, b]) => [X0 + a, X0 + b + 1]);
  };

  // glyph rows: rows with ink in the words the box covers, the run around the box's middle
  const inBox = wordsOn(Math.max(Y0, Math.floor(by)), Math.min(Y1, Math.ceil(by + bh))).filter(([a, b]) => b > bx && a < bx + bw);
  if (!inBox.length) return box;
  const rowFlags = [];
  for (let y = Y0; y < Y1; y++) rowFlags.push(inBox.some(([a, b]) => { for (let x = a; x < b; x++) if (ink(x, y)) return true; return false; }));
  const mid = by + bh / 2 - Y0;
  const rowRuns = runs(rowFlags, Math.round(bh * 0.12));
  const row = rowRuns.find(([a, b]) => a <= mid && mid <= b) ?? [...rowRuns].sort((p, q) => Math.abs((p[0] + p[1]) / 2 - mid) - Math.abs((q[0] + q[1]) / 2 - mid))[0];
  if (!row) return box;
  const ty0 = Y0 + row[0];
  const ty1 = Y0 + row[1] + 1;
  if (ty1 - ty0 < bh * 0.35) return box;

  // edges: a box edge never splits a word. The left edge goes to the start of the word it sits in
  // (or the next word, if it sits in that word's back half or in a gap); the right edge to the end of
  // the word it sits in (or the previous word's end, if it sits in the front half or in a gap).
  const words = wordsOn(ty0, ty1);
  if (!words.length) return box;
  const leftEdge = (u) => {
    const i = words.findIndex(([a, b]) => u < b);
    if (i < 0) return u;
    const [a, b] = words[i];
    if (u < a) return a;
    return u - a <= b - u ? a : (words[i + 1]?.[0] ?? a);
  };
  const rightEdge = (v) => {
    let i = -1;
    for (let k = 0; k < words.length; k++) if (words[k][0] < v) i = k;
    if (i < 0) return v;
    const [a, b] = words[i];
    if (v >= b) return b;
    return v - a < b - v ? (words[i - 1]?.[1] ?? b) : b;
  };
  const l = leftEdge(bx);
  const r = rightEdge(bx + bw);
  const tx0 = Math.abs(l - bx) <= 2 * cw ? l : bx;
  const tx1 = Math.abs(r - (bx + bw)) <= 2 * cw ? r : bx + bw;
  if (tx1 - tx0 < cw) return box;
  return [tx0 / W, ty0 / H, (tx1 - tx0) / W, (ty1 - ty0) / H];
}

/**
 * A seamless cover for a box of text (0..1 of the frame, [x, y, w, h]) on an RGB frame (three bytes
 * per pixel): the box's background color, and the box trimmed to stay inside any thin vertical line
 * (a pane border) in its outer fifth on either side, so the border keeps showing.
 * Returns { box, color: '#rrggbb' }.
 */
export function coverOf(rgb, W, H, box, { contrast = 45 } = {}) {
  let x0 = Math.max(0, Math.floor(box[0] * W));
  let x1 = Math.min(W, Math.ceil((box[0] + box[2]) * W));
  const y0 = Math.max(0, Math.floor(box[1] * H));
  const y1 = Math.min(H, Math.ceil((box[1] + box[3]) * H));
  const gray = (x, y) => {
    const i = (y * W + x) * 3;
    return (rgb[i] * 299 + rgb[i + 1] * 587 + rgb[i + 2] * 114) / 1000;
  };
  // the background: the most common exact color
  const counts = new Map();
  for (let y = y0; y < y1; y += 2)
    for (let x = x0; x < x1; x += 2) {
      const i = (y * W + x) * 3;
      const c = (rgb[i] << 16) | (rgb[i + 1] << 8) | rgb[i + 2];
      counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  let bg = 0;
  let best = -1;
  for (const [c, n] of counts) if (n > best) [bg, best] = [c, n];
  const bgGray = (((bg >> 16) & 255) * 299 + ((bg >> 8) & 255) * 587 + (bg & 255) * 114) / 1000;
  // pane borders: thin runs (6 px or less) of columns with ink on most rows
  const tall = [];
  for (let x = x0; x < x1; x++) {
    let n = 0;
    for (let y = y0; y < y1; y++) if (Math.abs(gray(x, y) - bgGray) > contrast) n++;
    tall.push(n >= 0.8 * (y1 - y0));
  }
  const lines = runs(tall).filter(([a, b]) => b - a + 1 <= 6).map(([a, b]) => [x0 + a, x0 + b]);
  const fifth = (x1 - x0) / 5;
  const left = lines.filter(([, b]) => b < x0 + fifth).pop();
  const right = lines.find(([a]) => a > x1 - fifth);
  if (left) x0 = left[1] + 4;
  if (right) x1 = right[0] - 3;
  const hex = `#${bg.toString(16).padStart(6, '0')}`;
  return { box: [x0 / W, y0 / H, (x1 - x0) / W, (y1 - y0) / H], color: hex };
}

/**
 * How far the text on a row really runs, across: from the ink under box (0..1, [x, y, w, h]),
 * follow letters left and right across gaps up to about two and a half characters, and stop at a
 * thin vertical line (a pane border). OCR sometimes reads one line as pieces and drops one; this
 * reads the pixels. Returns [x0, x1] in 0..1, never narrower than the box.
 */
export function inkSpan(gray, W, H, box, { contrast = 45 } = {}) {
  const y0 = Math.max(0, Math.floor(box[1] * H));
  const y1 = Math.min(H, Math.ceil((box[1] + box[3]) * H));
  const bx0 = box[0] * W;
  const bx1 = (box[0] + box[2]) * W;
  if (y1 - y0 < 4) return [box[0], box[0] + box[2]];
  const cw = (y1 - y0) * 0.5;
  // the background right around the box (a prompt line sits on its own band of color)
  const reach = Math.max(bx1 - bx0, 10 * cw);
  const bg = background(gray, W, Math.max(0, Math.floor(bx0 - reach)), y0, Math.min(W, Math.ceil(bx1 + reach)), y1);
  // a column is text when ink fills more than a sliver of the line's height: a pane's horizontal
  // frame line (a few pixels thick) runs the whole width and must not count
  const flags = [];
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = y0; y < y1; y++) if (Math.abs(gray[y * W + x] - bg) > contrast) n++;
    flags.push(n > Math.max(1, 0.12 * (y1 - y0)));
  }
  const all = runs(flags);
  // a border is thin and runs the whole height of the line (a period or an i doesn't)
  const full = (x) => {
    let n = 0;
    for (let y = y0; y < y1; y++) if (Math.abs(gray[y * W + x] - bg) > contrast) n++;
    return n >= 0.9 * (y1 - y0);
  };
  const thin = ([a, b]) => b - a + 1 <= Math.max(6, cw * 0.25) && full(a);
  let x0 = bx0;
  let x1 = bx1;
  for (const r of all.filter((r) => r[0] >= bx0)) {
    if (r[0] - x1 > 2.5 * cw || thin(r)) break;
    x1 = Math.max(x1, r[1] + 1);
  }
  for (const r of all.filter((r) => r[1] < bx0).reverse()) {
    if (x0 - r[1] > 2.5 * cw || thin(r)) break;
    x0 = Math.min(x0, r[0]);
  }
  return [x0 / W, x1 / W];
}

/**
 * The pane a box of text sits in, across: the nearest thin vertical line (a pane border, at most
 * 6 px wide) on each side. A border runs through nearly all the rows just above the box or just
 * below it (`reach`, 0..1 of the height; one side is enough, since the box may be a pane's first or
 * last line, or another pane may cover part of the border). Returns [x0, x1] in 0..1: the inside
 * of the pane, or the frame's edge where there's no border.
 */
export function paneOf(gray, W, H, box, reach = 0.08, { contrast = 45 } = {}) {
  const bx0 = box[0] * W;
  const bx1 = (box[0] + box[2]) * W;
  const by0 = Math.floor(box[1] * H);
  const by1 = Math.ceil((box[1] + box[3]) * H);
  const r = Math.round(reach * H);
  const windows = [
    [Math.max(0, by0 - r), by1],
    [by0, Math.min(H, by1 + r)],
  ].filter(([a, b]) => b - a >= 8);
  if (!windows.length) return [0, 1];
  if (backgroundShare(gray, W, 0, Math.max(0, by0 - r), W, Math.min(H, by1 + r)) < MIN_BG_SHARE) return [0, 1];
  const bg = background(gray, W, 0, Math.max(0, by0 - r), W, Math.min(H, by1 + r));
  const tall = [];
  for (let x = 0; x < W; x++) {
    tall.push(
      windows.some(([y0, y1]) => {
        let n = 0;
        for (let y = y0; y < y1; y++) if (Math.abs(gray[y * W + x] - bg) > contrast) n++;
        return n >= 0.92 * (y1 - y0);
      }),
    );
  }
  const borders = runs(tall).filter(([a, b]) => b - a + 1 <= 6);
  const left = borders.filter(([, b]) => b < bx0).pop();
  const right = borders.find(([a]) => a > bx1);
  return [left ? (left[1] + 1) / W : 0, right ? right[0] / W : 1];
}

/**
 * The box (pane or floating pane) a piece of text sits in: across, the pane borders paneOf finds; up
 * and down, the nearest thin horizontal line above and below that runs across most of that width (a
 * pane's top or bottom edge, or the edge of a floating pane drawn over it). Returns [x0, y0, x1, y1]
 * in 0..1, the frame's edge where there's no line.
 */
export function regionOf(gray, W, H, box, { contrast = 45 } = {}) {
  const [px0, px1] = paneOf(gray, W, H, box, 0.08, { contrast });
  const x0 = Math.round(px0 * W);
  const x1 = Math.round(px1 * W);
  const by0 = Math.floor(box[1] * H);
  const by1 = Math.ceil((box[1] + box[3]) * H);
  if (x1 - x0 < 16) return [px0, 0, px1, 1];
  const bg = background(gray, W, x0, Math.max(0, by0 - 200), x1, Math.min(H, by1 + 200));
  const fill = (y) => {
    let n = 0;
    for (let x = x0; x < x1; x += 2) if (Math.abs(gray[y * W + x] - bg) > contrast) n++;
    return n / Math.ceil((x1 - x0) / 2);
  };
  // a line: a run of at most 6 rows with ink across at least half the width (a floating pane's edge
  // may cross only part of the pane under it), with rows right around it much emptier. A row of text
  // is never that: its ink runs the height of the letters, far more than 6 rows.
  const lineAt = (y, dir) => {
    for (; y >= 0 && y < H; y += dir) {
      if (fill(y) < 0.5) continue;
      let a = y;
      let b = y;
      while (a - 1 >= 0 && fill(a - 1) >= 0.5) a--;
      while (b + 1 < H && fill(b + 1) >= 0.5) b++;
      const thin = b - a + 1 <= 6;
      const clear = (a - 3 < 0 || fill(a - 3) < 0.3) && (b + 3 >= H || fill(b + 3) < 0.3);
      if (thin && clear) return dir < 0 ? b + 1 : a;
      y = dir < 0 ? a : b;
    }
    return dir < 0 ? 0 : H;
  };
  return [px0, lineAt(by0 - 1, -1) / H, px1, lineAt(by1, 1) / H];
}
