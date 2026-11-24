// Plan checks for `yt cut qa`: glitches that can be read straight off a focus shot's plan, with no
// pixels. A plan is the list of samples the planner wrote for one shot (see lib/focus.mjs):
//   { t, target, spots?, frame?, seen, cam: {s, tx, ty} | null, blur, hide }   in 3840x2160 frame pixels.
// The scene draws the camera as translate(tx, ty) scale(s) from the top left, so the frame point in
// the middle of the picture is ((W/2 - tx) / s, (H/2 - ty) / s).
//
// Every check takes (plan, opts) and returns flags: { rule, severity, t, evidence }, t in shot seconds.
// Pure functions; thresholds are the named constants below.

import { GLIDE_TARGET_IN, glideShows } from './focus.mjs';
import { DEFAULT_FRAME, DEFAULT_QA } from './qa-config.mjs';

// A sideways camera move this big (frame pixels, at the shot's own scale) is visible as a drift.
// qa.plan.sideWarnPx = 4
// ...and this big it is plainly a jump.
// qa.plan.sideErrorPx = 14
// A target counts as "didn't scroll" when it moved less than this fraction of its own height up or down.
// qa.plan.noScrollFrac = 0.5
// Two moves in opposite directions, each at least this big, are a reversal (the camera wobbling).
// qa.plan.reversalPx = 3
// A spotlight box jumping at least this far from both neighbours that agree with each other is a glitch.
// qa.plan.spotJumpPx = 60
// Neighbours agree when they are within this fraction of the jump.
// qa.plan.spotAgreeFrac = 0.5
// A spotlight that is lit for less than this many seconds in total is not worth the dimming.
// qa.plan.spotMinSec = 1
// The scale may change by this much between samples before it counts as a zoom wobble.
// qa.plan.scaleTol = 0.03
// Boxes that merge into one cover at least this share of their union ...
// qa.plan.unionCover = 0.6
// ... and the one box is at least this many percent taller than the tallest of them (a box that merely grows a little is not a morph).
// qa.plan.unionTaller = 60
// The spotlight takes this long to fade in (seconds), and a box counts as lit from this share of it.
// qa.plan.spotFade = 0.4
// qa.plan.slideLit = 0.25
// A lit box this far (frame pixels) from where it ends up is on the wrong line: lines are about 40 px apart.
// qa.plan.spotSlidePx = 60
// A lit run this short (in samples) between two lit runs is a flicker, not a real gap.
// qa.plan.flickerMaxSamples = 3
/**
 * Do several boxes become one tall box covering them (or the other way round)? Returns how much taller (percent) the
 * single box is than the tallest of the several, or 0 when it is not a merge. The single box must cover most of the
 * several boxes' union.
 */
export function unionMorph(a, b, th = DEFAULT_QA.plan) {
  const [many, one] = a.length > b.length ? [a, b] : [b, a];
  if (many.length < 2 || one.length !== 1) return 0;
  const u = { x0: Math.min(...many.map((r) => r.x)), y0: Math.min(...many.map((r) => r.y)), x1: Math.max(...many.map((r) => r.x + r.w)), y1: Math.max(...many.map((r) => r.y + r.h)) };
  const o = one[0];
  const ix = Math.max(0, Math.min(u.x1, o.x + o.w) - Math.max(u.x0, o.x));
  const iy = Math.max(0, Math.min(u.y1, o.y + o.h) - Math.max(u.y0, o.y));
  const cover = (ix * iy) / Math.max(1, (u.x1 - u.x0) * (u.y1 - u.y0));
  const tallest = Math.max(...many.map((r) => r.h));
  const grow = (o.h / tallest - 1) * 100;
  return cover >= th.unionCover && grow >= th.unionTaller ? grow : 0;
}

const viewX = (c, W) => (W / 2 - c.tx) / c.s;
const viewY = (c, H) => (H / 2 - c.ty) / c.s;
const mid = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const lit = (s) => (s.spots?.[0] ?? s.target) ?? null;
const r1 = (v) => Math.round(v * 10) / 10;

/** Median spacing between samples, seconds. */
export function stepOf(samples) {
  const d = [];
  for (let i = 1; i < samples.length; i++) d.push(samples[i].t - samples[i - 1].t);
  d.sort((a, b) => a - b);
  return d.length ? d[Math.floor(d.length / 2)] : 0.5;
}

/**
 * Sideways camera moves while the text did not scroll, and direction reversals. moves: the times of a portrait reframe's
 * planned follow moves (reframe.windows with move true); the pan into such a sample is the plan, not drift.
 */
