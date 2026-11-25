// The QA thresholds and the frame size, read once from config/defaults.json. A check takes the
// settings it should use as an argument (the video's merged config, from loadConfig) and falls back
// to these, so the numbers live in one place and a test can call a check with no config.
import fs from 'node:fs';

import { captionSlot } from '../../motion/lib/short-style.mjs';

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
 * readSize. A landscape frame gets the same values. The designed-scene reference strips (look.refW/refH) stay as
 * they are here; qaForCut reshapes them for a portrait cut.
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

/**
 * The qa settings for a cut: qaForFrame, and on a portrait frame the caption zone is the kit's word slot (config
 * shorts.kit.wordSlot, under the spine when the Short shot has one: opts.spine; the kit's caption slot when it has a type column or counter: opts.typed) as { top, bottom } shares of the height,
 * and the reference strips are read at the portrait shape (refW/refH by readSize, refBlocks turned). A landscape cut gets
 * exactly qaForFrame. opts.zone ({ top, bottom } shares): the text block's band, which replaces the slot.
 */
export function qaForCut(config, frame, { spine = false, typed = false, zone = null } = {}) {
  const out = qaForFrame(config.qa, frame);
  if (!frame || frame.width >= frame.height) return out;
  // the text block's band (lib/qa-block.mjs blockZone) is where its words land, in place of the caption slot
  const slot = captionSlot(config.shorts.kit, { spine, typed });
  out.captionZone = { ...out.captionZone, ...(zone ?? { top: slot.y0 / frame.height, bottom: slot.y1 / frame.height }) };
  const L = config.qa.look;
  const s = readSize({ w: L.refW, h: L.refH }, frame);
  out.look = { ...L, refW: s.w, refH: s.h, refBlocks: [L.refBlocks[1], L.refBlocks[0]] };
  return out;
}

/**
 * Whether the OCR caption-zone check skips a Short beat: only when it has a type column and the zone is the word slot the
 * type shares (a kit with no captionSlot). With a caption slot the zone is clear of the type, so the beat is read. With the
 * text block (opts.block) every beat is read: the zone is the block's band and its own words are left out.
 */
export const skipsCaptionZone = (shortShot, kit, n, { block = false } = {}) => !block && !kit?.captionSlot && (shortShot?.props?.beats?.[n]?.type?.length ?? 0) > 0;

/** The plan pixels of a frame against the 4K plan they were tuned on: 0.5 on 1080x1920, 1 on 3840x2160. */
export const planScale = (frame) => Math.max(frame.width, frame.height) / 3840;

/** qa.plan with every *Px threshold times planScale(frame). */
export function scalePlan(plan, frame) {
  const k = planScale(frame);
  return Object.fromEntries(Object.entries(plan).map(([key, v]) => [key, /Px$/.test(key) && typeof v === 'number' ? v * k : v]));
}
