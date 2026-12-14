// Focus moves for footage clips: where on the screen the line a clip is about sits (from OCR boxes),
// and the camera that pushes in on it. Pure functions; the command is in ../focus.mjs.
//
// A beat asks for them with "fx":
//   "fx": { "zoom": true,                 push in on the target (or a number: the scale)
//           "target": "6 of 6",           text to find (default: the beat's first verify text);
//                                         a list means every one of them, boxed together
//           "first": true,                only the first line that has it (top to bottom), not all
//           "isolate": "fail",            the highlight colour: match|fail|ink (nothing is dimmed)
//           "hide": ["rec preflight"],    cover the lines that contain these texts
//           "blur": ["v\\d+\\.\\d+"],     blur lines matching these patterns (regular expressions)
//           "blurText": ["secret word"],     blur just these words wherever they appear (the box is narrowed to the words,
//                                         so a clock on the same line stays clear)
//           "blurUnion": true,            blur one box around all of them (a banner) instead of each line
//           "blurGrowLeft": 0.06,         and that much more to their left (an icon next to them)
//           "pop": { "image": "~/card.png", "at": 0.6, "hold": 1.2, "x": 0.72, "y": 0.5, "h": 0.33, "tilt": 5 },
//             (optional "enter": "rise" for a soft fade and short rise instead of the springy pop, "exit": "fade" or "slide-right")
//                                         a card that springs in over the footage and slides out
//           "kind": "fail",             the highlight's style: fail (red glow underline), point (amber marker sweep),
//                                         pass (green wipe), quote (speaker tag + underline, needs "speaker"), number;
//                                         default from isolate: fail, pass (match) or point (ink)
//           "speaker": { "name": "research", "clock": "13:26:43" },  the tag above a quote
//           "stage": true,                the window sits on the stage backdrop with a soft shadow (an app window, not a flat fill)
//           "topBand": { "h": 76, "color": "#1b1c2c" },  cover the top of the finished picture (frame px): a half line cut by the edge
//           "cropTop": 0.03,              cover the top of the picture (a window title bar)
//           "drift": 0.05 }               a slow push-in over the whole shot, this much bigger at the end (0 to 0.1):
//                                         real motion for a shot of text or a held picture, so it does not read as a still

import { runtimeName } from '../../core/lib/foundation.mjs';
import { norm } from './verify.mjs';

/** How a pop card comes in and goes (motion/lib/popMotion.mjs). */
export const POP_ENTER = new Set(['pop', 'rise']);
export const POP_EXIT = new Set(['slide-right', 'fade']);
/** The highlight kinds: each has one style, drawn when its words are spoken (see motion/hf/Focus/scene.mjs). */
export const HIGHLIGHT_KINDS = ['fail', 'point', 'pass', 'quote', 'number'];
/** A spotlight with no kind of its own: red for a fail, green for a match, the amber marker otherwise. */
export const defaultKind = (isolate) => (isolate === 'fail' ? 'fail' : isolate === 'match' ? 'pass' : 'point');

/**
 * Checks a beat's fx and returns it filled in, or throws. Model names are not blurred (owner, 2026-11-23); a beat
 * that must hide a word names it in fx.blurText.
 */
/** The fx.engine values a beat may carry: HyperFrames draws every focus shot, and an old list's "remotion" is read as HyperFrames. */
const FOCUS_ENGINES = ['hyperframes', 'remotion'];

/** Whether a beat's fx still names the retired engine (yt cut focus prints one note for those). */
export const namesRetiredEngine = (fx) => fx?.engine === 'remotion';

