// Red X loss marks in designed motion shots, read from the motion data. Owner, 2026-12-10 (ai-vs-ai-rts, C34): "about 15
// red X loss marks piled over buildings". Two warnings (qa.lossMarks, provisional):
//   loss-mark-pile         more than `maxOnScreen` (3) X marks alive at once in one shot
//   loss-mark-on-building  an X whose box overlaps a standing building's box (needs the building boxes, below)
// Where the marks are declared (the shapes the RA2 video uses, props.events):
//   { k: 'ping', t, end, n: 0, p: [x, y], xAts: [t, ...], xd }   one X per time in xAts, alive from that time to `end`
//   { k: 'mping', loss: true, t, end }                           an X on the minimap, alive from t to `end`
//   { k: 'x' | 'loss', t, end, p }                               a plain X mark
// An X with no `end` lives `defaultLifeSec`. Building boxes (optional): props.buildings, [{ box: [x, y, w, h] } or
// { p: [cx, cy], w, h }], each with optional from/to (shot seconds) while it stands. An X box is `p` +- `xd` (22 px).
import { DEFAULT_QA } from './qa-config.mjs';

const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** Every X in a shot: [{ t, end, p, xd, path, mini }]. */
export function lossMarks(props, th = DEFAULT_QA.lossMarks) {
  const out = [];
  (Array.isArray(props?.events) ? props.events : []).forEach((e, i) => {
    if (!e || !num(e.t)) return;
    const life = (t) => (num(e.end) ? e.end : t + th.defaultLifeSec);
    const p = Array.isArray(e.p) && e.p.length === 2 && e.p.every(num) ? e.p : null;
    const xd = num(e.xd) ? e.xd : th.xHalfPx;
    if (e.k === 'ping' && Array.isArray(e.xAts)) for (const t of e.xAts.filter(num)) out.push({ t, end: life(t), p, xd, path: `events[${i}]`, mini: false });
    else if (e.k === 'mping' && e.loss) out.push({ t: e.t, end: life(e.t), p: null, xd, path: `events[${i}]`, mini: true });
    else if (e.k === 'x' || e.k === 'loss') out.push({ t: e.t, end: life(e.t), p, xd, path: `events[${i}]`, mini: false });
  });
  return out;
}

/** The most X marks alive at once: { count, at }. An X is alive on [t, end). */
export function peakOnScreen(marks) {
  let best = { count: 0, at: 0 };
  for (const m of marks) {
    const count = marks.filter((o) => o.t <= m.t + 1e-9 && o.end > m.t + 1e-9).length;
    if (count > best.count) best = { count, at: m.t };
  }
  return best;
}

function boxOf(b) {
  if (Array.isArray(b?.box) && b.box.length === 4 && b.box.every(num)) return b.box;
  if (Array.isArray(b?.p) && num(b.w) && num(b.h)) return [b.p[0] - b.w / 2, b.p[1] - b.h / 2, b.w, b.h];
  return null;
}

/** items: [{ beat, shot }]. th: qa.lossMarks. defaults: the motion list's per-composition defaults. */
export function checkLossMarks(items, defaults = {}, th = DEFAULT_QA.lossMarks) {
  const flags = [];
  for (const { beat, shot } of items) {
    const props = { ...(defaults?.[shot?.composition] ?? {}), ...(shot?.props ?? {}) };
    const marks = lossMarks(props, th);
    if (!marks.length) continue;
    const name = shot.name ?? shot.composition ?? 'shot';
    const peak = peakOnScreen(marks);
    if (peak.count > th.maxOnScreen) flags.push({ beat, rule: 'loss-mark-pile', severity: 'warn', evidence: `shot ${name}: ${peak.count} X loss marks are on screen at once at ${peak.at} s (at most ${th.maxOnScreen}), ${marks.length} in the shot. Show one X for a lone loss and one X with a count ("9 LOST") for a group` });
    const buildings = (Array.isArray(props.buildings) ? props.buildings : []).map((b) => ({ box: boxOf(b), from: num(b?.from) ? b.from : -Infinity, to: num(b?.to) ? b.to : Infinity })).filter((b) => b.box);
    const hits = [];
    for (const m of marks) {
      if (!m.p) continue;
      for (const b of buildings) {
        if (m.t < b.from || m.t >= b.to) continue;
        const [bx, by, bw, bh] = b.box;
        if (m.p[0] + m.xd > bx && m.p[0] - m.xd < bx + bw && m.p[1] + m.xd > by && m.p[1] - m.xd < by + bh) { hits.push(m); break; }
      }
    }
    if (hits.length) flags.push({ beat, rule: 'loss-mark-on-building', severity: 'warn', evidence: `shot ${name}: ${hits.length} X loss mark${hits.length > 1 ? 's' : ''} sit on a standing building (${hits.slice(0, 4).map((m) => `at ${m.t} s, ${m.p.map(Math.round).join(',')}`).join('; ')}). An X over a building reads as the building lost: put it on the ground where the unit died` });
  }
  return flags;
}
