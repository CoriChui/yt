// The beat overlay track for `yt cut qa`: a kinetic type card (a transparent ProRes 4444 clip on its own video track over
// a beat, `overlay: { src, at }` in the cut list) is checked on its alpha plane, not on the preview.
//   overlay-blank         the card shows nothing at all, or a stretch of nothing in the middle of it (error)
//   overlay-clipped       the type touches the frame edge on many samples (error)
//   overlay-outside-safe  the type sits outside the title-safe margin without touching the edge (warning)
//   overlay-timing        the card starts after its beat ends or runs past it, its type shows late or leaves early (warning)
//   overlay-size          the card's picture size is not the frame's size, so the timeline scales it (warning)
// sampleOverlay reads a few frames a second with ffmpeg's bbox filter on the alpha plane: one bounding box of the visible
// pixels per sample, at the card's own resolution, so a 4K card costs one decode pass and no pictures. checkOverlay is a pure
// function of those boxes. Settings: qa.overlay in config/defaults.json (provisional).

import { spawnSync } from 'node:child_process';

import { FF_THREADS, heavyCmd } from '../../core/lib/ffthreads.mjs';
import { fmtTimeline } from './timeline.mjs';

const f1 = (n) => n.toFixed(1);

/** The boxes in an ffmpeg log of the bbox filter: [{ t, box: { x1, x2, y1, y2 } | null }], null where no pixel was visible. */
export function boxesFromLog(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    if (!line.includes('Parsed_bbox')) continue;
    const m = /pts_time:([\d.]+)(?:\s+x1:(\d+)\s+x2:(\d+)\s+y1:(\d+)\s+y2:(\d+))?/.exec(line);
    if (!m) continue;
    out.push({ t: Number(m[1]), box: m[2] === undefined ? null : { x1: Number(m[2]), x2: Number(m[3]), y1: Number(m[4]), y2: Number(m[5]) } });
  }
  return out;
}

/**
 * Samples a card's alpha plane: { width, height, sec, samples } (samples as boxesFromLog). Throws a plain message when
 * ffmpeg cannot read the card or the card has no alpha channel.
 */
export function sampleOverlay(file, { fps = 4, alpha = 16, threads = FF_THREADS } = {}) {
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
  const [cmd, args] = heavyCmd('ffmpeg', ['-v', 'info', '-nostats', '-threads', String(threads), '-i', file, '-vf', `fps=${fps},alphaextract,bbox=min_val=${alpha}`, '-f', 'null', '-']);
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) {
    const why = /alphaextract|no alpha|Invalid argument/i.test(r.stderr ?? '') ? 'has no alpha channel' : 'could not be read by ffmpeg';
    throw new Error(`${file} ${why}`);
  }
  return { width: st.width, height: st.height, sec, samples: boxesFromLog(r.stderr) };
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
  const clipped = visible.map((s) => ({ s, sides: edgeSides(s.box) })).filter((x) => x.sides.length);
  if (clipped.length / visible.length >= th.edgeShare) {
    const sides = [...new Set(clipped.flatMap((x) => x.sides))].join(', ');
    add('overlay-clipped', 'error', `the type touches the frame edge (${sides}) on ${clipped.length} of ${visible.length} samples, first ${where(clipped[0].s.t)}: it is cut off`, at + clipped[0].s.t);
  }
  const outside = visible.map((s) => ({ s, sides: edgeSides(s.box).length ? [] : safeSides(s.box) })).filter((x) => x.sides.length);
  if (outside.length / visible.length >= th.safeShare) {
    const sides = [...new Set(outside.flatMap((x) => x.sides))].join(', ');
    add('overlay-outside-safe', 'warn', `the type is outside the title-safe margin (${Math.round(th.safeMargin * 100)}%, ${sides}) on ${outside.length} of ${visible.length} samples, first ${where(outside[0].s.t)}`, at + outside[0].s.t);
  }
  return flags;
}