export function readFx(fx, verify = []) {
  if (!fx || typeof fx !== 'object') throw new Error('fx must be an object');
  if (fx.chips !== undefined) throw new Error('fx.chips is not allowed: no on-screen label chips (AGENTS.md); say it in the voice or a graphic\'s heading');
  const out = {
    zoom: fx.zoom === undefined ? false : fx.zoom,
    targets: [].concat(fx.target ?? (fx.zoom || fx.isolate ? verify.slice(0, 1) : [])),
    isolate: fx.isolate ?? null,
    hide: [].concat(fx.hide ?? []),
    blur: [].concat(fx.blur ?? []),
    // the words a beat names for itself are blurred wherever they show
    blurText: [...new Set([].concat(fx.blurText ?? []))],
    pop: fx.pop ?? null,
    stage: Boolean(fx.stage),
    blurUnion: Boolean(fx.blurUnion),
    first: Boolean(fx.first),
    blurGrowLeft: fx.blurGrowLeft ?? 0,
    cropTop: fx.cropTop ?? 0,
    topBand: fx.topBand ?? null,
    // the spotlight is fully lit on the shot's first frame instead of fading in (a shot that opens on the line)
    lit: Boolean(fx.lit),
    drift: fx.drift ?? 0,
    // the highlight's style: fail, point, pass, quote (with a speaker tag) or number; defaults from the spotlight colour
    kind: fx.kind ?? (fx.isolate ? defaultKind(fx.isolate) : null),
    speaker: fx.speaker ?? null,
    // the engine that draws the shot: always HyperFrames, whatever an old list says
    engine: 'hyperframes',
  };
  if (fx.engine !== undefined && !FOCUS_ENGINES.includes(fx.engine)) throw new Error('fx.engine is "hyperframes" or "remotion"');
  if (typeof out.drift !== 'number' || !(out.drift >= 0 && out.drift <= 0.1)) throw new Error('fx.drift must be a number from 0 to 0.1');
  if (!(out.zoom === false || out.zoom === true || (typeof out.zoom === 'number' && out.zoom >= 1 && out.zoom <= 4))) throw new Error('fx.zoom must be true, false or a scale from 1 to 4');
  if (out.isolate !== null && !['match', 'fail', 'ink'].includes(out.isolate)) throw new Error('fx.isolate must be match, fail or ink');
  if (out.kind !== null && !HIGHLIGHT_KINDS.includes(out.kind)) throw new Error(`fx.kind must be one of ${HIGHLIGHT_KINDS.join(', ')}`);
  if (out.lit && !out.isolate) throw new Error('fx.lit needs isolate (it lights the spotlight from the first frame)');
  if ((out.zoom || out.isolate) && !out.targets.length) throw new Error('fx needs a target (or a verify text) to zoom or isolate');
  for (const p of out.blur) new RegExp(p);
  if (out.pop) {
    const q = out.pop;
    if (typeof q.image !== 'string' || !q.image) throw new Error('fx.pop needs an image path');
    for (const k of ['at', 'hold', 'x', 'y', 'h', 'tilt']) if (typeof q[k] !== 'number' || !Number.isFinite(q[k])) throw new Error(`fx.pop.${k} must be a number`);
    if (!(q.hold > 0) || !(q.h > 0 && q.h <= 1)) throw new Error('fx.pop needs hold above 0 and h from 0 to 1');
    if (q.enter !== undefined && !POP_ENTER.has(q.enter)) throw new Error(`fx.pop.enter "${q.enter}" is not one of ${[...POP_ENTER].join(', ')}`);
    if (q.exit !== undefined && !POP_EXIT.has(q.exit)) throw new Error(`fx.pop.exit "${q.exit}" is not one of ${[...POP_EXIT].join(', ')}`);
  }
  return out;
}

/** Boxes of OCR lines that contain `text` (case, spacing and quotes ignored). */
export function linesWith(lines, text) {
  const t = norm(text);
  return lines.filter((l) => l.box && norm(l.text).includes(t));
}

/**
 * The boxes for a target, one per line it sits on (only the first line with `first`). A target that
 * wraps over two lines is found by its first half at the end of one line and its second half at the
 * start of the next one, and gets a box on each.
 */
export function targetBoxes(lines, text, { first = false } = {}) {
  const hits = linesWith(lines, text);
  if (hits.length) return (first ? hits.slice(0, 1) : hits).map((h) => narrow(h, text));
  const words = norm(text).split(' ');
  for (let cut = words.length - 1; cut >= 1; cut--) {
    const head = words.slice(0, cut).join(' ');
    const tail = words.slice(cut).join(' ');
    for (let i = 0; i + 1 < lines.length; i++) {
      if (lines[i].box && lines[i + 1].box && norm(lines[i].text).endsWith(head) && norm(lines[i + 1].text).startsWith(tail)) {
        const parts = [narrow(lines[i], head), narrow(lines[i + 1], tail)];
        // two OCR pieces of one row are one target, not a target that wraps to the next line
        return Math.abs(lines[i].box[1] - lines[i + 1].box[1]) < 0.006 ? [union(parts)] : parts;
      }
    }
  }
  // OCR now and then drops a word or two from the middle of a line and reads the rest as two pieces
  // on the same row ("...That was my guess" + "was wrong," for "...guess and it was wrong,"). Accept
  // that when the two pieces are close and still hold most of the words. Only for long targets: on a
  // short one ("7 of 7") a head of one word and a tail of one word match unrelated pieces of the screen.
  if (words.length < 5) return [];
  for (const a of lines) {
    for (const b of lines) {
      if (a === b || !a.box || !b.box || Math.abs(a.box[1] - b.box[1]) > 0.006) continue;
      const gap = b.box[0] - (a.box[0] + a.box[2]);
      if (gap < 0 || gap > 0.06) continue;
      for (let i = 2; i < words.length - 2; i++) {
        for (let j = i + 1; j <= Math.min(words.length - 2, i + 2); j++) {
          if (words.length - (j - i) < Math.max(4, Math.ceil(words.length * 0.6))) continue;
          const head = words.slice(0, i).join(' ');
          const tail = words.slice(j).join(' ');
          if (norm(a.text).endsWith(head) && norm(b.text).startsWith(tail)) return [union([narrow(a, head), narrow(b, tail)])];
        }
      }
    }
  }
  return [];
}

