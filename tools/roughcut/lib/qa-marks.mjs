// Mark checks for `yt cut qa`, on the motion scenes (cards, quotes, boards): a hand-drawn mark (a strike,
// an underline, a circle) must not show up before its animation starts, and one text must not get two
// different marks at different times. Both read the same thing off the rendered frames: shapes of vivid
// colour (the accent of a mark, not the grey-white of text) that are born, sit still, and are then grown
// by a later stroke that starts from them.
//
// Frames are small RGB pictures ({ w, h, frames: [Uint8Array w*h*3] }) at qa.marks.markFps. The checks are pure
// functions of those, so tests feed them made-up pictures.

import { spawnSync } from 'node:child_process';

import { ffmpeg } from './ffpool.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

// ---- thresholds (each with why) ----
// The values live in config/defaults.json under qa.marks; each comment names its key and default.

// Frames per second the scenes are sampled at: fine enough to see a half-second pause as five frames.
// qa.marks.markFps = 10
// Size the frames are read at (16:9; a 1-pixel underline is still seen at this size, at 480 it fades out).
// qa.marks.markW = 640
// qa.marks.markH = 360
// A pixel is "vivid" when its strongest and weakest colour channel are at least this far apart (text and backgrounds are grey or nearly so) ...
// qa.marks.vividChroma = 35
// ... and it is not dark (a dim background tint is not a mark).
// qa.marks.vividMin = 60
// A vivid shape is "born" at frame k when under half of it was vivid (grown by qa.marks.nearPx) in the qa.marks.newLookback frames before. Edge pixels flicker with compression; a drawn stroke does not.
// qa.marks.newLookback = 3
// qa.marks.nearPx = 2
// Shapes smaller than this many pixels are noise on an edge, not marks.
// qa.marks.birthMinPx = 2
// A shape sits still for the first this-many frames after birth while it fades in; its size is read after that.
// qa.marks.settleFrames = 3
// It counts as grown when it has more than this factor times the pixels it had when settled (plus qa.marks.growSlackPx) ...
// qa.marks.growFactor = 2
// qa.marks.growSlackPx = 4
// ... and reaches at least this factor times in the second after that (a stroke being drawn, not a wobble).
// qa.marks.growFinal = 4
// ... and its box may not move more than this many pixels while it sits there.
// qa.marks.stillPx = 2
// It must have been on screen and still for at least this long before it grows, seconds (the brief's 0.5 s).
// qa.marks.stillSec = 0.5
// A stroke is drawn over time: it takes at least this many frames (counting the one it grew in) to reach 90% of its final size. A whole line or border that appears in a single frame is a fade, not a stroke.
// qa.marks.drawFrames = 2
// A mark waiting on its own has no other vivid shape of at least this many pixels within this many pixels of it.
// qa.marks.companyMinPx = 10
// qa.marks.companyPx = 4
// A shape whose box is at most this many pixels on each side (small picture) is a dot: a zero-length stroke, the start of a mark.
// qa.marks.dotPx = 8
// A second mark must grow the first one's short side by at least this many pixels (a circle around an underline; a line carried on along itself does not).
// qa.marks.enclosePx = 6
// What grows from it must be a stroke: on average no thicker than this many pixels (area over its long side), and at least this many pixels in all.
// qa.marks.strokeThickPx = 8
// qa.marks.strokeMinPx = 80
// A mark that must be elongated to be an underline or a line to go round: long side over short side at least this.
// qa.marks.markAspect = 4
// A mark that is not a dot must have at least this many pixels (below that it is a speck).
// qa.marks.markMinPx = 20
const rgbArgs = (video, start, dur, fps, w, h) => ['-nostdin', '-hide_banner', '-v', 'error', '-ss', String(start), '-t', String(dur), '-i', video, '-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=rgb24`, '-f', 'rawvideo', '-'];
function rgbOf(r, w, h) {
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  const buf = r.stdout;
  const n = w * h * 3;
  const frames = [];
  for (let o = 0; o + n <= buf.length; o += n) frames.push(new Uint8Array(buf.buffer, buf.byteOffset + o, n));
  return { w, h, frames };
}

/** Reads RGB frames of a video part: { w, h, frames }. start/dur in seconds of `video`. */
export function rgbFrames(video, start, dur, fps = DEFAULT_QA.marks.markFps, w = DEFAULT_QA.marks.markW, h = DEFAULT_QA.marks.markH) {
  return rgbOf(spawnSync('ffmpeg', rgbArgs(video, start, dur, fps, w, h), { maxBuffer: 1024 * 1024 * 1024 }), w, h);
}

/** rgbFrames through the shared ffmpeg pool (lib/ffpool.mjs): the same frames, read when a slot is free. */
export async function rgbFramesPooled(video, start, dur, fps = DEFAULT_QA.marks.markFps, w = DEFAULT_QA.marks.markW, h = DEFAULT_QA.marks.markH) {
  return rgbOf(await ffmpeg(rgbArgs(video, start, dur, fps, w, h), { maxBuffer: 1024 * 1024 * 1024 }), w, h);
}

/** Mask (1 = vivid) of one RGB frame. */
export function vividMask(rgb, w, h, th = DEFAULT_QA.marks) {
  const m = new Uint8Array(w * h);
  for (let p = 0, o = 0; p < w * h; p++, o += 3) {
    const r = rgb[o];
    const g = rgb[o + 1];
    const b = rgb[o + 2];
    const hi = Math.max(r, g, b);
    if (hi >= th.vividMin && hi - Math.min(r, g, b) >= th.vividChroma) m[p] = 1;
  }
  return m;
}

/** A mask grown by `r` pixels (square). */
export function dilate(m, w, h, r) {
  const t = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let run = 0;
    for (let x = 0; x < w; x++) {
      if (m[y * w + x]) {
        for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) t[y * w + k] = 1;
        run = r;
      } else if (run > 0) run--;
    }
  }
  const o = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) if (t[y * w + x]) for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) o[k * w + x] = 1;
  return o;
}

