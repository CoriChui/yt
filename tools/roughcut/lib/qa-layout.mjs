// Layout rules from the data that draws the picture, not from pixels. Both are warnings and are off until config names
// what to look at.
//   card-row            a row of n cards of a scene listed in qa.cardRow.scenes is centred, uses most of the safe width and
//                       stays inside the margins. A scene is { cards: "<props key holding the cards>", cardWidth, gap } on the
//                       timeline canvas width. Margins and tolerances are shares of the canvas width.
//   real-footage-count  at most qa.realFootage.max beats play raw recordings of the sources in qa.realFootage.srcs, so the
//                       video stays designed; qa.realFootage.skipLabels (regular expressions) names beats that do not count
import { DEFAULT_QA } from './qa-config.mjs';
import fs from 'node:fs';
import { fmtTimeline } from './timeline.mjs';

/** Missing or stale measurements are visible, so an old render never silently passes the rule. */
export function designLayoutFlags(file, { beat, name, start = 0 }) {
  let report;
  try {
    report = JSON.parse(fs.readFileSync(`${file}.layout.json`, 'utf8'));
    const st = fs.statSync(file);
    if (report.source?.size !== st.size || report.source?.mtimeMs !== st.mtimeMs) throw new Error('layout measurement is stale');
    if (report.error) throw new Error(report.error);
    if (!Array.isArray(report.samples)) throw new Error('no measured boxes');
  } catch (e) {
    return [{ beat, rule: 'design-overflow', severity: 'warn', evidence: `${name}: layout not checked (${e.code === 'ENOENT' ? 'no layout measurement' : e.message}); render the shot again, then run yt motion check` }];
  }
  return checkDesignOverflow([{ beat, name, start, samples: report.samples }]);
}

/** Rendered scene layout boxes, in one coordinate system, from the layout measurement sidecar. */
export function checkDesignOverflow(items) {
  const flags = [];
  for (const { beat, name, start = 0, samples } of items) {
    const seen = new Set();
    for (const s of samples ?? []) {
      if (![s.box, s.bounds].every(b => Array.isArray(b) && b.length === 4 && b.every(Number.isFinite))) continue;
      const [x, y, w, h] = s.box, [bx, by, bw, bh] = s.bounds;
      const spill = Math.max(bx - x, by - y, x + w - bx - bw, y + h - by - bh);
      const key = `${s.what}:${s.container}`;
      if (spill <= 1 || seen.has(key)) continue;
      seen.add(key);
      flags.push({ beat, rule: 'design-overflow', severity: 'warn', t: start + s.t,
        evidence: `${name}: ${s.what} spills past ${s.container} by ${Math.round(spill)} px at ${fmtTimeline(start + s.t)}; fit it inside its box and the frame` });
    }
  }
  return flags;
}

/** The problems with a row of n cards on a canvas of width W: [string]. scene: { cardWidth, gap }. */
export function cardRowProblems(n, scene, W, th = DEFAULT_QA.cardRow) {
  const width = n * scene.cardWidth + (n - 1) * scene.gap;
  const left = Math.round((W - width) / 2);
  const margin = Math.round(W * th.safeMargin);
  const tol = Math.round(W * th.centreTol);
  const out = [];
  const offCentre = Math.abs(left - (W - (left + width)));
  if (offCentre > tol) out.push(`the card row is ${offCentre} px off centre (at most ${tol})`);
  const safe = W - 2 * margin;
  if (n >= th.minCards && width / safe < th.minShare) out.push(`the card row uses ${Math.round((width / safe) * 100)}% of the safe width (at least ${Math.round(th.minShare * 100)}%)`);
  if (left < margin) out.push(`the card row starts ${left} px from the edge (at least ${margin})`);
  return out;
}

/** items: [{ beat, shot }] (the motion shots with the beat each draws), W: the canvas width in px. */
export function checkCardRows(items, W, th = DEFAULT_QA.cardRow) {
  const flags = [];
  for (const { beat, shot } of items) {
    const scene = th.scenes?.[shot.composition];
    if (!scene) continue;
    const n = Array.isArray(shot.props?.[scene.cards]) ? shot.props[scene.cards].length : 0;
    for (const p of cardRowProblems(n, scene, W, th)) flags.push({ beat, rule: 'card-row', severity: 'warn', evidence: `${shot.name}: ${p}` });
  }
  return flags;
}

/** beats: [{ n, label, src, kind, type }]. The beats over the cap are flagged, the first max are not. */
export function checkRealFootage(beats, th = DEFAULT_QA.realFootage) {
  if (!th.srcs?.length) return [];
  const skip = (th.skipLabels ?? []).map((s) => new RegExp(s));
  const real = beats.filter((b) => b.kind === 'clip' && b.type === 'footage' && th.srcs.includes(b.src) && !skip.some((re) => re.test(b.label ?? '')));
  if (real.length <= th.max) return [];
  return real.slice(th.max).map((b) => ({ beat: b.n, rule: 'real-footage-count', severity: 'warn', evidence: `${real.length} beats play raw recordings of ${th.srcs.join(', ')} (${real.map((x) => x.n).join(', ')}): at most ${th.max}; design the others` }));
}
