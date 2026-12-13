// Two pixel checks on designed beats (type "graphic"), both warnings. Colours are measured against the frame's own edge colour,
// so a light card works as well as a dark one.
//   edge-text    ink (a pixel far from the edge colour) on the top, left or right edge: a line or an element is cut off there.
//                Thresholds: qa.edgeText. A picture that bleeds off the edge on purpose is a waiver.
//   empty-start  the card shows nothing but its background at every sample of its first moments, so the viewer sees an empty
//                frame. Thresholds: qa.emptyStart.
//   empty-end    the content has left and the card shows nothing but its background for more than qa.emptyEnd.maxSec at the end of
//                the beat, so the viewer sees an empty frame before the cut. Thresholds: qa.emptyEnd (provisional).
import { DEFAULT_QA } from './qa-config.mjs';
import { ffmpeg } from './ffpool.mjs';
import { fmtTimeline } from './timeline.mjs';

/** Timed words, not the audio tail. Motion shots count even when the beat has no graphic type. */
export function checkDesignedVoice(beats, lines, shotFor, fps) {
  const flags = [];
  for (const b of beats) {
    if (b.type !== 'graphic' && !shotFor.has(b.n)) continue;
    for (const line of lines) {
      // A run-on line can start on an earlier beat. Check the designed shot it is still spoken over.
      if (line.wordsFrom >= b.tlEnd || line.wordsTo <= b.tlStart) continue;
      if (line.wordsTo - b.tlEnd <= 1 / fps + 1e-6) continue;
      flags.push({ beat: b.n, rule: 'design-voice-end', severity: 'warn', t: b.end,
        evidence: `beat ${b.n}: designed shot ends at ${fmtTimeline(b.tlEnd)}, line ends at ${fmtTimeline(line.wordsTo)} (${(line.wordsTo - b.tlEnd).toFixed(2)} s later, line from beat ${line.beat}); hold the design through the last word` });
    }
  }
  return flags;
}

const luma = (rgb, i) => 0.299 * rgb[i] + 0.587 * rgb[i + 1] + 0.114 * rgb[i + 2];
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)] ?? 0;
};

/** One frame (a file, or a video at time t) as RGB bytes scaled to w x h, or null. */
export async function rgbFrame(input, { t = null, w, h }) {
  const seek = t === null ? [] : ['-ss', t.toFixed(3)];
  const r = await ffmpeg(['-v', 'error', ...seek, '-i', input, '-frames:v', '1', '-vf', `scale=${w}:${h}:flags=area`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: w * h * 3 + 1024 });
  return r.status === 0 && r.stdout.length === w * h * 3 ? r.stdout : null;
}

/** Share of ink pixels along the top, left and right edges (bands of th.band pixels) of an RGB frame. */
export function edgeInk(rgb, w, h, th = DEFAULT_QA.edgeText) {
  const top = [];
  const left = [];
  const right = [];
  for (let b = 0; b < th.band; b++) {
    for (let x = 0; x < w; x++) top.push(luma(rgb, (b * w + x) * 3));
    for (let y = 0; y < h; y++) {
      left.push(luma(rgb, (y * w + b) * 3));
      right.push(luma(rgb, (y * w + (w - 1 - b)) * 3));
    }
  }
  const bg = median([...top, ...left, ...right]);
  const share = (a) => a.filter((v) => Math.abs(v - bg) >= th.contrast).length / a.length;
  return { top: share(top), left: share(left), right: share(right) };
}

/** rows: [{ beat, samples: [{ at, top, left, right }] }]. One flag per beat, at the first sample over the limit. */
export function checkEdgeRows(rows, th = DEFAULT_QA.edgeText) {
  const flags = [];
  for (const r of rows) {
    const bad = r.samples.find((s) => s.top > th.limit || s.left > th.limit || s.right > th.limit);
    if (bad) flags.push({ beat: r.beat, rule: 'edge-text', severity: 'warn', t: bad.at, evidence: `something touches the picture's edge at ${bad.at} s (${Math.round(bad.top * 100)}% of the top edge, ${Math.round(bad.left * 100)}% left, ${Math.round(bad.right * 100)}% right): a line or an element is cut off there` });
  }
  return flags;
}

/** Share of an RGB frame that differs from the frame's own edge colour (the median of a one-pixel border) by th.contrast or more. */
export function contentShare(rgb, w, h, th = DEFAULT_QA.emptyStart) {
  const edge = [];
  for (let x = 0; x < w; x++) edge.push(luma(rgb, x * 3), luma(rgb, ((h - 1) * w + x) * 3));
  for (let y = 0; y < h; y++) edge.push(luma(rgb, y * w * 3), luma(rgb, (y * w + w - 1) * 3));
  const bg = median(edge);
  let n = 0;
  for (let i = 0; i < w * h; i++) if (Math.abs(luma(rgb, i * 3) - bg) >= th.contrast) n++;
  return n / (w * h);
}

/** rows: [{ beat, shares }]; shares are the content shares of the samples in qa.emptyStart.at. At least three samples are needed to say. */
export function checkEmptyStart(rows, th = DEFAULT_QA.emptyStart) {
  const sec = Math.max(...th.at);
  return rows
    .filter((r) => r.shares.length >= 3 && r.shares.every((x) => x < th.minShare))
    .map((r) => ({ beat: r.beat, rule: 'empty-start', severity: 'warn', evidence: `a designed card shows nothing but its background for its first ${sec} s: start its picture within ${(sec / 2).toFixed(1)} s` }));
}

/**
 * rows: [{ beat, shares }]; shares are the content shares of the frames at the end of the beat, the last moment first, one per
 * qa.emptyEnd.step seconds. The run of empty frames from the end is the empty tail; it is flagged when it is longer than maxSec.
 * At least three frames are needed to say.
 */
export function checkEmptyEnd(rows, th = DEFAULT_QA.emptyEnd) {
  const flags = [];
  for (const r of rows) {
    if (r.shares.length < 3) continue;
    let run = 0;
    while (run < r.shares.length && r.shares[run] < th.minShare) run++;
    const sec = +(run * th.step).toFixed(2);
    if (sec > th.maxSec) flags.push({ beat: r.beat, rule: 'empty-end', severity: 'warn', evidence: `a designed card shows nothing but its background for its last ${sec} s (limit ${th.maxSec} s): let its content stay to the end, or end the shot when the content leaves` });
  }
  return flags;
}
