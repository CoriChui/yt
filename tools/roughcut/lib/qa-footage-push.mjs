// footage-push: a footage beat carries no slow push. fx.drift makes the Focus render scale the picture a few percent over
// the beat; at the next cut the scale snaps back, which reads as "the camera bounces back" between shots of one scene.
// Owner, 2026-12-14, ai-vs-ai-rts C295: "slow zoom-ins on footage" (fx.drift 0.06 on 105 beats, set only to force the
// sidebar crop; fx {} forces the same render with no push). Channel rule: no camera pushes or kicks on footage.
import { fmtTimeline } from './timeline.mjs';

/**
 * beats: [{ n, kind, footage, fx, start }]; footage is false for a designed shot. drift: config motion.drift (default 0),
 * the slow push a channel allows on holds. Returns [{ beat, rule, severity, evidence, t }].
 */
export function checkFootagePush(beats, { drift = 0 } = {}) {
  const cap = Number.isFinite(drift) && drift > 0 ? drift : 0;
  const out = [];
  for (const b of beats) {
    if (b.kind !== 'clip' || b.footage === false) continue;
    const d = Number(b.fx?.drift);
    if (!(d > cap + 1e-9)) continue;
    out.push({ beat: b.n, rule: 'footage-push', severity: 'error', t: b.start,
      evidence: `beat ${b.n}${Number.isFinite(b.start) ? ` (${fmtTimeline(b.start)})` : ''} has fx.drift ${d}, a slow push of ${(d * 100).toFixed(1)}% over the shot on footage (config allows ${cap}). The scale snaps back at the next cut and reads as a camera bounce. Use fx {} (the sidebar crop with no push), or waive it with the reason` });
  }
  return out;
}