/** One box around everything targetBoxes finds, or null. */
export function targetBox(lines, text, opts = {}) {
  const boxes = targetBoxes(lines, text, opts);
  return boxes.length ? union(boxes) : null;
}

/**
 * The part of a line's box that holds `text`. Terminal text is monospaced, so a character's position
 * in the line is its position across the box.
 */
export function narrow(line, text) {
  const l = line.text.toLowerCase();
  const i = l.indexOf(String(text).toLowerCase());
  if (i < 0 || !l.length) return line.box;
  const [x, y, w, h] = line.box;
  return [x + (w * i) / l.length, y, (w * text.length) / l.length, h];
}

export function union(boxes) {
  const x0 = Math.min(...boxes.map((b) => b[0]));
  const y0 = Math.min(...boxes.map((b) => b[1]));
  const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
  const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

/** A box grown by `dx`, `dy` (fractions of the picture) on each side, kept inside 0..1. */
export function grow([x, y, w, h], dx, dy = dx) {
  const x0 = Math.max(0, x - dx);
  const y0 = Math.max(0, y - dy);
  return [x0, y0, Math.min(1, x + w + dx) - x0, Math.min(1, y + h + dy) - y0];
}

/**
 * Where the source picture sits in the frame (fit inside, centered): {x, y, w, h} in frame pixels.
 */
export function fitRect(srcW, srcH, W, H) {
  const s = Math.min(W / srcW, H / srcH);
  const w = srcW * s;
  const h = srcH * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** The source picture covering the whole frame (centred, the overflow top and bottom or left and right is cropped): {x, y, w, h}. */
export function coverRect(srcW, srcH, W, H) {
  const s = Math.max(W / srcW, H / srcH);
  const w = srcW * s;
  const h = srcH * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** A box in 0..1 of the source as frame pixels. */
export const toFrame = (box, fit) => ({ x: fit.x + box[0] * fit.w, y: fit.y + box[1] * fit.h, w: box[2] * fit.w, h: box[3] * fit.h });

/**
 * The camera that frames `rect` (frame pixels): scale and offset for transform
 * `translate(tx, ty) scale(s)` with origin top left. The target ends up near the middle, but the
 * picture never slides away from an edge it covered before.
 */
export function camera(rect, fit, W, H, { scale = null, maxScale = 2.4, minScale = 1.2 } = {}) {
  const s = scale ?? Math.max(minScale, Math.min(maxScale, (0.62 * W) / rect.w, (0.5 * H) / rect.h));
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const axis = (c, v0, vlen, F) => {
    if (vlen * s < F) return F / 2 - (v0 + vlen / 2) * s; // smaller than the frame: keep it centered
    const t = F / 2 - c * s;
    return Math.min(-v0 * s, Math.max(F - (v0 + vlen) * s, t));
  };
  return { s, tx: axis(cx, fit.x, fit.w, W), ty: axis(cy, fit.y, fit.h, H) };
}

// Lines that are always blurred, in every focus shot: local paths (temp folders, the agent's own
// settings and memory folders, the account name; the account name is added at run time), plus the
// video's own patterns from config (privacy.patterns). The agent runtime's folder name is built at run
// time, so it never sits in the source text.
export function privatePatterns(extra = []) {
  const rt = runtimeName();
  return ['/private/tmp/', `\\.${rt}/`, '/scratchpad/', '/memory/',
    // as OCR misreads them ("/pravate/tmp"), and the shapes local paths take in folder names
    '/p[a-z]{1,3}vate/tmp', '-Users-', '/Users/', `${rt}-\\d{3}`, ...extra];
}
// The agent app's start banner: its version line, model line and folder line, plus its icon to
// the left. Blurred as one box per pane.
export const BANNER = [/\bv\d+\.\d+\.\d+\b/, /with (low|medium|high|max) effort/i, /^~\/Desktop\//];

/**
 * The plan for one shot from OCR samples taken through the clip.
 * samples: [{t: seconds into the output shot, lines: [{text, box}]}]
 * Returns { samples: [{t, target, spots, cam, blur, hide}], found, of } with rects in frame pixels.
 * The target and camera follow the text when the terminal scrolls; samples where the target isn't
 * on screen yet keep the nearest position where it is.
 * refine(k, box, text) may tighten each found box (0..1 of the picture) for sample k, e.g. to the ink on
 * that frame. span(k, box) may say how far a line's text really runs across ([x0, x1], 0..1), so the
 * push-in can keep it whole. pane(k, box) may say which pane the target sits in ([x0, x1], 0..1): the
 * push-in then fits that pane's text, not lines that run across panes (a status bar). region(k, box)
 * may give the whole box the target sits in ([x0, y0, x1, y1], 0..1, a pane or a floating pane): the
 * push-in then frames it and everything outside it is dimmed (`frame`). cover(k, box) may turn the app banner's blur into a cover: { box, color } for sample k.
 * With more than one target, each one gets its own spotlight box (spots) and the target
 * is the box around all of them (for the camera).
 * prevCam: the camera the shot before this one (same recording) ended on. When that camera already shows this
 * shot's target, the shot glides from it to its own framing (`camFrom`, `camAt`, `camDur` in the result); else it
 * opens on its own framing, a plain cut.
 * A framed pane that fills less than DIM_STRONG_BELOW of the view gets the strong dim (`frameDim` per sample).
 */
export function plan(fx, samples, fit, W, H, { privateWords = [], patterns = [], account = '', refine = null, cover = null, span = null, pane = null, region = null, prevCam = null } = {}) {
  const matches = (pats, text) => pats.some((p) => (p instanceof RegExp ? p : new RegExp(p, 'i')).test(text));
  // private words also match their first 7 letters, so a misread ending still counts
  // the account name also leaves its tail when a path wraps ("...tsoy/Desktop/..."); only that name gets the tail rule,
  // a tail of any leak word would match ordinary words ("ight" in "height")
  const priv = [...privatePatterns(patterns), ...(account.length > 8 ? [account.slice(-4)] : []), ...privateWords.flatMap((w) => [w, ...(w.length > 8 ? [w.slice(0, 7)] : [])]).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))];
  const out = samples.map(({ t, lines: raw }, k) => {
    const lines = joinRows(raw);
    const perTarget = fx.targets.map((x) => targetBoxes(lines, x, { first: fx.first }));
    const nFound = perTarget.filter((b) => b.length).length;
    // with several targets a sample lights something only when every one of them is on screen: a
    // partial find (one box, or a wrong piece of text) would flash a box that isn't part of the answer
    const complete = nFound === fx.targets.length;
    const found = complete ? perTarget.flatMap((boxes, i) => boxes.map((b) => [b, fx.targets[i]])) : [];
    const hits = refine ? found.map(([b, text]) => refine(k, b, text)) : found.map(([b]) => grow(b, 0.004, 0.003));
    const target = hits.length ? toFrame(union(hits), fit) : null;
    const spots = hits.length > 1 ? hits.map((b) => toFrame(b, fit)) : undefined;
    // with cover given, the app banner is covered in its own background color (cleaner than a blur
    // patch), so blur patterns that match banner lines leave them to the cover
    const banners = bannerBoxes(lines).map((b) => grow(b, 0.006, 0.008)).map((b) => [b[0] - 0.07, b[1], b[2] + 0.07, b[3]]);
    const inBanner = (l) => cover && banners.some((b) => l.box[0] >= b[0] && l.box[1] >= b[1] && l.box[1] + l.box[3] <= b[1] + b[3]);
    const own = lines.filter((l) => l.box && matches(fx.blur, l.text) && !inBanner(l)).map((l) => l.box);
    const words = lines.filter((l) => l.box).flatMap((l) => fx.blurText.filter((w) => l.text.toLowerCase().includes(String(w).toLowerCase())).map((w) => narrow(l, w)));
    // private lines (paths, the account name, leak words) get covered like the banner when cover is
    // given: a blur can stay readable, a patch in the terminal's own color can't
    const privateLines = lines.filter((l) => l.box && matches(priv, l.text));
    // a target on the same line as a private path (a command: "cd /home/... && tool args"): the private part
    // is covered up to the target, so the target itself stays readable
    const privBox = (l) => {
      const b = l.box;
      for (const h of hits) {
        if (h && Math.abs(h[1] + h[3] / 2 - (b[1] + b[3] / 2)) < b[3] && h[0] > b[0] + b[2] * 0.3 && h[0] < b[0] + b[2]) return [b[0], b[1], Math.max(0.01, h[0] - 0.004 - b[0]), b[3]];
      }
      return b;
    };
    const blur = [
      ...(fx.blurUnion && own.length ? [widen(toFrame(grow(union(own), 0.006, 0.006), fit), fx.blurGrowLeft * fit.w)] : own.map((b) => toFrame(grow(b, 0.004, 0.004), fit))),
      ...words.map((b) => toFrame(grow(b, 0.003, 0.004), fit)),
      ...(cover ? [] : privateLines.map((l) => toFrame(grow(privBox(l), 0.004, 0.004), fit))),
      ...(cover ? [] : bannerBoxes(lines).map((b) => widen(toFrame(grow(b, 0.006, 0.008), fit), 0.07 * fit.w))),
    ];
    const hide = fx.hide.flatMap((x) => lines.filter((l) => l.box && l.text.toLowerCase().includes(x.toLowerCase())).map((l) => toFrame(grow(l.box, 0.004, 0.003), fit)));
    if (cover)
      for (const l of privateLines) {
        const c = cover(k, grow(privBox(l), 0.004, 0.004));
        hide.push({ ...toFrame(c.box, fit), color: c.color });
      }
    if (cover)
      for (const b of banners) {
        const c = cover(k, [Math.max(0, b[0]), b[1], b[2] + Math.min(0, b[0]), b[3]]);
        hide.push({ ...toFrame(c.box, fit), color: c.color });
      }
    if (fx.cropTop) hide.push({ x: fit.x, y: fit.y, w: fit.w, h: fx.cropTop * fit.h });
    // every line as it really runs (span reads the pixels: OCR can drop a piece of a line); only
    // needed for the push-in
    const rows = fx.zoom ? lines.filter((l) => l.box).map((l) => toFrame(span ? spanBox(l.box, span(k, l.box)) : l.box, fit)) : [];
    const reg = fx.zoom && region && hits.length ? region(k, union(hits)) : null;
    const frame = reg && (reg[0] > 0.005 || reg[1] > 0.005 || reg[2] < 0.995 || reg[3] < 0.995) ? toFrame([reg[0], reg[1], reg[2] - reg[0], reg[3] - reg[1]], fit) : null;
    const inPane = reg ? [fit.x + reg[0] * fit.w, fit.x + reg[2] * fit.w] : fx.zoom && pane && hits.length ? pane(k, union(hits)).map((v) => fit.x + v * fit.w) : null;
    return { t, target, ...(spots ? { spots } : {}), seen: hits.length > 0, found: nFound, blur, hide, rows, inPane, frame };
  });
  // fill samples without a target from the nearest one that has it
  const withT = out.filter((s) => s.target);
  for (const s of out) {
    if (s.target || !withT.length) continue;
    const near = withT.reduce((a, b) => (Math.abs(b.t - s.t) < Math.abs(a.t - s.t) ? b : a));
    s.target = near.target;
    s.inPane = near.inPane;
    s.frame = near.frame;
    if (near.spots) s.spots = near.spots;
  }
  // OCR misses a line now and then; a spotlight that went dark for that half second would flicker.
  // A sample between two that see the target at the same place sees it too.
  const same = (a, b) => Math.abs(a.x - b.x) < 4 && Math.abs(a.y - b.y) < 4;
  const seenAt = out.map((x, i) => (x.seen ? i : -1)).filter((i) => i >= 0);
  for (let j = 0; j + 1 < seenAt.length; j++) {
    const [a, b] = [out[seenAt[j]], out[seenAt[j + 1]]];
    if (!same(a.target, b.target)) continue;
    for (let i = seenAt[j] + 1; i < seenAt[j + 1]; i++) Object.assign(out[i], { seen: true, target: a.target, inPane: a.inPane, frame: a.frame, ...(a.spots ? { spots: a.spots } : {}) });
  }
  // the terminal sometimes redraws with the text shifted for a moment, and a sample caught there
  // would send the spotlight off to empty lines for half a second and back: a sample that both its
  // neighbors disagree with, while they agree with each other, takes their place
  for (let i = 1; i + 1 < out.length; i++) {
    const [p, x, n] = [out[i - 1], out[i], out[i + 1]];
    if (!(p.seen && x.seen && n.seen && p.target && x.target && n.target)) continue;
    if (same(p.target, n.target) && !same(p.target, x.target)) Object.assign(x, { target: p.target, inPane: p.inPane, frame: p.frame, ...(p.spots ? { spots: p.spots } : {}) });
  }
  const zoomOpt = typeof fx.zoom === 'number' ? { scale: fx.zoom } : {};
  // one scale for the whole shot (from the widest target), so the picture doesn't breathe
  const ref = withT.length ? withT.reduce((a, b) => (b.target.w > a.target.w ? b : a)).target : null;
  let s = ref && fx.zoom ? camera(ref, fit, W, H, zoomOpt).s : null;
  // the push-in never cuts a line off: every line of text it shows fits the frame's width. The
  // block is the text around the target (see textBlock); a smaller scale shows more lines, which
  // can widen the block, so settle the scale over a few rounds
  const clip = (rows, p) => (p ? rows.filter((r) => r.x < p[1] && r.x + r.w > p[0]).map((r) => ({ ...r, x: Math.max(r.x, p[0]), w: Math.min(r.x + r.w, p[1]) - Math.max(r.x, p[0]) })) : rows);
  const blockOf = (x) => textBlock(clip(x.rows, x.inPane), x.target, camera(x.target, fit, W, H, { scale: s }), W, H);
  if (s) {
    for (let i = 0; i < 4; i++) {
      const widest = Math.max(...withT.map((x) => blockOf(x).w));
      const fits = (0.94 * W) / widest;
      if (fits >= s) break;
      s = Math.max(1, fits);
    }
  }
  // The camera holds still. Across, one position for the whole shot: the block around every
  // sample's target (OCR reads a line a little differently each time, and sprites crossing game text
  // change it more, so a camera re-centered per sample drifts side to side). Up and down, it moves
  // only when the text really scrolls (more than most of a line), never for a few pixels of jitter.
  const blocks = out.map((x) => (s && x.target ? blockOf(x) : null));
  const shown = blocks.filter(Boolean);
  if (shown.length) {
    const ux0 = Math.min(...shown.map((b) => b.x));
    const ux1 = Math.max(...shown.map((b) => b.x + b.w));
    s = Math.max(1, Math.min(s, (0.94 * W) / (ux1 - ux0)));
    const lineH = shown.length ? [...out.filter((x) => x.target).map((x) => x.target.h)].sort((a, b) => a - b)[Math.floor(out.filter((x) => x.target).length / 2)] : 0;
    let prev = null;
    for (const x of out) {
      if (!(s && x.target)) {
        x.cam = null;
        continue;
      }
      // up and down on the target's box (pane) when it fits in view, else on the target
      const fits = x.frame && x.frame.h * s <= H;
      const c = camera({ x: ux0, w: ux1 - ux0, y: fits ? x.frame.y : x.target.y, h: fits ? x.frame.h : x.target.h }, fit, W, H, { scale: s });
      if (prev && Math.abs(c.ty - prev.ty) < 0.8 * lineH * s) c.ty = prev.ty;
      x.cam = c;
      prev = c;
    }
  } else for (const x of out) x.cam = null;
  // glide only when the earlier camera already shows this shot's target: from anywhere else the first frames
  // pan across a part of the screen that is empty or something else now (a pane closed, another pane), dimmed
  // around the new pane, before the camera arrives. The shot then cuts straight to its framing.
  const opening = out.find((x) => x.cam);
  const camFrom = prevCam && opening && glideShows(prevCam, opening.target, W, H) >= GLIDE_TARGET_IN ? { s: prevCam.s, tx: prevCam.tx, ty: prevCam.ty } : null;
  // one dim for the whole shot: a pane that is small only for a moment (a prompt box before the answer lands) would make the dim jump
  const share = (x) => (x.cam ? (x.frame.w * x.frame.h * x.cam.s * x.cam.s) / (W * H) : 1);
  const framed = out.filter((x) => x.frame);
  const allSmall = framed.length > 0 && framed.every((x) => share(x) < DIM_STRONG_BELOW);
  return {
    ...(camFrom ? { camFrom, camAt: GLIDE_AT, camDur: GLIDE_DUR } : {}),
    samples: out.map(({ found, rows, inPane, frame, ...x }) => (frame ? { ...x, frame, frameDim: allSmall ? DIM_STRONG : DIM_BASE } : x)),
    found: Math.max(0, ...out.map((x) => x.found)),
    of: fx.targets.length,
  };
}

// A framed pane that fills less than this share of the view is dimmed around harder, so it stands on a dark field.
export const DIM_STRONG_BELOW = 0.6;
export const DIM_BASE = 0.7;
export const DIM_STRONG = 0.9;
// A shot that follows another shot of the same recording glides from the earlier camera over this window (seconds).
export const GLIDE_AT = 0;
export const GLIDE_DUR = 0.5;
// ...and only when at least this share of its target's box is in the earlier camera's view.
export const GLIDE_TARGET_IN = 0.5;

/** The share (0..1) of `target` (frame pixels) that camera `cam` shows: the view is translate(tx, ty) scale(s) of a W x H frame. */
export function glideShows(cam, target, W, H) {
  if (!cam || !target || target.w <= 0 || target.h <= 0) return 0;
  const vx = -cam.tx / cam.s;
  const vy = -cam.ty / cam.s;
  const ix = Math.max(0, Math.min(vx + W / cam.s, target.x + target.w) - Math.max(vx, target.x));
  const iy = Math.max(0, Math.min(vy + H / cam.s, target.y + target.h) - Math.max(vy, target.y));
  return (ix * iy) / (target.w * target.h);
}

const widen = (r, dx) => ({ ...r, x: r.x - dx, w: r.w + dx });

const spanBox = (b, [x0, x1]) => [Math.min(b[0], x0), b[1], Math.max(b[0] + b[2], x1) - Math.min(b[0], x0), b[3]];

/**
 * The text a camera shows around the target, across: start with the target's own span, then take in
 * every line in view (cam) that overlaps the span, until nothing more joins. A line in the next pane
 * never overlaps (the gap between panes keeps them apart), so the block stays in the target's pane.
 * Returns {x, w} in frame pixels.
 */
export function textBlock(rows, target, cam, W, H) {
  const top = -cam.ty / cam.s;
  const bottom = (H - cam.ty) / cam.s;
  const seen = rows.filter((r) => r.y + r.h / 2 > top && r.y + r.h / 2 < bottom);
  let x0 = target.x;
  let x1 = target.x + target.w;
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of seen) {
      if (r.x > x1 || r.x + r.w < x0) continue;
      if (r.x < x0 || r.x + r.w > x1) {
        x0 = Math.min(x0, r.x);
        x1 = Math.max(x1, r.x + r.w);
        grew = true;
      }
    }
  }
  return { x: x0, w: x1 - x0 };
}

