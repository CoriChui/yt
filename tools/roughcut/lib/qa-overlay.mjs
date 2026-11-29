// The beat overlay track for `yt cut qa`: a kinetic type card (a transparent ProRes 4444 clip on its own video track over
// a beat, `overlay: { src, at }` in the cut list) is checked on its alpha plane, not on the preview.
//   overlay-blank         the card shows nothing at all, or a stretch of nothing in the middle of it (error)
//   overlay-clipped       the type touches the frame edge on many samples (error)
//   overlay-outside-safe  the type sits outside the title-safe margin without touching the edge (warning)
//   overlay-timing        the card starts after its beat ends or runs past it, its type shows late or leaves early (warning)
//   overlay-size          the card's picture size is not the frame's size, so the timeline scales it (warning)
// sampleOverlay reads a few frames a second with ffmpeg's bbox filter on the alpha plane: one bounding box of the visible
// pixels per sample, at the card's own resolution, so a 4K card costs one decode pass and no pictures. A second box per sample
// (typeBox) holds only the sharp edges of the alpha plane (the pixels that differ from their own blur by typeContrast), so a
// soft scrim behind the type, which reaches the frame edge by design, is not read as type touching the edge. checkOverlay is
// a pure function of those boxes. Settings: qa.overlay in config/defaults.json (provisional).

import { spawnSync } from 'node:child_process';

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs';
import { fmtTimeline } from './timeline.mjs';

const f1 = (n) => n.toFixed(1);

/**
 * The boxes in an ffmpeg log of the bbox filter: [{ t, box: { x1, x2, y1, y2 } | null }], null where no pixel was visible.
 * With two bbox filters in the log (the whole-card box, then the type box) each sample also has typeBox, null where the
 * second filter found no sharp edge. The first filter in the graph is the one with the lower index.
 */
export function boxesFromLog(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    const m = /Parsed_bbox_(\d+).*?pts_time:([\d.]+)(?:\s+x1:(\d+)\s+x2:(\d+)\s+y1:(\d+)\s+y2:(\d+))?/.exec(line);
    if (!m) continue;
    rows.push({ filter: Number(m[1]), t: Number(m[2]), box: m[3] === undefined ? null : { x1: Number(m[3]), x2: Number(m[4]), y1: Number(m[5]), y2: Number(m[6]) } });
  }
  const filters = [...new Set(rows.map((r) => r.filter))].sort((a, b) => a - b);
  const first = rows.filter((r) => r.filter === filters[0]);
  if (filters.length < 2) return first.map(({ t, box }) => ({ t, box }));
  const second = rows.filter((r) => r.filter === filters[1]);
  return first.map(({ t, box }, i) => ({ t, box, typeBox: second[i]?.box ?? null }));
}

/**
 * A box read from the plane cropped by band on every side, in frame coordinates. A side on the crop's edge may be a real
 * edge hit or only the blur of something inside the band, so it reaches the frame edge only where the whole-card box does too
 * (otherwise it takes the whole box's side).
 */
export function typeBoxInFrame(b, width, height, band, whole) {
  const lastX = width - 2 * band - 1;
  const lastY = height - 2 * band - 1;
  const w = whole || { x1: 0, x2: width - 1, y1: 0, y2: height - 1 };
  return {
    x1: b.x1 <= 0 ? w.x1 : b.x1 + band,
    x2: b.x2 >= lastX ? w.x2 : b.x2 + band,
    y1: b.y1 <= 0 ? w.y1 : b.y1 + band,
    y2: b.y2 >= lastY ? w.y2 : b.y2 + band,
  };
}

/**
 * Samples a card's alpha plane: { width, height, sec, samples } (samples as boxesFromLog). Throws a plain message when
 * ffmpeg cannot read the card or the card has no alpha channel.
 */
