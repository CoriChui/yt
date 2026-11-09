// Guards for `yt cut qa` that read the cut list and the motion shot list, not pixels:
//   lateElement   a graphic's item still arriving in the last half second of its shot
//   sameGraphic   the same picture shown twice (identity, not a look-alike check on pixels)
//   loudnessSteps a jump in loudness between neighbouring beats
// Pure functions of made-up-able data. Thresholds come from config (qa.guards, loudness).

import { stable } from '../../motion/lib/cache.mjs';

const key = (v) => JSON.stringify(stable(v));
import { DEFAULT_QA } from './qa-config.mjs';

const g = (th) => ({ ...DEFAULT_QA.guards, ...th });

/** Every revealed item of a shot: [{ text, at, dur }]. An object with a numeric `at` anywhere in the props is one. */
function revealed(shot, th) {
  const items = [];
  const label = (o) => String(o.text ?? o.label ?? o.name ?? o.title ?? 'an item').slice(0, 40);
  const walk = (v) => {
    if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === 'object') {
      if (typeof v.at === 'number') items.push({ text: label(v), at: v.at, dur: typeof v.dur === 'number' ? v.dur : th.revealSec });
      for (const x of Object.values(v)) walk(x);
    }
  };
  walk(shot.props ?? {});
  // the Card scene: a line with no `at` comes in at the card start plus one step per line before it
  if (shot.composition === 'Card') {
    const step = typeof shot.props?.step === 'number' ? shot.props.step : th.cardStepSec;
    (shot.props?.lines ?? []).forEach((l, i) => {
      if (l && typeof l.at !== 'number') items.push({ text: label(l), at: th.cardStartSec + i * step, dur: th.revealSec });
    });
  }
  return items;
}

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
