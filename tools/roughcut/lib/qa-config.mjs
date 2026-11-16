// The QA thresholds and the frame size, read once from config/defaults.json. A check takes the
// settings it should use as an argument (the video's merged config, from loadConfig) and falls back
// to these, so the numbers live in one place and a test can call a check with no config.
import fs from 'node:fs';

const defaults = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8'));

export const DEFAULT_QA = defaults.qa;
export const DEFAULT_MOTION = defaults.motion;
export const DEFAULT_FRAME = { width: defaults.timeline.width, height: defaults.timeline.height };

/**
 * The size to read a preview or render frame at, for a cut of this frame. A landscape frame reads at the
 * configured { w, h } exactly; a portrait frame keeps the configured long side and takes the cut's aspect
 * (480x270 becomes 270x480 on a 9:16 cut), so text is read upright, not squashed.
 */
export function readSize({ w, h }, frame) {
  if (!frame || frame.width >= frame.height) return { w, h };
  const long = Math.max(w, h);
  return { w: Math.round((long * frame.width) / frame.height / 2) * 2, h: long };
}

// the qa settings whose read size follows the cut's aspect: [key, width field, height field]
const READ_SIZES = [['edgeText', 'w', 'h'], ['emptyStart', 'w', 'h'], ['emptyEnd', 'w', 'h'], ['height', 'w', 'h'], ['backdrop', 'w', 'h'], ['underline', 'w', 'h'], ['sound', 'w', 'h'], ['inBeat', 'grayW', 'grayH'], ['marks', 'markW', 'markH']];

/**
 * The qa settings for a cut of this frame: a copy with every preview and render read size reshaped by
 * readSize. A landscape frame gets the same values. The designed-scene reference strips (look.refW/refH)
 * stay as they are: their portrait strips come later.
 */
export function qaForFrame(qa, frame) {
  const out = { ...qa };
  for (const [key, wk, hk] of READ_SIZES) {
    if (!qa[key]) continue;
    const s = readSize({ w: qa[key][wk], h: qa[key][hk] }, frame);
    out[key] = { ...qa[key], [wk]: s.w, [hk]: s.h };
  }
  return out;
}