/** 8-connected components of a mask: { label: Int32Array (0 = none), n, area: [..], box: [{x0,y0,x1,y1}..] } (index 1..n). */
export function components(m, w, h) {
  const label = new Int32Array(w * h);
  const parent = [0];
  const find = (a) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  let n = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (!m[p]) continue;
      const near = [];
      if (x > 0 && label[p - 1]) near.push(label[p - 1]);
      if (y > 0) {
        if (label[p - w]) near.push(label[p - w]);
        if (x > 0 && label[p - w - 1]) near.push(label[p - w - 1]);
        if (x < w - 1 && label[p - w + 1]) near.push(label[p - w + 1]);
      }
      if (!near.length) {
        parent.push(++n);
        label[p] = n;
      } else {
        const r = Math.min(...near.map(find));
        label[p] = r;
        for (const q of near) parent[find(q)] = r;
      }
    }
  }
  const idx = new Map();
  const area = [0];
  const box = [null];
  for (let p = 0; p < w * h; p++) {
    if (!label[p]) continue;
    const r = find(label[p]);
    let i = idx.get(r);
    if (i === undefined) {
      i = area.length;
      idx.set(r, i);
      area.push(0);
      box.push({ x0: Infinity, y0: Infinity, x1: -1, y1: -1 });
    }
    label[p] = i;
    area[i]++;
    const x = p % w;
    const y = (p - x) / w;
    const b = box[i];
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y;
    if (y > b.y1) b.y1 = y;
  }
  return { label, n: area.length - 1, area, box };
}

const same = (a, b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const sec = (k, fps) => Number((k / fps).toFixed(2));

/**
 * Follows every vivid shape from its birth. Returns [{ k0, box0, area0, series: [{k, area, box}] }]
 * where series[i] is the shape (the connected vivid shape that contains the born pixels) at frame k0 + i,
 * stopping when it disappears.
 */
export function trackShapes(frames, w, h, th = DEFAULT_QA.marks) {
  const masks = frames.map((f) => vividMask(f, w, h, th));
  const unchanged = masks.map((m, k) => k > 0 && same(m, masks[k - 1]));
  const grown = [];
  const comps = [];
  for (let k = 0; k < masks.length; k++) {
    grown.push(unchanged[k] ? grown[k - 1] : dilate(masks[k], w, h, th.nearPx));
    comps.push(unchanged[k] ? comps[k - 1] : components(masks[k], w, h));
  }
  const tracks = [];
  for (let k = 0; k < masks.length; k++) {
    // nothing changed since the last frame: nothing can be born
    if (unchanged[k]) continue;
    const c = comps[k];
    const fresh = new Map();
    const total = new Map();
    for (let p = 0; p < w * h; p++) {
      const l = c.label[p];
      if (!l) continue;
      total.set(l, (total.get(l) ?? 0) + 1);
      let seen = false;
      for (let j = Math.max(0, k - th.newLookback); j < k && !seen; j++) if (grown[j][p]) seen = true;
      if (!seen) fresh.set(l, [...(fresh.get(l) ?? []), p]);
    }
    for (const [l, px] of fresh) {
      if (px.length < th.birthMinPx || px.length * 2 < total.get(l)) continue;
      const series = [{ k, area: c.area[l], box: c.box[l] }];
      let probe = px;
      for (let j = k + 1; j < masks.length; j++) {
        const cj = comps[j];
        const hit = new Map();
        for (const p of probe) if (cj.label[p]) hit.set(cj.label[p], (hit.get(cj.label[p]) ?? 0) + 1);
        // the shape at j: the component the last frame's pixels land in most (it can be absorbed by a bigger one)
        let best = 0;
        let bestN = 0;
        for (const [q, nq] of hit) if (nq > bestN) [best, bestN] = [q, nq];
        // a shape that moved on (text sliding) has left its pixels behind: it is not the same shape any more
        if (!best || bestN * 2 < probe.length) break;
        series.push({ k: j, area: cj.area[best], box: cj.box[best] });
        // follow the shape while it is small (a rising card moves it); once something has grown on, keep the last small shape's pixels
        if (cj.area[best] <= 2 * series[0].area + th.growSlackPx + th.dotPx * th.dotPx) {
          const next = [];
          const b = cj.box[best];
          for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) if (cj.label[y * w + x] === best) next.push(y * w + x);
          probe = next;
        }
      }
      // company: another vivid shape right beside it once it has settled (letters of a coloured word, the second pass of a loop) means it is part of something bigger, not a mark waiting on its own
      const kc = Math.min(masks.length - 1, k + th.settleFrames);
      const cc = comps[kc];
      const own = series[Math.min(series.length - 1, th.settleFrames)].box;
      let company = false;
      for (let q = 1; q <= cc.n && !company; q++) {
        const b = cc.box[q];
        if (cc.area[q] < th.companyMinPx || (b.x0 === own.x0 && b.y0 === own.y0)) continue;
        if (Math.max(0, Math.max(b.x0, own.x0) - Math.min(b.x1, own.x1), Math.max(b.y0, own.y0) - Math.min(b.y1, own.y1)) <= th.companyPx) company = true;
      }
      tracks.push({ k0: k, box0: c.box[l], area0: c.area[l], series, company });
    }
  }
  return tracks;
}