export function checkCamera(samples, { th = DEFAULT_QA.plan, frame = DEFAULT_FRAME, moves = [] } = {}) {
  const out = [];
  let lastDx = 0;
  let lastDy = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (!a.cam || !b.cam || !a.target || !b.target) continue;
    if (moves.some((t) => Math.abs(t - b.t) < 1e-6)) continue;
    const dx = viewX(b.cam, frame.width) - viewX(a.cam, frame.width);
    const dy = viewY(b.cam, frame.height) - viewY(a.cam, frame.height);
    const scrolled = Math.abs(mid(b.target).y - mid(a.target).y) >= Math.max(1, a.target.h * th.noScrollFrac);
    if (Math.abs(dx) >= th.sideWarnPx && !scrolled) {
      out.push({
        rule: 'camera-drift',
        severity: Math.abs(dx) >= th.sideErrorPx ? 'error' : 'warn',
        t: b.t,
        evidence: `camera moved ${r1(dx)} px sideways between ${r1(a.t)} s and ${r1(b.t)} s while the text did not scroll`,
      });
    }
    if (Math.abs(dx) >= th.reversalPx && Math.abs(lastDx) >= th.reversalPx && Math.sign(dx) !== Math.sign(lastDx)) {
      out.push({ rule: 'camera-reversal', severity: 'warn', t: b.t, evidence: `camera went ${r1(lastDx)} px, then ${r1(dx)} px the other way (sideways)` });
    }
    if (Math.abs(dy) >= th.reversalPx && Math.abs(lastDy) >= th.reversalPx && Math.sign(dy) !== Math.sign(lastDy)) {
      out.push({ rule: 'camera-reversal', severity: 'warn', t: b.t, evidence: `camera went ${r1(lastDy)} px, then ${r1(dy)} px the other way (up and down)` });
    }
    if (Math.abs(dx) >= th.reversalPx) lastDx = dx;
    if (Math.abs(dy) >= th.reversalPx) lastDy = dy;
  }
  return out;
}

/** The scale changing inside one shot, or the camera switching on and off. */
export function checkScale(samples, { th = DEFAULT_QA.plan } = {}) {
  const out = [];
  const anyCam = samples.some((s) => s.cam);
  if (!anyCam) return out;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1];
    const b = samples[i];
    if (!!a.cam !== !!b.cam) out.push({ rule: 'camera-scale', severity: 'warn', t: b.t, evidence: `camera ${b.cam ? 'switched on' : 'switched off'} at ${r1(b.t)} s inside the shot` });
    else if (a.cam && Math.abs(a.cam.s - b.cam.s) > th.scaleTol) out.push({ rule: 'camera-scale', severity: 'warn', t: b.t, evidence: `zoom changed from x${a.cam.s.toFixed(2)} to x${b.cam.s.toFixed(2)} at ${r1(b.t)} s` });
  }
  return out;
}

/**
 * The spotlight: on-off-on flips, one-sample jumps, lit for too short a time, and the target never found.
 * opts: { spot: 'match'|'fail'|'ink'|undefined, targets: number (how many texts the cut asked for) }
 */