/**
 * OCR sometimes splits one terminal line into pieces (a dim word, a wide space). Pieces on the same
 * row with a small gap between them are joined back into one line; the gap between two panes is
 * wider, so panes stay apart.
 */
export function joinRows(lines, { dy = 0.006, gap = 0.012 } = {}) {
  const rest = lines.filter((l) => l.box).sort((a, b) => a.box[1] - b.box[1] || a.box[0] - b.box[0]);
  const out = [];
  for (const l of rest) {
    const prev = out.find((o) => Math.abs(o.box[1] - l.box[1]) < dy && l.box[0] - (o.box[0] + o.box[2]) < gap && l.box[0] >= o.box[0] + o.box[2] - 0.002);
    if (prev) {
      prev.text = `${prev.text} ${l.text}`;
      prev.box = union([prev.box, l.box]);
    } else out.push({ text: l.text, box: [...l.box] });
  }
  return out;
}

/** Banner boxes, one per pane: each version line with the banner lines right under it. */
export function bannerBoxes(lines) {
  const anchors = lines.filter((l) => l.box && BANNER[0].test(l.text));
  return anchors.map((a) => {
    const near = lines.filter((l) => l.box && BANNER.some((p) => p.test(l.text)) && Math.abs(l.box[0] - a.box[0]) < 0.05 && l.box[1] >= a.box[1] - 0.005 && l.box[1] - a.box[1] < 0.06);
    return union(near.map((l) => l.box));
  });
}

