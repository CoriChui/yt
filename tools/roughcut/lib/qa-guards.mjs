// Guards for `yt cut qa` that read the cut list and the motion shot list, not pixels:
//   lateElement   a graphic's item still arriving in the last half second of its shot
//   lateFootage   the same for footage, from the small gray frames the gate already reads
//   sameGraphic   the same picture shown twice (identity, not a look-alike check on pixels)
//   loudnessSteps a jump in loudness between neighbouring beats
// Pure functions of made-up-able data. Thresholds come from config (qa.guards, loudness).

import { stable } from '../../motion/lib/cache.mjs';
import { isHfShot } from '../../motion/lib/engine.mjs';
import { hfItemTimes } from '../../motion/lib/hf-times.mjs';

const key = (v) => JSON.stringify(stable(v));
import { DEFAULT_QA } from './qa-config.mjs';

const g = (th) => ({ ...DEFAULT_QA.guards, ...th });

/** Whether a shot is drawn by HyperFrames: a shot with no `engine` is, only an explicit "remotion" is not (motion/lib/engine.mjs). */
export const isHf = isHfShot;

/** Every revealed item of a shot: [{ text, at, dur, node }] (node: the props object it is). An object with a numeric `at` anywhere in the props is one. */
function revealed(shot, th) {
  const items = [];
  const label = (o) => String(o.text ?? o.label ?? o.name ?? o.title ?? 'an item').slice(0, 40);
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.at === 'number') items.push({ text: label(v), at: v.at, dur: typeof v.dur === 'number' ? v.dur : th.revealSec, node: v });
      for (const [k, x] of Object.entries(v)) if (!(hfShot && k === 'times')) walk(x);
    }
  };
  // the voice's word times ({ word, at }) are not items; a HyperFrames shot never counts them
  const hfShot = isHf(shot);
  walk(shot.props ?? {});
  // a HyperFrames shot: its scene's own schedule says when every line, card or sheet starts (the voice, the pushed card, the step)
  const hf = isHf(shot) ? hfItemTimes(shot.composition, { ...(shot.props ?? {}), ...(shot.times !== undefined ? { times: shot.times } : {}) }, shot.tokens) : null
  if (hf) {
    const nodes = hf.key ? shot.props[hf.key] : [];
    const mine = new Set(nodes);
    const kept = items.filter((it) => !mine.has(it.node));
    nodes.forEach((n, i) => {
      if (!n || typeof n !== 'object' || (shot.composition === 'Deck' && i === 0 && typeof n.at !== 'number') || hf.times[i] === undefined) return;
      kept.push({ text: shot.composition === 'Notes' ? `sheet ${i + 1}` : label(n), at: hf.times[i], dur: th.revealSec, node: n });
    });
    // words the voice places: a late word is late even when its line started in time
    for (const w of hf.words) kept.push({ text: String(w.text).slice(0, 40), at: w.at, dur: th.revealSec, node: {} });
    return kept;
  }
  // the Card and Lines scenes: a line with no `at` comes in at the scene start plus one step per line before it
  if (shot.composition === 'Card' || shot.composition === 'Lines') {
    const step = typeof shot.props?.step === 'number' ? shot.props.step : th.cardStepSec;
    (shot.props?.lines ?? []).forEach((l, i) => {
      if (l && typeof l.at !== 'number') items.push({ text: label(l), at: th.cardStartSec + i * step, dur: th.revealSec, node: l });
    });
  }
  // the Deck scene: a card with no `at` comes forward at 0.8 s plus one step per card before it (the first is there from the start);
  // the Notes scene: a sheet with no `at` lands at 0.2 s plus 0.8 s per sheet before it
  if (shot.composition === 'Deck') {
    const step = typeof shot.props?.step === 'number' ? shot.props.step : 1.6;
    (shot.props?.cards ?? []).forEach((c, i) => {
      if (i > 0 && c && typeof c.at !== 'number') items.push({ text: label(c), at: 0.8 + i * step, dur: th.revealSec, node: c });
    });
  }
  if (shot.composition === 'Notes') {
    (shot.props?.pages ?? []).forEach((p, i) => {
      if (p && typeof p.at !== 'number') items.push({ text: `sheet ${i + 1}`, at: 0.2 + i * 0.8, dur: th.revealSec, node: p });
    });
  }
  return items;
}

/** The revealed items of a shot with config qa.guards thresholds (missing ones default): [{ text, at, dur, node }]. */
export const revealedItems = (shot, th) => revealed(shot, g(th));

/**
 * Items of a motion shot that are still arriving in the last `lateElementSec` of its `seconds`: `at` plus the
 * reveal length is after seconds - lateElementSec. The viewer would see the picture finish as it ends.
 * shot: { name, composition, props }. Returns [{ rule: 'late-element', severity, evidence }].
 */
export function lateElement(shot, { seconds, th } = {}) {
  const t = g(th);
  if (!(seconds > 0)) return [];
  return revealed(shot, t)
    .filter((it) => it.at + it.dur > seconds - t.lateElementSec + 1e-6)
    .map((it) => ({ rule: 'late-element', severity: 'error', evidence: `"${it.text}" comes in at ${it.at.toFixed(1)} s and is fully there at ${(it.at + it.dur).toFixed(1)} s of a ${seconds.toFixed(1)} s shot: it must be on screen for the last ${t.lateElementSec} s` }));
}

