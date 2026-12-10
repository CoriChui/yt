// Camera moves in designed motion shots, read from the motion data (no pixels). Owner, 2026-12-10 (ai-vs-ai-rts, C41):
// "a lot of fast repeated push in and outs and camera jerks". Three warnings (qa.cameraMoves, provisional):
//   camera-reversal   a push-in followed by a push-out (or the reverse) within `reversalSec` (3 s) in one shot
//   camera-no-cause   a camera move or fly with no `cause` (what became what) on the move itself
//   camera-budget     a part (shot.part) with more than `maxFlies` flies or more than `maxPushIns` push-ins
// Where the moves are declared (the shapes the RA2 video uses):
//   props.cam     [{ t, s, tx, ty, dur?, ease?, cause? }] keyframes. A key with `dur` animates to the new scale and
//                 position; one without is a jump. A scale change of `minScale` (8%) or more is a push-in (up) or
//                 push-out (down); a shift of `minPanPx` or more at the same scale is a pan.
//   props.fly     [{ t, from, to, in, out, cause? }] fly between two places (counts as a fly)
//   props.events  items with k "push" ({ t, end, K, cause? }) are push-ins
// All times are shot-local seconds. The flag goes on the beat of the shot where the rule trips.
import { DEFAULT_QA } from './qa-config.mjs';

const has = (c) => typeof c === 'string' && c.trim().length > 0;

/** Every move a shot declares, in time order: [{ kind: 'in'|'out'|'pan'|'fly'|'push', t, path, cause, animated }]. */
export function cameraMoves(shot, defaults = {}, th = DEFAULT_QA.cameraMoves) {
  const props = { ...(defaults?.[shot?.composition] ?? {}), ...(shot?.props ?? {}) };
  const out = [];
  const all = Array.isArray(props.cam) ? props.cam : [];
  const keys = all.filter((k) => k && typeof k.t === 'number').sort((a, b) => a.t - b.t);
  const lnMin = Math.log(1 + th.minScale);
  let prev = { s: 1, tx: 0, ty: 0 };
  for (const k of keys) {
    const s = typeof k.s === 'number' ? k.s : prev.s;
    const tx = typeof k.tx === 'number' ? k.tx : prev.tx;
    const ty = typeof k.ty === 'number' ? k.ty : prev.ty;
    const ln = Math.log(s / prev.s);
    const pan = Math.hypot(tx - prev.tx, ty - prev.ty);
    const base = { t: k.t, path: `cam[${all.indexOf(k)}]`, cause: k.cause, animated: typeof k.dur === 'number' && k.dur > 0 };
    if (Math.abs(ln) >= lnMin) out.push({ ...base, kind: ln > 0 ? 'in' : 'out' });
    else if (pan >= th.minPanPx) out.push({ ...base, kind: 'pan' });
    prev = { s, tx, ty };
  }
  (Array.isArray(props.fly) ? props.fly : []).forEach((f, i) => {
    if (f && typeof f.t === 'number') out.push({ kind: 'fly', t: f.t, path: `fly[${i}]`, cause: f.cause, animated: true });
  });
  (Array.isArray(props.events) ? props.events : []).forEach((e, i) => {
    if (e && e.k === 'push' && typeof e.t === 'number') out.push({ kind: 'push', t: e.t, path: `events[${i}]`, cause: e.cause, animated: true });
  });
  return out.sort((a, b) => a.t - b.t);
}

const nameOf = (shot) => shot.name ?? shot.composition ?? 'shot';
const isIn = (m) => m.kind === 'in' || m.kind === 'push';

/**
 * items: [{ beat, shot }] (core/lib/beat-shots.mjs beatShotItems). defaults: the motion list's per-composition defaults.
 * th: qa.cameraMoves. Returns warnings: [{ beat, rule, severity, evidence }].
 */
export function checkCameraMoves(items, defaults = {}, th = DEFAULT_QA.cameraMoves) {
  const flags = [];
  const parts = new Map();
  for (const { beat, shot } of items) {
    const moves = cameraMoves(shot, defaults, th);
    const name = nameOf(shot);
    // a push-in then a push-out (or the reverse) close together: the picture breathes in and out
    const scaled = moves.filter((m) => m.kind === 'in' || m.kind === 'out' || m.kind === 'push');
    for (let i = 1; i < scaled.length; i++) {
      const a = scaled[i - 1];
      const b = scaled[i];
      if (isIn(a) === isIn(b) || b.t - a.t > th.reversalSec) continue;
      flags.push({ beat, rule: 'camera-reversal', severity: 'warn', evidence: `shot ${name}: ${isIn(a) ? 'push-in' : 'push-out'} at ${a.t} s then ${isIn(b) ? 'push-in' : 'push-out'} at ${b.t} s (${(b.t - a.t).toFixed(2)} s apart, limit ${th.reversalSec} s): the picture jerks back and forth. Hold one framing, or push once and stay` });
    }
    const bare = moves.filter((m) => !has(m.cause));
    if (bare.length) flags.push({ beat, rule: 'camera-no-cause', severity: 'warn', evidence: `shot ${name}: ${bare.length} camera move${bare.length > 1 ? 's' : ''} with no cause (${bare.slice(0, 4).map((m) => `${m.kind} at ${m.t} s`).join(', ')}${bare.length > 4 ? ', ...' : ''}). Give each move a "cause" (what became what), or drop it` });
    const key = shot.part ?? name;
    const p = parts.get(key) ?? { flies: 0, ins: 0, flagged: false, label: shot.part ? `part "${shot.part}"` : `shot ${name}` };
    p.flies += moves.filter((m) => m.kind === 'fly').length;
    p.ins += moves.filter((m) => isIn(m) && m.animated).length;
    if (!p.flagged && (p.flies > th.maxFlies || p.ins > th.maxPushIns)) {
      p.flagged = true;
      flags.push({ beat, rule: 'camera-budget', severity: 'warn', evidence: `${p.label} has ${p.flies} flies (at most ${th.maxFlies}) and ${p.ins} push-ins (at most ${th.maxPushIns}) by shot ${name}: too much camera for one part. Cut moves, or raise qa.cameraMoves in the channel config with a reason` });
    }
    parts.set(key, p);
  }
  return flags;
}