export function sampleOverlay(file, { fps = 4, alpha = 16, typeContrast = 32, typeBlurShare = 0.01, typeBandShare = 0.02, threads = FF_THREADS } = {}) {
  const pr = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,duration:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  let info;
  try {
    info = JSON.parse(pr.stdout);
  } catch {
    throw new Error(`ffprobe could not read ${file}`);
  }
  const st = info.streams?.[0];
  if (!st) throw new Error(`${file} has no video stream`);
  const sec = Number(st.duration ?? info.format?.duration ?? 0);
  // box: everything visible. typeBox: the pixels whose alpha differs from the alpha around them (a box blur as wide as
  // typeBlurShare of the frame), which keeps glyph and underline edges and drops a smooth gradient scrim. A scrim that
  // scales in is a few pixels short of the frame edge for a moment, a sharp edge of its own, so the outer typeBandShare
  // of the frame is left out of the type box and a box that reaches the band's inner edge counts as touching the frame edge.
  const band = Math.max(1, Math.round(st.width * typeBandShare));
  const radius = Math.max(1, Math.min(Math.round(st.width * typeBlurShare), Math.floor(Math.min(st.width, st.height) / 2) - 1));
  const graph = `[0:v]fps=${fps},alphaextract,split=2[a][s];[a]bbox=min_val=${alpha}[o1];[s]format=gray,split=2[c][d];[d]boxblur=${radius}:1[bb];[c][bb]blend=all_mode=difference,crop=iw-${2 * band}:ih-${2 * band}:${band}:${band},bbox=min_val=${typeContrast}[o2]`;
  const [cmd, args] = heavyCmd('ffmpeg', ['-v', 'info', '-nostats', '-threads', String(threads), '-i', file, '-filter_complex', graph, '-map', '[o1]', '-f', 'null', '-', '-map', '[o2]', '-f', 'null', '-']);
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    const why = /alphaextract|no alpha|Invalid argument/i.test(r.stderr ?? '') ? 'has no alpha channel' : 'could not be read by ffmpeg';
    throw new Error(`${file} ${why}`);
  }
  const samples = boxesFromLog(r.stderr).map((x) => (x.typeBox ? { ...x, typeBox: typeBoxInFrame(x.typeBox, st.width, st.height, band, x.box) } : x));
  return { width: st.width, height: st.height, sec, samples };
}

/** The runs of consecutive indexes where pred holds: [{ from, to }] (inclusive). */
function runs(list, pred) {
  const out = [];
  let from = -1;
  list.forEach((x, i) => {
    if (pred(x)) {
      if (from < 0) from = i;
    } else if (from >= 0) {
      out.push({ from, to: i - 1 });
      from = -1;
    }
  });
  if (from >= 0) out.push({ from, to: list.length - 1 });
  return out;
}

/**
 * The flags for one card: [{ rule, severity, evidence, t }], t in seconds into the beat's timeline time.
 *   samples      sampleOverlay's boxes (card time t, 0 at the card's first frame)
 *   width/height the card's own size (the boxes' coordinates); frameWidth/frameHeight the cut's, when known
 *   at           seconds into the beat where the card starts; beatSec the beat's timeline length; cardSec the card's length
 *   beatStart    the beat's place on the timeline in seconds, only for the times in the words
 */