const sharesChanged = (g, a, b, level) => {
  let c = 0;
  for (let i = 0; i < g.n; i++) if (Math.abs(g.buf[a * g.n + i] - g.buf[b * g.n + i]) > level) c++;
  return c / g.n;
};

/**
 * A new element in the last lateElementSec of a footage beat. g: the gate's small gray frames ({ buf, n,
 * count, fps }); start, end: the beat on the preview, in seconds. The picture must be calm (each frame
 * step under qa.inBeat.calmShare) for the same length before the tail; then a tail frame that differs
 * from the last calm one by qa.guards.lateFootageShare or more is a late element. Footage moving all
 * along is not judged. A warning: footage can't be retimed the way a graphic can.
 * Returns [{ rule: 'late-element', severity: 'warn', evidence, t (seconds on the preview) }].
 */
export function lateFootage(gray, { start, end, guards, inBeat } = {}) {
  const t = g(guards);
  const ib = { ...DEFAULT_QA.inBeat, ...inBeat };
  const fps = gray.fps;
  const tail = Math.round(t.lateElementSec * fps);
  const first = Math.ceil(start * fps);
  const last = Math.min(gray.count - 1, Math.ceil(end * fps - 1e-6) - 2); // clear of the cut to the next beat
  const tailFrom = Math.ceil((end - t.lateElementSec) * fps - 1e-6);
  const ref = tailFrom - 1;
  if (ref - tail < first + 1 || last <= tailFrom) return [];
  for (let k = ref - tail + 1; k <= ref; k++) if (sharesChanged(gray, k - 1, k, ib.changedLevel) > ib.calmShare) return [];
  for (let k = tailFrom; k <= last; k++) {
    const share = sharesChanged(gray, ref, k, ib.changedLevel);
    if (share < t.lateFootageShare) continue;
    const into = k / fps - start;
    return [{ rule: 'late-element', severity: 'warn', t: k / fps, evidence: `something new comes in at ${into.toFixed(1)} s of a ${(end - start).toFixed(1)} s beat (${(share * 100).toFixed(0)}% of the picture changes): end the beat before it comes in, or let it run on so it is on screen for the last ${t.lateElementSec} s` }];
  }
  return [];
}

// What makes two shots the same picture. The length is left out (the same card can run longer); the look
// and the frame are the same for every shot of a video.
function identity(b, shots) {
  if (b.kind !== 'clip') return null;
  const shot = shots.get(b.n);
  if (shot) {
    const { seconds, theme, format, ...props } = shot.props ?? {};
    return `shot:${key({ composition: shot.composition ?? 'Card', props })}`;
  }
  return `clip:${b.src}:${b.b?.inSec ?? b.inSec}:${key(b.fx ?? null)}`;
}

/**
 * The same picture twice, by identity: a motion shot's composition and props, or footage's src, in and fx.
 * Error on the later beat unless it carries `refrain`. beats: layout beats ({ n, label, kind, src, b, fx,
 * refrain }); shots: Map of beat number to the motion shot that draws it (see shotsByBeat in qa.mjs). Returns [{ beat, rule: 'same-graphic', severity, evidence }].
 */
export function sameGraphic(beats, shots) {
  const first = new Map();
  const out = [];
  for (const b of beats) {
    const id = identity(b, shots);
    if (!id) continue;
    if (first.has(id) && !b.refrain) {
      const a = first.get(id);
      out.push({ beat: b.n, rule: 'same-graphic', severity: 'error', evidence: `shows the same ${id.startsWith('shot:') ? 'graphic' : 'picture'} as beat ${a.n} (${a.label}); give the beat a different picture, or mark it "refrain" if the repeat is meant` });
    } else if (!first.has(id)) first.set(id, b);
  }
  return out;
}

/**
 * Steps in loudness between neighbouring beats. perBeatLufs: one LUFS value per beat, null for a beat with no
 * sound (no step is read across it). With maxStepLu null (the owner has not picked a limit yet) only the
 * largest step comes back, as one warning, so a long cut is not buried in notes; with a number every step
 * larger than it is an error and the rest are left out. Returns [{ beat (the later one), from, to, step, severity }].
 */
export function loudnessSteps(perBeatLufs, maxStepLu) {
  const out = [];
  for (let i = 1; i < perBeatLufs.length; i++) {
    const a = perBeatLufs[i - 1];
    const b = perBeatLufs[i];
    if (a === null || b === null || a === undefined || b === undefined) continue;
    const step = Math.round((b - a) * 100) / 100;
    if (Math.abs(step) < 0.1) continue;
    if (maxStepLu === null || maxStepLu === undefined) out.push({ beat: i + 1, from: a, to: b, step, severity: 'warn' });
    else if (Math.abs(step) > maxStepLu) out.push({ beat: i + 1, from: a, to: b, step, severity: 'error' });
  }
  if (maxStepLu === null || maxStepLu === undefined) return out.length ? [out.reduce((m, s) => (Math.abs(s.step) > Math.abs(m.step) ? s : m))] : [];
  return out;
}
