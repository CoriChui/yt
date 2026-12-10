// highlight-off-object: a highlight box or ring has to cover its object. For `yt cut qa`, from files alone (no video decoded).
// Owner, 2026-12-10, with screenshots of a box beside a war factory and a ring offset from a harvester: "the highlights are
// not precise".
//
// The object's boxes come from `yt motion track` (per-frame boxes as JSON). Its branch (feature/motion-track) held no format
// on 2026-12-10, so this reads the small one below. When the tool lands, map its output to it, or change readTrackFile.
//
//   track file (anywhere in the video folder, named by a shot's props.trackFile):
//   { "version": 1, "fps": 10, "width": 1920, "height": 1080,
//     "tracks": [ { "id": "harvester-1", "label": "Harvester", "frames": [ { "t": 0.0, "box": [x, y, w, h] }, ... ] } ] }
//   t is seconds into the tracked clip, box is pixels of a width x height frame (top left corner, then size).
//
//   a designed shot declares its highlights in its props, drawn in the same width x height frame and the same clip seconds:
//   "highlights": [ { "id": "ring", "track": "harvester-1", "from": 0, "to": 3, "box": [x, y, w, h] }          (a box that stays put)
//                 | { "id": "ring", "track": "harvester-1", "frames": [ { "t": 0, "box": [x, y, w, h] }, ... ] } (a box that moves; between frames it is interpolated) ]
//
// A sample every qa.highlightObject.sampleSec across the highlight's time. A sample is off when the two boxes' overlap
// (IoU) is under minIou, or their centres are further apart than maxCenterShare of the object's diagonal. The highlight
// fails when more than maxBadShare of its samples are off.
import fs from 'node:fs';
import path from 'node:path';

import { DEFAULT_QA } from './qa-config.mjs';

/** Intersection over union of two [x, y, w, h] boxes. */
export function boxIou(a, b) {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  return inter / (a[2] * a[3] + b[2] * b[3] - inter);
}

const valid = (box) => Array.isArray(box) && box.length === 4 && box.every((v) => typeof v === 'number' && Number.isFinite(v)) && box[2] > 0 && box[3] > 0;

/** The shot's highlights and track file name, or null when it declares none. */
export function shotHighlights(shot) {
  const p = shot?.props ?? {};
  if (!Array.isArray(p.highlights) || !p.highlights.length) return null;
  return { highlights: p.highlights, trackFile: typeof p.trackFile === 'string' ? p.trackFile : null };
}

/** Reads a track file; a missing or broken one throws an Error that names the file. */
export function readTrackFile(file, root) {
  const abs = path.isAbsolute(file) ? file : path.resolve(root ?? '.', file);
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: ${e.code === 'ENOENT' ? 'the track file is not there (run yt motion track)' : `does not read: ${e.message}`}`);
  }
  if (!doc || !Array.isArray(doc.tracks) || !(doc.width > 0) || !(doc.height > 0)) throw new Error(`${file}: expected { width, height, tracks: [{ id, frames: [{ t, box }] }] }`);
  return doc;
}

const at = (frames, t, tol) => {
  let best = null;
  for (const f of frames) if (valid(f.box) && (best === null || Math.abs(f.t - t) < Math.abs(best.t - t))) best = f;
  return best && Math.abs(best.t - t) <= tol ? best.box : null;
};
const lerp = (frames, t) => {
  const f = frames.filter((x) => valid(x.box)).sort((a, b) => a.t - b.t);
  if (!f.length || t < f[0].t - 1e-9 || t > f.at(-1).t + 1e-9) return null;
  const j = f.findIndex((x) => x.t >= t - 1e-9);
  if (j <= 0 || Math.abs(f[j].t - t) < 1e-9) return f[j].box;
  const k = (t - f[j - 1].t) / (f[j].t - f[j - 1].t);
  return f[j].box.map((v, i) => f[j - 1].box[i] + (v - f[j - 1].box[i]) * k);
};

/**
 * doc: a track file's content. highlights: [{ id, track, from, to, box | frames }]. th: qa.highlightObject.
 * Returns one flag per highlight that is off its object: { rule, severity, evidence }.
 */
export function checkHighlights(doc, highlights, th = DEFAULT_QA.highlightObject) {
  const flags = [];
  const fail = (evidence) => flags.push({ rule: 'highlight-off-object', severity: 'error', evidence });
  const fps = doc.fps > 0 ? doc.fps : 10;
  for (const h of highlights) {
    const name = h.id ?? h.track;
    const track = doc.tracks.find((t) => t.id === h.track);
    if (!track) {
      fail(`highlight "${name}" names no track "${h.track}"; the track file has ${doc.tracks.map((t) => t.id).join(', ') || 'none'}`);
      continue;
    }
    if (!valid(h.box) && !(Array.isArray(h.frames) && h.frames.some((f) => valid(f.box)))) {
      fail(`highlight "${name}" has no box and no frames to compare with "${h.track}"`);
      continue;
    }
    const from = h.from ?? h.frames?.[0]?.t ?? 0;
    const to = h.to ?? h.frames?.at(-1)?.t ?? from;
    const rows = [];
    for (let t = from; t <= to + 1e-9; t += th.sampleSec) {
      const obj = at(track.frames, t, 1.5 / fps);
      const box = valid(h.box) ? h.box : lerp(h.frames, t);
      if (!obj || !box) continue;
      const iou = boxIou(box, obj);
      const dist = Math.hypot(box[0] + box[2] / 2 - (obj[0] + obj[2] / 2), box[1] + box[3] / 2 - (obj[1] + obj[3] / 2));
      const share = dist / Math.hypot(obj[2], obj[3]);
      rows.push({ t, iou, share, off: iou < th.minIou || share > th.maxCenterShare });
    }
    if (!rows.length) {
      fail(`highlight "${name}" has no tracked frames of "${h.track}" between ${from.toFixed(1)} and ${to.toFixed(1)} s to compare with; track that stretch with yt motion track`);
      continue;
    }
    const off = rows.filter((r) => r.off);
    if (off.length / rows.length <= th.maxBadShare + 1e-9) continue;
    const worst = off.reduce((a, r) => (r.iou < a.iou ? r : a));
    fail(`highlight "${name}" is off its object "${h.track}" on ${Math.round((off.length / rows.length) * 100)}% of ${rows.length} sampled frames (allowed ${Math.round(th.maxBadShare * 100)}%); worst at ${worst.t.toFixed(1)} s with IoU ${worst.iou.toFixed(2)} (wanted ${th.minIou} or more) and the centres ${Math.round(worst.share * 100)}% of the object's diagonal apart (wanted ${Math.round(th.maxCenterShare * 100)}% or less). Draw the box from the tracked boxes (yt motion track), not by eye`);
  }
  return flags;
}