export function checkSpot(samples, { spot, targets = 0, th = DEFAULT_QA.plan } = {}) {
  const out = [];
  const step = stepOf(samples);
  const haveTarget = samples.some((s) => s.target);
  if (targets > 0 && !haveTarget) {
    out.push({ rule: 'target-missing', severity: 'error', t: 0, evidence: 'the planner found none of the target text in any sample' });
    return out;
  }
  if (targets > 0 && !samples.some((s) => s.seen)) {
    out.push({ rule: 'target-missing', severity: 'warn', t: 0, evidence: 'the target text is never really on screen (the plan only has where it will be)' });
  }
  if (!spot) return out;
  // on-off-on: a run of "not seen" no longer than qa.plan.flickerMaxSamples with seen samples on both sides
  const seen = samples.map((s) => !!(s.seen && s.target));
  let i = 0;
  while (i < seen.length) {
    if (seen[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < seen.length && !seen[j]) j++;
    if (i > 0 && j < seen.length && j - i <= th.flickerMaxSamples) {
      out.push({ rule: 'spot-flicker', severity: 'error', t: samples[i].t, evidence: `spotlight lit, off for ${j - i} sample(s) from ${r1(samples[i].t)} s, then lit again` });
    }
    i = j;
  }
  // the number of boxes changing while lit
  for (let k = 1; k < samples.length; k++) {
    const a = samples[k - 1];
    const b = samples[k];
    if (seen[k - 1] && seen[k] && (a.spots?.length ?? 1) !== (b.spots?.length ?? 1)) {
      const morph = unionMorph(a.spots ?? [a.target], b.spots ?? [b.target], th);
      out.push({
        rule: 'spot-boxes',
        // one target split into pieces (or pieces joined) is always a visible glitch; with several
        // targets a count change is only an error when the boxes merge into one tall box
        severity: morph || targets <= 1 ? 'error' : 'warn',
        t: b.t,
        evidence: `spotlight changes from ${a.spots?.length ?? 1} box(es) to ${b.spots?.length ?? 1} at ${r1(b.t)} s${morph ? `: the boxes merge into one box ${Math.round(morph)}% taller than the tallest of them` : ''}`,
      });
    }
  }
  // a scroll: the target jumps by more than half a line between samples. The text moves in one frame;
  // without a switch time the box glides there late and sits on the wrong lines for a moment
  for (let k = 1; k < samples.length; k++) {
    const a = samples[k - 1];
    const b = samples[k];
    if (seen[k - 1] && seen[k] && Math.abs(a.target.y - b.target.y) > 0.5 * a.target.h && b.switchAt === undefined) {
      out.push({ rule: 'spot-scroll-lag', severity: 'error', t: b.t, evidence: `the text scrolls before ${r1(b.t)} s but the spotlight has no switch time, so it glides over other lines` });
    }
  }
  // a box that leaves for one sample and comes back
  for (let k = 1; k < samples.length - 1; k++) {
    const a = lit(samples[k - 1]);
    const b = lit(samples[k]);
    const c = lit(samples[k + 1]);
    if (!a || !b || !c) continue;
    const d1 = Math.hypot(mid(b).x - mid(a).x, mid(b).y - mid(a).y);
    const d2 = Math.hypot(mid(c).x - mid(b).x, mid(c).y - mid(b).y);
    const dAC = Math.hypot(mid(c).x - mid(a).x, mid(c).y - mid(a).y);
    if (d1 >= th.spotJumpPx && d2 >= th.spotJumpPx && dAC <= Math.min(d1, d2) * th.spotAgreeFrac) {
      out.push({ rule: 'spot-jump', severity: 'error', t: samples[k].t, evidence: `spotlight box jumped ${Math.round(d1)} px away at ${r1(samples[k].t)} s and came back` });
    }
  }
  const litSec = seen.filter(Boolean).length * step;
  if (haveTarget && litSec < th.spotMinSec) out.push({ rule: 'spot-short', severity: 'warn', t: 0, evidence: `spotlight is lit for only ${r1(litSec)} s of the shot` });
  return out;
}

// The scene's easing (cubic bezier 0.16, 1, 0.3, 1), solved for y at x.
const bezier = (x1, y1, x2, y2) => (x) => {
  const ax = 3 * x1 - 3 * x2 + 1;
  const bx = 3 * x2 - 6 * x1;
  const cx = 3 * x1;
  const at = (a, b, c, t) => ((a * t + b) * t + c) * t;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const d = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(d) < 1e-6) break;
    t -= (at(ax, bx, cx, t) - x) / d;
  }
  t = Math.min(1, Math.max(0, t));
  return at(3 * y1 - 3 * y2 + 1, 3 * y2 - 6 * y1, 3 * y1, t);
};
const EASE_OUT = bezier(0.16, 1, 0.3, 1);
const ramp = (t, a, b) => EASE_OUT(Math.min(1, Math.max(0, (t - a) / (b - a))));
const mixV = (a, b, k) => a + (b - a) * k;

/** The lit box and how lit it is at shot time t, as the Focus scene works it out from the plan's samples. */
function litAt(samples, t, at, th) {
  let k = 0;
  while (k + 1 < samples.length && samples[k + 1].t <= t) k++;
  const cur = samples[k];
  const next = samples[k + 1] ?? cur;
  const m = next === cur ? 0 : ramp(t, next.t - 0.2, next.t);
  const a = (cur.spots ?? [cur.target])[0];
  const b = (next.spots ?? [next.target])[0];
  if (!a) return { box: null, sp: 0 };
  const box = b ? { x: mixV(a.x, b.x, m), y: mixV(a.y, b.y, m), w: mixV(a.w, b.w, m), h: mixV(a.h, b.h, m) } : a;
  const seen = (cur.seen ? 1 - m : 0) + (next.seen ? m : 0);
  const sameCount = !cur.spots || !next.spots || cur.spots.length === next.spots.length;
  const dip = sameCount ? 1 : Math.abs(1 - 2 * m);
  return { box, sp: ramp(t, at, at + th.spotFade) * seen * dip };
}

/**
 * The spotlight fading in while its box is still on its way from another line: the scene moves a box in the
 * last 0.2 s before the next sample, and lights it from spotAt on, so a box that changes line between two
 * samples right then is lit on the wrong text for a moment. opts: { spot, spotAt }.
 */