/**
 * The terminal's row grid from the OCR lines of a recording ({ x, y, w, h } in frame pixels): the spacing of one row
 * (the typical gap between neighbouring lines, blank lines left out) and where a row starts. null when there are too few lines.
 */
export function rowGrid(lines) {
  const ls = [...lines].sort((a, b) => a.y - b.y);
  if (ls.length < 4) return null;
  const hs = ls.map((l) => l.h).sort((a, b) => a - b);
  const lh = hs[Math.floor(hs.length / 2)];
  const diffs = [];
  for (let i = 1; i < ls.length; i++) {
    const d = ls[i].y - ls[i - 1].y;
    if (d >= 0.8 * lh && d <= 2.0 * lh) diffs.push(d);
  }
  if (diffs.length < 3) return null;
  diffs.sort((a, b) => a - b);
  const pitch = diffs[Math.floor(diffs.length / 2)];
  const mods = ls.map((l) => (((l.y - (pitch - lh) / 2) % pitch) + pitch) % pitch).sort((a, b) => a - b);
  return { pitch, phase: mods[Math.floor(mods.length / 2)], lh };
}

/**
 * Snaps a camera ({ s, tx, ty } for translate(tx, ty) scale(s), view W x H) so its top and bottom edges sit on row
 * boundaries: a half line cannot enter the frame. The scale grows a little to fill the view with whole rows and the
 * view stays centred sideways. Returns the camera unchanged when it cannot be done without losing the target (a rect
 * { x, y, w, h } in frame pixels).
 */
