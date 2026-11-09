// Recording watchdog logic. Each sample is two fingerprints of the live scene's window: what macOS
// shows (screencapture of the window) and what OBS records (a screenshot of the OBS source). If the
// window changes while OBS keeps the same frame, the OBS capture has stalled.

import { extraFloating } from './session.mjs';

// Scenes come from config (recording.scenes). shot: 'region' = fingerprint the window by a screenshot
// of the screen area it covers. macOS screenshots of the window itself come back blank white for
// GPU-drawn windows like Chrome's (measured 2026-11-07), so they can't tell moving from frozen.

/** 'first' | 'live' | 'idle' | 'stalled'. A sample is { win, obs }; win is null if the window is gone. */
export function classify(prev, cur) {
  if (cur.win === null) return 'stalled';
  if (!prev) return 'first';
  if (cur.obs !== prev.obs) return 'live';
  if (cur.win === prev.win) return 'idle';
  return 'stalled';
}

/** Feeds samples in; says when to recreate the source (after `needed` stalled samples in a row). */
export function createWatch(needed = 2) {
  let prev = null;
  let stalls = 0;
  return {
    next(sample) {
      const state = classify(prev, sample);
      prev = sample;
      stalls = state === 'stalled' ? stalls + 1 : 0;
      if (stalls >= needed) {
        stalls = 0;
        prev = null;
        return { state, restart: true };
      }
      return { state, restart: false };
    },
    reset() {
      prev = null;
      stalls = 0;
    },
  };
}

/**
 * Recording speed: seconds of video OBS wrote per second of wall time since the last sample.
 * Under 0.95 means frames are being dropped (encoder or renderer overloaded).
 */
export function createSpeed(threshold = 0.95, needed = 2) {
  let prev = null;
  let slow = 0;
  return {
    next(durationMs, wallMs) {
      const p = prev;
      prev = { durationMs, wallMs };
      if (!p || wallMs <= p.wallMs) return { ratio: null, alert: false };
      const ratio = (durationMs - p.durationMs) / (wallMs - p.wallMs);
      slow = ratio < threshold ? slow + 1 : 0;
      const alert = slow === needed; // once per slow stretch
      return { ratio, alert };
    },
  };
}

/**
 * Render lag: OBS skips rendering frames when the machine is overloaded, and the recording then
 * repeats frames (stutter). Feed it OBS's cumulative renderSkippedFrames once per sample. It reports
 * when a burst starts (more than `threshold` skipped since the last sample) and when it ends.
 */
export function createLag(threshold = 30) {
  let prev = null;
  let burst = null; // { skipped }
  return {
    next(skippedTotal) {
      const p = prev;
      prev = skippedTotal;
      if (p === null || skippedTotal < p) return { event: null };
      const delta = skippedTotal - p;
      if (delta > threshold) {
        if (!burst) {
          burst = { skipped: delta };
          return { event: 'start', skipped: delta };
        }
        burst.skipped += delta;
        return { event: null };
      }
      if (burst) {
        const done = burst;
        burst = null;
        return { event: 'end', skipped: done.skipped };
      }
      return { event: null };
    },
  };
}

/**
 * Whether a floating pane of the owner's is on screen, for the watchdog's "floating pane on screen"
 * chapter. Panes named with `ignorePrefix` (a tool's own) don't count, the same as in preflight.
 */
export function ownerFloatingOnScreen(layout, { ignorePrefix = null } = {}) {
  return extraFloating(layout, { ignorePrefix }) > 0;
}

// Capture rate check. A capture stream can degrade over a long OBS session so that it still changes,
// but only every 2 to 3 s (2026-11-03/04 app-window footage). The stall check above calls that "live".
// So about once a minute the watchdog samples the live scene's source for a couple of seconds and
// counts distinct pictures, on the OBS side and on the macOS side of the same window.
export const RATE_WINDOW_MS = 3000; // how long one sample lasts
export const RATE_EVERY_MS = 60_000; // how often the watchdog takes one
export const RATE_MIN_OBS_PER_SEC = 5; // a moving window but fewer OBS pictures a second than this: choppy
// macOS window screenshots take about 0.7 s each (measured 2026-11-07), so the window side can't be
// counted per second. It only says whether the window is moving: it changed between at least this
// share of its consecutive screenshots.
export const RATE_WINDOW_MOVING = 0.6;
export const RATE_NEEDED = 2; // choppy samples in a row before the source is recreated

/** Number of times a list of fingerprints differs from the one before it. Nulls (window gone) are skipped. */
export function countChanges(prints) {
  let n = 0;
  let last = null;
  for (const p of prints) {
    if (p === null || p === undefined) continue;
    if (last !== null && p !== last) n++;
    last = p;
  }
  return n;
}

/**
 * From the fingerprints taken over `seconds`: OBS's distinct pictures a second, the window's (an
 * underestimate, see above), and `moving`, the share of the window's consecutive screenshots that
 * differ (null when there were fewer than 3 screenshots, too few to judge).
 */
export function pictureRates(winPrints, obsPrints, seconds) {
  const valid = winPrints.filter((p) => p !== null && p !== undefined);
  const changes = countChanges(valid);
  return { win: changes / seconds, obs: countChanges(obsPrints) / seconds, moving: valid.length >= 3 ? changes / (valid.length - 1) : null };
}

/**
 * 'choppy' | 'ok' | 'still'. Still means the window isn't moving (a mostly idle terminal) or there
 * were too few screenshots, so a low OBS rate says nothing.
 */
export function classifyRate({ obs, moving }, { minObsPerSec = RATE_MIN_OBS_PER_SEC, windowMoving = RATE_WINDOW_MOVING } = {}) {
  if (moving === null || moving === undefined || moving < windowMoving) return 'still';
  return obs < minObsPerSec ? 'choppy' : 'ok';
}

/** Feeds rate samples in; says when to recreate the source (after `needed` choppy samples in a row). */
export function createChoppy(needed = RATE_NEEDED, th = {}) {
  let choppy = 0;
  return {
    next(rates) {
      const state = classifyRate(rates, th);
      if (state === 'choppy') choppy++;
      else if (state === 'ok') choppy = 0; // a still window says nothing, so it leaves the count alone
      if (choppy >= needed) {
        choppy = 0;
        return { state, restart: true };
      }
      return { state, restart: false };
    },
    reset() {
      choppy = 0;
    },
  };
}