export function checkOverlay({ samples, width, height, frameWidth = null, frameHeight = null, at, beatSec, cardSec, beatStart = 0 }, th) {
  const flags = [];
  const add = (rule, severity, evidence, t) => flags.push({ rule, severity, evidence, t });
  const tl = (t) => fmtTimeline(beatStart + at + t);
  const step = samples.length > 1 ? samples[1].t - samples[0].t : 1 / th.fps;
  const where = (t) => `at ${tl(t)}`;

  if (frameWidth && frameHeight && (width !== frameWidth || height !== frameHeight)) {
    add('overlay-size', 'warn', `the card is ${width}x${height} but the frame is ${frameWidth}x${frameHeight}, so the timeline scales it and its type lands off its place: render the card at the frame size`, 0);
  }

  // timing against the beat
  if (at >= beatSec) add('overlay-timing', 'warn', `the card starts at ${f1(at)} s, after the beat ends (${f1(beatSec)} s long): it never shows on this beat`, 0);
  else if (at + cardSec > beatSec + th.pastTolSec) add('overlay-timing', 'warn', `the card runs ${f1(at + cardSec - beatSec)} s past the beat (it starts ${f1(at)} s in, runs ${f1(cardSec)} s, the beat is ${f1(beatSec)} s)`, 0);

  const shown = samples.map((s) => !!s.box);
  const first = shown.indexOf(true);
  const last = shown.lastIndexOf(true);
  if (first < 0) {
    add('overlay-blank', 'error', `the card shows nothing at all: every sampled frame (${samples.length}) is fully transparent`, 0);
    return flags;
  }

  // blank stretches in the middle, then a late start or an early exit of the type
  for (const r of runs(samples.slice(first, last + 1), (s) => !s.box)) {
    const len = (r.to - r.from + 1) * step;
    if (len >= th.blankSec) add('overlay-blank', 'error', `the card is blank for ${f1(len)} s ${where(samples[first + r.from].t)} between two stretches of type`, samples[first + r.from].t + at);
  }
  const lead = samples[first].t;
  if (first > 0 && lead >= th.leadSec) add('overlay-timing', 'warn', `the type first shows ${f1(lead)} s into the card (${where(lead)}): the card is blank before that, so it comes in later than its start at ${f1(at)} s`, at);
  const tail = (samples.length - 1 - last) * step;
  if (tail >= th.tailSec) add('overlay-timing', 'warn', `the type is gone for the last ${f1(tail)} s of the card (from ${where(samples[last].t + step)})`, at + samples[last].t + step);

  // clipping and the safe area, on the samples that show something
  const mx = th.safeMargin * width;
  const my = th.safeMargin * height;
  const edgeSides = (b) => [b.x1 <= th.edgePx - 1 && 'left', b.x2 >= width - th.edgePx && 'right', b.y1 <= th.edgePx - 1 && 'top', b.y2 >= height - th.edgePx && 'bottom'].filter(Boolean);
  const safeSides = (b) => [b.x1 < mx && 'left', b.x2 > width - 1 - mx && 'right', b.y1 < my && 'top', b.y2 > height - 1 - my && 'bottom'].filter(Boolean);
  const visible = samples.filter((s) => s.box);
  // the type's own box where the sampler found one (null: only a soft scrim is there, so nothing to clip), else the whole box
  const typeOf = (s) => ('typeBox' in s ? s.typeBox : s.box);
  const clipped = visible.map((s) => ({ s, sides: typeOf(s) ? edgeSides(typeOf(s)) : [] })).filter((x) => x.sides.length);
  if (clipped.length / visible.length >= th.edgeShare) {
    const sides = [...new Set(clipped.flatMap((x) => x.sides))].join(', ');
    add('overlay-clipped', 'error', `the type touches the frame edge (${sides}) on ${clipped.length} of ${visible.length} samples, first ${where(clipped[0].s.t)}: it is cut off`, at + clipped[0].s.t);
  }
  const outside = visible.map((s) => ({ s, sides: !typeOf(s) || edgeSides(typeOf(s)).length ? [] : safeSides(typeOf(s)) })).filter((x) => x.sides.length);
  if (outside.length / visible.length >= th.safeShare) {
    const sides = [...new Set(outside.flatMap((x) => x.sides))].join(', ');
    add('overlay-outside-safe', 'warn', `the type is outside the title-safe margin (${Math.round(th.safeMargin * 100)}%, ${sides}) on ${outside.length} of ${visible.length} samples, first ${where(outside[0].s.t)}`, at + outside[0].s.t);
  }
  return flags;
}