export function snapCam(cam, grid, W, H, target = null) {
  if (!cam || !grid) return cam;
  const { pitch, phase } = grid;
  const y0 = -cam.ty / cam.s;
  const y1 = (H - cam.ty) / cam.s;
  const top = phase + Math.ceil((y0 - phase) / pitch - 1e-6) * pitch;
  const bottom = phase + Math.floor((y1 - phase) / pitch + 1e-6) * pitch;
  if (bottom - top < 3 * pitch) return cam;
  const s = H / (bottom - top);
  const cx = (-cam.tx + W / 2) / cam.s;
  const tx = W / 2 - cx * s;
  const ty = -top * s;
  if (target) {
    const [vx0, vx1] = [-tx / s, (W - tx) / s];
    if (target.y < top || target.y + target.h > bottom || target.x < vx0 || target.x + target.w > vx1) return cam;
  }
  return { ...cam, s, tx, ty };
}

/**
 * Fits a footage crop to the text it shows: top and bottom on row boundaries, an empty lower part cropped away (the
 * rows that are there scale up to fill the height), the block of text centred sideways. lines: the sample's OCR lines
 * in frame pixels ({ x, y, w, h }). Falls back to snapCam when the fit would lose the target or shrink the picture.
 */
export function fillCam(cam, grid, lines, W, H, target = null, xRange = null) {
  if (!cam || !grid) return cam;
  const base = snapCam(cam, grid, W, H, target);
  const { pitch, phase } = grid;
  const y0 = -cam.ty / cam.s;
  const y1 = (H - cam.ty) / cam.s;
  const vis = lines.filter((l) => l.y >= y0 - 0.1 * l.h && l.y + l.h <= y1 + 0.1 * l.h);
  if (vis.length < 3) return base;
  const top = phase + Math.ceil((Math.min(...vis.map((l) => l.y)) - phase - 0.5 * pitch) / pitch - 1e-6) * pitch;
  const topRow = Math.max(top, phase + Math.ceil((y0 - phase) / pitch - 1e-6) * pitch);
  const lastBottom = Math.max(...vis.map((l) => l.y + l.h));
  const blank = y1 - lastBottom > 0.12 * (y1 - y0);
  const bottom = blank ? phase + Math.ceil((lastBottom + 0.3 * pitch - phase) / pitch) * pitch : phase + Math.floor((y1 - phase) / pitch + 1e-6) * pitch;
  if (bottom - topRow < 3 * pitch) return base;
  // sideways, the whole shot's text block (xRange), so the crop does not sway from one sample to the next
  const [x0b, x1b] = xRange ?? [Math.min(...vis.map((l) => l.x)), Math.max(...vis.map((l) => l.x + l.w))];
  const blockW = (x1b - x0b) * 1.06;
  let sc = H / (bottom - topRow);
  if (blockW * sc > W) sc = W / blockW;
  if (sc < cam.s * 0.85) return base;
  const cx = (x0b + x1b) / 2;
  const out = { ...cam, s: sc, tx: W / 2 - cx * sc, ty: -topRow * sc };
  if (target) {
    const [vx0, vx1, vy1] = [-out.tx / sc, (W - out.tx) / sc, topRow + H / sc];
    if (target.y < topRow || target.y + target.h > vy1 || target.x < vx0 || target.x + target.w > vx1) return base;
  }
  return out;
}
