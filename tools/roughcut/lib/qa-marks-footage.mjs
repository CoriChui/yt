// Tracked marks that sit on an empty patch of the footage, read from the footage itself, not from the tracker that placed them.
// Owner, 2026-12-11 (ai-vs-ai-rts, round 2 at 0:41 of the chain): "still highlights freeze, also check the time". About a dozen
// unit brackets stood still on an empty crossroad while the units walked away below them: the tracker's game time for that
// stretch was 20 s off and frozen (a clock digit misread), so every mark from it held still. `highlight-off-object` compares a
// mark with the same tracker and could not see it.
//
// mark-off-sprite (error, qa.marksFootage): a tracked mark (a shot's props.events with a `track`) whose box shows no moving
// sprite in the shot's own clip on more than `maxEmptyShare` of its samples. Read from the clip (props.video, the plate the
// shot plays from its start at speed 1), never from the rendered marks:
//   - the clip is decoded small (`w` by `h`, gray) and cut into holds where the whole picture jumps (a camera click, a cut);
//   - a pixel is foreground when it is more than `diffLevel` from the median of its hold over +- `winSec`;
//   - a sample is empty when under `minFgShare` of the mark's own box (the track's w and h, at least `minBoxPx`) is foreground.
// Marks judged: `brackets` and `tags` (they go on units), and a `ring` whose track moves more than `movePx` (a ring on a
// building stands still on purpose and a still thing has no foreground). A mark whose `meta.still` is true is not judged: its
// builder says it sits on a thing that never moves (a building), which this reading cannot tell from an empty patch. Marks
// shorter than `minSec` are not judged.
// Track rows are [t, cx, cy, w, h] in the shot's design px (1920 by 1080), shot seconds, linear between rows.
// Fix: find why the box is not where the sprite is (the tracker's time or camera on that stretch), never move the box by hand.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_QA } from './qa-config.mjs';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** A track row at time t, linear between rows, held at the ends (as the scene draws it). */
export function trackAt(rows, t) {
  if (t <= rows[0][0]) return rows[0].slice(1);
  for (let j = 1; j < rows.length; j++) if (t <= rows[j][0]) {
    const a = rows[j - 1], b = rows[j], p = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
    return a.slice(1).map((v, n) => v + (b[n + 1] - v) * p);
  }
  return rows.at(-1).slice(1);
}

/** The marks this rule judges: [{ i, k, t, end, track }]. */
export function trackedMarks(props, th = DEFAULT_QA.marksFootage) {
  const out = [];
  (Array.isArray(props?.events) ? props.events : []).forEach((e, i) => {
    if (!e || !num(e.t) || !Array.isArray(e.track) || e.track.length < 1) return;
    const rows = e.track.filter((r) => Array.isArray(r) && r.length >= 5 && r.every(num));
    if (!rows.length || e.meta?.still === true) return;
    const end = num(e.end) ? e.end : rows.at(-1)[0];
    if (end - e.t < th.minSec) return;
    if (!th.kinds.includes(e.k) && !(e.k === 'ring' && moves(rows) > th.movePx)) return;
    out.push({ i, k: e.k, t: e.t, end, track: rows, ids: e.meta?.ids });
  });
  return out;
}

function moves(rows) {
  let m = 0;
  for (const r of rows) m = Math.max(m, Math.hypot(r[1] - rows[0][1], r[2] - rows[0][2]));
  return m;
}

/** Decode a clip to small gray frames: { w, h, fps, frames: Uint8Array[] }. */
export function decodeClip(path, th = DEFAULT_QA.marksFootage) {
  const { w, h, fps } = th;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-threads', '8', '-i', path, '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 31 });
  if (r.status !== 0) throw new Error(`cannot read the clip ${path}: ${String(r.stderr).trim().slice(0, 200)}`);
  const buf = r.stdout, n = Math.floor(buf.length / (w * h)), frames = [];
  for (let k = 0; k < n; k++) frames.push(buf.subarray(k * w * h, (k + 1) * w * h));
  return { w, h, fps, frames };
}

/** Hold id per frame: a new hold where the mean step from the last frame is over `holdCut` levels. */
export function holds(frames, holdCut) {
  const id = new Int32Array(frames.length);
  for (let k = 1; k < frames.length; k++) {
    const a = frames[k], b = frames[k - 1];
    let s = 0;
    for (let p = 0; p < a.length; p += 7) s += Math.abs(a[p] - b[p]);
    id[k] = id[k - 1] + (s / Math.ceil(a.length / 7) > holdCut ? 1 : 0);
  }
  return id;
}