export function checkSpotSlide(samples, { spot, spotAt, th = DEFAULT_QA.plan } = {}) {
  if (!spot || !samples.length) return [];
  const at = spotAt ?? (samples.some((s) => s.cam) ? 0.3 + 0.7 * 0.6 : 0.3);
  const end = litAt(samples, at + th.spotFade, at, th);
  if (!end.box || end.sp < 0.5) return [];
  for (let t = at; t <= at + th.spotFade + 1e-9; t += 0.05) {
    const now = litAt(samples, t, at, th);
    if (!now.box || now.sp < th.slideLit) continue;
    const d = Math.hypot(now.box.x - end.box.x, now.box.y - end.box.y);
    if (d >= th.spotSlidePx) return [{ rule: 'spot-slide', severity: 'error', t: r1(t), evidence: `the spotlight is ${Math.round(now.sp * 100)}% lit at ${r1(t)} s while its box is still ${Math.round(d)} px from where it ends up (it slides over another line first)` }];
  }
  return [];
}

// A framed pane that fills less than this share of the view should be dimmed around at least this hard.
// qa.plan.panelSmallShare = 0.6
// qa.plan.panelMinDim = 0.85
/**
 * A small framed pane (under qa.plan.panelSmallShare of the view once the camera is on it) with only the base dim
 * around it: the rest of the screen stays readable and crowds it. The planner gives such a pane the strong dim
 * (`frameDim`), so this fires on plans made without it.
 */
export function checkPanel(samples, { th = DEFAULT_QA.plan, frame = DEFAULT_FRAME } = {}) {
  for (const s of samples) {
    if (!s.frame || !s.cam) continue;
    const share = (s.frame.w * s.frame.h * s.cam.s * s.cam.s) / (frame.width * frame.height);
    if (share < th.panelSmallShare && (s.frameDim ?? 0.7) < th.panelMinDim) {
      return [{ rule: 'small-panel', severity: 'warn', t: s.t, evidence: `the framed pane fills only ${Math.round(share * 100)}% of the view and the rest is dimmed to ${s.frameDim ?? 0.7} only: the screen around it crowds it` }];
    }
  }
  return [];
}

/**
 * A pane frame (everything outside the pane covered flat dark) that is in some samples of a shot and not in others.
 * A real pane stays put for the whole shot; one that comes and goes is a false pane the planner read off the picture,
 * and the part of the screen outside it is covered for a moment (the right half of the picture went flat dark).
 */
export function checkPaneFlicker(samples) {
  const have = samples.filter((s) => s.frame);
  if (!have.length || have.length === samples.length) return [];
  const odd = have.length <= samples.length - have.length ? have : samples.filter((s) => !s.frame);
  const t = odd[0].t;
  return [{ rule: 'pane-flicker', severity: 'error', t, evidence: `a pane frame covers the rest of the picture in ${have.length} of ${samples.length} samples of the shot (first at ${t} s): a pane stays for the whole shot, so this is a false one and part of the picture goes flat dark` }];
}

/**
 * A shot that glides in from the earlier shot's camera (camFrom) while that camera does not show its target: the
 * first frames pan across a part of the screen that is now empty or something else, dimmed around the new pane,
 * before the camera settles. The in-beat-jump check
 * skips a glide's first second, so only the plan can catch it.
 */
export function checkGlide(samples, camFrom, { frame = DEFAULT_FRAME } = {}) {
  if (!camFrom) return [];
  const s = samples.find((x) => x.cam);
  if (!s) return [];
  const share = glideShows(camFrom, s.target, frame.width, frame.height);
  if (share >= GLIDE_TARGET_IN) return [];
  return [{ rule: 'glide-off-target', severity: 'error', t: 0, evidence: `opens on the earlier shot's camera, which shows ${Math.round(share * 100)}% of this shot's target (needs ${Math.round(GLIDE_TARGET_IN * 100)}%): the first frames pan across the wrong part of the screen` }];
}

/**
 * The panel plans in a focus render's props: a stack render holds one plan per panel ({ top, bottom, rule }, the Stack
 * scene's props), any other render's props are its plan. [{ panel: 'top' | 'bottom' | null, plan }]; a panel with no
 * samples is left out, so an empty list means there is no plan to read.
 */
export function planPanels(props) {
  if (Array.isArray(props?.samples)) return [{ panel: null, plan: props }];
  return ['top', 'bottom'].filter((k) => Array.isArray(props?.[k]?.samples)).map((k) => ({ panel: k, plan: props[k] }));
}

/** All plan checks for one shot. Sorted by time, then rule. opts.camFrom: the plan's glide start, if any. */
export function checkPlan(samples, opts = {}) {
  const flags = [...checkSpot(samples, opts), ...checkSpotSlide(samples, opts), ...checkCamera(samples, opts), ...checkScale(samples, opts), ...checkPanel(samples, opts), ...checkPaneFlicker(samples), ...checkGlide(samples, opts.camFrom, opts)];
  return flags.sort((a, b) => a.t - b.t || a.rule.localeCompare(b.rule));
}
