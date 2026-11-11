// Places sketch parts that come without coordinates ({ type: "screen", label: "..." }) on the 320 x 180 sheet, so a spec can
// say what a panel shows and leave where to the tool. Pictures (screen, still, board, bars, ring, curve, arrow) share the top of
// the sheet in up to three columns per row; text lines stack under them. Parts that already have x and y are kept as they are.

export const SHEET = { w: 320, h: 180, pad: 12 };
const PICTURES = new Set(['screen', 'still', 'board', 'bars', 'ring', 'curve', 'arrow', 'box', 'line']);

/** Lines of at most `chars` characters, broken between words. */
export function wrap(text, chars) {
  const out = [];
  let line = '';
  for (const w of String(text ?? '').split(/\s+/).filter(Boolean)) {
    if (line && (line + ' ' + w).length > chars) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}
const charsFor = (width, size) => Math.max(8, Math.floor(width / (size * 0.48)));
const textLines = (x, y, width, text, size, opts = {}) =>
  wrap(text, charsFor(width, size)).map((t, i) => ({ type: 'text', x, y: y + i * size * 1.15, text: t, size, ...opts }));

/** One picture part placed in its cell { x, y, w, h }. stillSrc(part) -> an image the page can show (a data: address) for a still, or null. */
function place(p, c, stillSrc) {
  const mid = c.x + c.w / 2;
  switch (p.type) {
    case 'screen': {
      const out = [{ type: 'screen', x: c.x, y: c.y, w: c.w, h: c.h, ...(p.color ? { color: p.color } : {}) }];
      const lines = wrap(p.label, charsFor(c.w - 12, 12));
      const y0 = c.y + 12 + (c.h - 12) / 2 - ((lines.length - 1) * 13.8) / 2 + 4;
      lines.forEach((t, i) => out.push({ type: 'text', x: mid, y: y0 + i * 13.8, text: t, size: 12, color: 'graphite', anchor: 'middle' }));
      return out;
    }
    case 'still': {
      const src = stillSrc(p);
      const note = p.label ?? (/\((.*)\)\s*$/.exec(p.path ?? '')?.[1] ?? '');
      const lines = wrap(note, charsFor(c.w, 9)).slice(0, 2);
      const h = c.h - lines.length * 10;
      const out = src ? [{ type: 'still', x: c.x, y: c.y, w: c.w, h, src }] : [{ type: 'box', x: c.x, y: c.y, w: c.w, h, label: 'still', size: 12 }];
      lines.forEach((t, i) => out.push({ type: 'text', x: c.x, y: c.y + h + 9 + i * 10, text: t, size: 9, color: 'graphite' }));
      return out;
    }
    case 'board': {
      const labels = Array.isArray(p.slots) ? p.slots.map(String) : null;
      const n = labels ? labels.length : Number(p.slots) || 4;
      const h = Math.min(34, c.h - (labels ? 24 : 6));
      const out = [{ type: 'board', x: c.x, y: c.y + 14, w: c.w, h, slots: n, ...(p.ticks ? { ticks: p.ticks } : {}), ...(labels ? { labels: labels.map((l) => wrap(l, Math.max(6, Math.floor((c.w / n) / 4.2)))[0]) } : {}) }];
      if (p.label) out.push({ type: 'text', x: c.x, y: c.y + 9, text: p.label, size: 12 });
      return out;
    }
    case 'bars':
      return [{ type: 'bars', x: c.x, y: c.y + 4, w: c.w, rows: p.rows ?? [], ...(p.aColor ? { aColor: p.aColor } : {}), ...(p.bColor ? { bColor: p.bColor } : {}) }];
    case 'ring': {
      const r = Math.max(12, Math.min(c.w, c.h - 18) / 2 - 4);
      return [{ type: 'ring', x: mid, y: c.y + r + 2, r, n: p.n ?? 0, m: p.m ?? 1, ...(p.label ? { label: p.label } : {}), ...(p.color ? { color: p.color } : {}) }];
    }
    case 'curve': {
      // a fall by default (the curve drops across the cell), or the points the spec gives
      const lines = wrap(p.label, charsFor(c.w, 11)).slice(0, 3);
      const h = c.h - lines.length * 12 - 4;
      const pts = p.points ?? [[c.x, c.y + 6], [c.x + c.w * 0.35, c.y + h * 0.25], [c.x + c.w * 0.65, c.y + h * 0.65], [c.x + c.w, c.y + h]];
      const out = [{ type: 'curve', points: pts, color: p.color ?? 'accent' }];
      lines.forEach((t, i) => out.push({ type: 'text', x: c.x, y: c.y + h + 13 + i * 12, text: t, size: 11 }));
      return out;
    }
    case 'arrow': {
      const lines = wrap(p.label, charsFor(c.w, 11)).slice(0, 3);
      const y = c.y + c.h * 0.55;
      const out = [{ type: 'arrow', x1: c.x + 4, y1: y, x2: c.x + c.w - 4, y2: y, color: p.color ?? 'fail' }];
      lines.forEach((t, i) => out.push({ type: 'text', x: mid, y: y - 8 - (lines.length - 1 - i) * 12, text: t, size: 11, anchor: 'middle' }));
      return out;
    }
    default:
      return [{ ...p, x: c.x, y: c.y, w: c.w, h: c.h }];
  }
}

/** Positioned sketch parts for a panel's `draw`. stillSrc(part) turns a still's `path` into an image the renderer can show. */
export function layoutPanel(draw, stillSrc = () => null) {
  const fixed = draw.filter((d) => d.x !== undefined || d.x1 !== undefined || d.points);
  const free = draw.filter((d) => !fixed.includes(d));
  const pics = free.filter((d) => PICTURES.has(d.type));
  const texts = free.filter((d) => d.type === 'text');
  const { w: W, h: H, pad } = SHEET;
  const out = [...fixed];
  // the text block under the pictures (or alone, larger and centred)
  const size = pics.length ? 13 : 17;
  const lines = texts.flatMap((t) => wrap(t.text, charsFor(W - 2 * pad, size)).map((s) => ({ ...t, text: s })));
  const textH = lines.length * size * 1.2;
  if (!pics.length) {
    const y0 = H / 2 - textH / 2 + size;
    lines.forEach((t, i) => out.push({ type: 'text', x: W / 2, y: y0 + i * size * 1.2, text: t.text, size, anchor: 'middle', ...(t.color ? { color: t.color } : {}) }));
    return out;
  }
  const area = { x: pad, y: pad, w: W - 2 * pad, h: H - 2 * pad - (lines.length ? textH + 6 : 0) };
  const perRow = Math.min(3, pics.length);
  const rows = Math.ceil(pics.length / perRow);
  const gap = 10;
  const cw = (area.w - gap * (perRow - 1)) / perRow;
  const ch = (area.h - gap * (rows - 1)) / rows;
  pics.forEach((p, i) => {
    const c = { x: area.x + (i % perRow) * (cw + gap), y: area.y + Math.floor(i / perRow) * (ch + gap), w: cw, h: ch };
    out.push(...place(p, c, stillSrc));
  });
  lines.forEach((t, i) => out.push({ type: 'text', x: pad, y: area.y + area.h + 6 + size + i * size * 1.2, text: t.text, size, ...(t.color ? { color: t.color } : {}) }));
  return out;
}

/** "~/Movies/x.mp4 @ 32:35 (a note)" -> { file, sec, note }, or null when it is not a video and a time. */
export function parseStillPath(s) {
  const m = /^(.*?)\s*@\s*([\d:.]+)\s*(?:\((.*)\))?\s*$/.exec(String(s ?? ''));
  if (!m) return null;
  const sec = m[2].split(':').reduce((a, x) => a * 60 + Number(x), 0);
  return Number.isFinite(sec) ? { file: m[1].trim(), sec, note: m[3] ?? '' } : null;
}