/** Share of foreground pixels inside box [x0, y0, x1, y1] (clip px) on frame k. */
export function fgShare(clip, hid, k, box, th, cache = new Map()) {
  const { w, frames, fps } = clip;
  const span = Math.round(th.winSec * fps), lo = Math.max(0, k - span), hi = Math.min(frames.length - 1, k + span);
  const idx = [];
  for (let j = lo; j <= hi; j += th.bgStep) if (hid[j] === hid[k]) idx.push(j);
  const [x0, y0, x1, y1] = box;
  let fg = 0, n = 0;
  const vals = new Uint8Array(idx.length);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const p = y * w + x;
    const key = `${hid[k]}:${idx[0]}:${idx.at(-1)}:${p}`;
    let med = cache.get(key);
    if (med === undefined) {
      idx.forEach((j, m) => { vals[m] = frames[j][p]; });
      const s = Array.from(vals).sort((a, b) => a - b);
      med = s[s.length >> 1];
      cache.set(key, med);
    }
    if (Math.abs(frames[k][p] - med) > th.diffLevel) fg++;
    n++;
  }
  return n ? fg / n : 1;
}

/** Judge one mark against a decoded clip: { n, empty: [t, ...] }. Design px are 1920 by 1080. */
export function judgeMark(mark, clip, hid, th = DEFAULT_QA.marksFootage, cache) {
  const sx = clip.w / 1920, sy = clip.h / 1080, empty = [];
  let n = 0;
  for (let t = mark.t + th.edgeSec; t < mark.end - th.edgeSec + 1e-9; t += th.sampleSec) {
    const k = Math.min(clip.frames.length - 1, Math.round(t * clip.fps));
    if (k < 0) continue;
    const [cx, cy, bw, bh] = trackAt(mark.track, t);
    const w = Math.max(bw, th.minBoxPx), h = Math.max(bh, th.minBoxPx);
    const x0 = Math.max(0, Math.floor((cx - w / 2) * sx)), x1 = Math.min(clip.w, Math.ceil((cx + w / 2) * sx));
    const y0 = Math.max(0, Math.floor((cy - h / 2) * sy)), y1 = Math.min(clip.h, Math.ceil((cy + h / 2) * sy));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    n++;
    if (fgShare(clip, hid, k, [x0, y0, x1, y1], th, cache) < th.minFgShare) empty.push(Math.round(t * 100) / 100);
  }
  return { n, empty };
}

/** The clip file of a shot: props.video as a file: URL, an absolute path, or a path under the video folder. */
export function clipPath(video, root) {
  if (typeof video !== 'string' || !video) return null;
  const p = video.startsWith('file:') ? fileURLToPath(video) : isAbsolute(video) ? video : join(root ?? '.', video);
  return existsSync(p) ? p : null;
}

/** items: [{ beat, shot }]. Returns flags { beat, rule, severity, evidence, shot, marks }. read(path) -> decoded clip (cached by the caller). */
export function checkMarksFootage(items, defaults = {}, th = DEFAULT_QA.marksFootage, { root, read = (p) => decodeClip(p, th) } = {}) {
  const flags = [], seen = new Set();
  for (const { beat, shot } of items) {
    const name = shot?.name ?? shot?.composition ?? 'shot';
    if (seen.has(name)) continue;
    seen.add(name);
    const props = { ...(defaults?.[shot?.composition] ?? {}), ...(shot?.props ?? {}) };
    const marks = trackedMarks(props, th);
    if (!marks.length) continue;
    const path = clipPath(props.video, root);
    if (!path) continue;
    const clip = read(path), hid = holds(clip.frames, th.holdCut), cache = new Map();
    const bad = [];
    for (const m of marks) {
      const r = judgeMark(m, clip, hid, th, cache);
      if (r.n >= th.minSamples && r.empty.length / r.n > th.maxEmptyShare) bad.push({ ...m, ...r });
    }
    if (!bad.length) continue;
    const list = bad.slice(0, 6).map((m) => `${m.k} events[${m.i}]${m.ids ? ` (ids ${m.ids.join(',')})` : ''} ${m.t}-${m.end} s empty on ${m.empty.length}/${m.n} samples from ${m.empty[0]} s`).join('; ');
    flags.push({ beat, rule: 'mark-off-sprite', severity: 'error', shot: name, marks: bad, evidence: `shot ${name}: ${bad.length} tracked mark${bad.length > 1 ? 's' : ''} on an empty patch of the clip (no moving sprite in the box): ${list}${bad.length > 6 ? ` and ${bad.length - 6} more` : ''}. Find why the tracker's box is not on the sprite there (its game time or camera for that stretch)` });
  }
  return flags;
}