const sideOf = (b) => ({ wd: b.x1 - b.x0 + 1, ht: b.y1 - b.y0 + 1 });

/**
 * premature-mark and mark-order from the tracked shapes of one scene.
 * A shape that is born, sits still for at least qa.marks.stillSec and is then grown by a stroke (qa.marks.growFactor, ending
 * at qa.marks.growFinal times its size) is a mark shown too early when it started as a dot (the zero-length start
 * of the stroke: premature-mark) or as a mark of its own that the later stroke goes around (a second,
 * different mark on the same spot: mark-order). Returns [{ rule, t (seconds into the scene), evidence }].
 */
export function checkMarks(tracks, fps = DEFAULT_QA.marks.markFps, th = DEFAULT_QA.marks) {
  const out = [];
  const seenAt = [];
  for (const tr of tracks) {
    const s = tr.series;
    if (s.length < th.settleFrames + 2 || tr.company) continue;
    const ref = s[Math.min(s.length - 1, th.settleFrames)].area;
    let g = -1;
    for (let i = th.settleFrames; i < s.length; i++) {
      if (s[i].area > th.growFactor * ref + th.growSlackPx) {
        g = i;
        break;
      }
    }
    if (g < 0) continue;
    const still = (s[g].k - s[0].k) / fps;
    if (still < th.stillSec) continue;
    // it must not have moved while it sat there (a headline sliding up is not a stroke waiting)
    const r0 = s[th.settleFrames].box;
    if (s.slice(th.settleFrames, g).some((e) => Math.abs(e.box.x0 - r0.x0) > th.stillPx || Math.abs(e.box.y0 - r0.y0) > th.stillPx)) continue;
    let final = 0;
    let finalBox = s[g].box;
    for (let i = g; i < s.length && s[i].k - s[g].k <= fps; i++) {
      if (s[i].area > final) {
        final = s[i].area;
        finalBox = s[i].box;
      }
    }
    if (final < Math.max(th.growFinal * ref, th.strokeMinPx)) continue;
    const reach = s.findIndex((e, i) => i >= g && e.area >= 0.9 * final);
    if (reach - g + 1 < th.drawFrames) continue;
    const fb = sideOf(finalBox);
    if (final / Math.max(fb.wd, fb.ht) > th.strokeThickPx) continue;
    const first = sideOf(s[th.settleFrames].box);
    const dot = first.wd <= th.dotPx && first.ht <= th.dotPx;
    let rule;
    if (dot) rule = 'premature-mark';
    else if (ref >= th.markMinPx && Math.max(first.wd, first.ht) >= th.markAspect * Math.min(first.wd, first.ht)) {
      const fin = sideOf(finalBox);
      const small = Math.min(first.wd, first.ht);
      const alongX = first.wd >= first.ht;
      const across = alongX ? fin.ht : fin.wd;
      if (across - small >= th.enclosePx) rule = 'mark-order';
    }
    if (!rule) continue;
    const key = `${rule}|${Math.round(tr.box0.x0 / 10)}|${Math.round(tr.box0.y0 / 10)}`;
    if (seenAt.includes(key)) continue;
    seenAt.push(key);
    const t0 = sec(s[0].k, fps);
    const t1 = sec(s[g].k, fps);
    out.push({
      rule,
      t: t0,
      evidence: rule === 'premature-mark' ? `a mark (${ref} px) is on screen from ${t0} s and sits still for ${still.toFixed(1)} s until it is drawn from ${t1} s` : `a mark (${ref} px) is on screen from ${t0} s, then a different one is drawn around the same spot from ${t1} s (${still.toFixed(1)} s later)`,
      box: tr.box0,
    });
  }
  return out.sort((x, y) => x.t - y.t || x.rule.localeCompare(y.rule));
}
