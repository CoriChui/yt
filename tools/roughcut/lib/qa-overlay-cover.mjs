// overlay-covers-footage: in a designed shot over footage, text cards that cover a big share of the frame for a long
// time hide the view the viewer should follow. People should follow the story by camera moves, push-ins, short labels,
// highlights and the voice, not by reading cards (owner, 2026-12-08, RA2 video round 2).
// Read from the rendered picture, since the motion tools know where a card starts but not its box on a footage plate:
// a card is a flat dark block (the kit's card fill is near black, luma about 30), so a frame is read at a small size, split
// into cells, and every cell that is mostly dark counts; blocks under `minBlock` cells (tree shadows, a HUD) are footage.
// A frame is "covered" when the blocks take `coverShare` of it. A shot is flagged when one covered stretch runs over
// `holdSec`, or the shot is covered for over `maxCoveredShare` of its time. Numbers (qa.overlayCover) are from the two
// round 2 clips: the rejected cards (blocks 36 to 51% of the frame, up 4 to 7 s each, view covered 56% of the time) and the
// accepted camera push with labels (blocks never over 12%, footage baseline 3 to 9%).
import { spawnSync } from 'node:child_process';

import { DEFAULT_QA } from './qa-config.mjs';

const VIDEO = /\.(mp4|mov|webm|mkv|m4v)(\?|#|$)/i;

/** Does a motion shot carry footage (a video file anywhere in its props)? Cards over a plain backdrop are not this rule's. */
export function hasFootage(shot) {
  let found = false;
  const walk = (v) => {
    if (found) return;
    if (typeof v === 'string') found = VIDEO.test(v);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(shot?.props);
  return found;
}

/** The share of a gray frame (Uint8 W*H) that dark card blocks take, 0 to 1. th: qa.overlayCover. */
export function coverShare(gray, W, H, th = DEFAULT_QA.overlayCover) {
  const C = th.cell;
  const cols = Math.floor(W / C);
  const rows = Math.floor(H / C);
  const dark = new Uint8Array(cols * rows);
  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      let d = 0;
      for (let y = 0; y < C; y++) for (let x = 0; x < C; x++) if (gray[(cy * C + y) * W + cx * C + x] <= th.dark) d++;
      dark[cy * cols + cx] = d >= th.cellDark * C * C ? 1 : 0;
    }
  }
  const seen = new Uint8Array(cols * rows);
  let cells = 0;
  for (let i = 0; i < dark.length; i++) {
    if (!dark[i] || seen[i]) continue;
    const stack = [i];
    seen[i] = 1;
    let n = 0;
    while (stack.length) {
      const j = stack.pop();
      n++;
      const x = j % cols;
      const y = (j - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        const k = ny * cols + nx;
        if (dark[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    if (n >= th.minBlock) cells += n;
  }
  return cells / (cols * rows);
}

/** rows: [{ cover }] one per frame, at `fps`. Returns { sec, longestSec, longestAt, coveredShare, clearShare, maxCover, frames }. */
export function coverVerdict(rows, fps, th = DEFAULT_QA.overlayCover) {
  const covered = rows.map((r) => r.cover >= th.coverShare);
  let best = 0;
  let bestAt = 0;
  let run = 0;
  covered.forEach((c, i) => {
    run = c ? run + 1 : 0;
    if (run > best) { best = run; bestAt = i - run + 1; }
  });
  const n = Math.max(1, rows.length);
  const share = covered.filter(Boolean).length / n;
  return { sec: rows.length / fps, longestSec: best / fps, longestAt: bestAt / fps, coveredShare: share, clearShare: 1 - share, maxCover: Math.max(0, ...rows.map((r) => r.cover)), frames: rows.length };
}

/** One warning for a shot whose cards hold or cover too much. v: { beat, sec, longestSec, longestAt, coveredShare, ... } */
export function checkCover(v, th = DEFAULT_QA.overlayCover) {
  if (!(v.sec >= th.minBeatSec)) return [];
  const long = v.longestSec > th.holdSec;
  const most = v.coveredShare > th.maxCoveredShare;
  if (!long && !most) return [];
  const why = [long ? `one card stretch covers over ${Math.round(th.coverShare * 100)}% of the frame for ${v.longestSec.toFixed(1)} s (from ${v.longestAt.toFixed(1)} s into the shot, limit ${th.holdSec} s)` : null, most ? `the view is covered ${Math.round(v.coveredShare * 100)}% of the shot (limit ${Math.round(th.maxCoveredShare * 100)}%)` : null].filter(Boolean).join('; ');
  return [{ beat: v.beat, rule: 'overlay-covers-footage', severity: 'warn', evidence: `${why}: viewers should follow by camera moves, push-ins, short labels, highlights and the voice, not by reading cards. Make the cards short labels or take them off the footage` }];
}

/** Cover rows of a video (or the stretch from..to, in seconds) read at th.fps: { ...coverVerdict, rows }. */
export function videoCover(file, th = DEFAULT_QA.overlayCover, { from = null, to = null } = {}) {
  const { w: W, h: H, fps } = th;
  const args = ['-v', 'error'];
  if (from != null) args.push('-ss', String(from));
  if (to != null && from != null) args.push('-t', String(Math.max(0.1, to - from)));
  args.push('-i', file, '-vf', `fps=${fps},scale=${W}:${H}:flags=area,format=gray`, '-f', 'rawvideo', '-');
  const r = spawnSync('ffmpeg', args, { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`overlay-covers-footage: ffmpeg could not read ${file}`);
  const n = Math.floor(r.stdout.length / (W * H));
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ t: i / fps, cover: coverShare(r.stdout.subarray(i * W * H, (i + 1) * W * H), W, H, th) });
  return { ...coverVerdict(rows, fps, th), rows };
}

/**
 * The flags of a preview: beats [{ n, start, end }] (designed beats), shotFor: Map of beat number to its motion shot.
 * Only a shot that carries footage is read. Returns [{ beat, rule, severity, evidence }].
 */
export function coverFlags(video, beats, shotFor, config = null) {
  const th = config?.qa?.overlayCover ?? DEFAULT_QA.overlayCover;
  const out = [];
  for (const b of beats) {
    if (!hasFootage(shotFor.get(b.n)) || !(b.end - b.start >= th.minBeatSec)) continue;
    const v = videoCover(video, th, { from: b.start, to: b.end });
    out.push(...checkCover({ ...v, beat: b.n }, th));
  }
  return out;
}
