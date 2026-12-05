// Two-segment limbs with a real joint: the trace rig (yt trace). Its python twin is tools/trace/py/geom.py; keep the two in step
// (tools/trace/test/limb-parity.test.mjs holds them to the same numbers). Plain functions of numbers, for node and the page.
// Units: whatever the caller uses (the puppet canvas px here). y down.
//
// An arm: shoulder S, elbow E (the joint), wrist W. Each bone may bow a little (bu, bf: the sag at its middle as a fraction of
// its length, + to the left of the bone's direction). r is the bend style at the joint, 0..1: 0 a sharp corner (the round join
// of the ink line), 1 a full soft hose curve (the fillet eats the whole shorter bone). The path: upper bone, fillet, forearm,
// three quadratics, so the line passes the joint as a corner or a curve and stays one stroke (round cap and join).
const lerp = (a, b, u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const len = v => Math.hypot(v[0], v[1])
const qAt = (q, t) => { const a = lerp(q[0], q[1], t), b = lerp(q[1], q[2], t); return lerp(a, b, t) }
const qTan = (q, t) => { const a = sub(q[1], q[0]), b = sub(q[2], q[1]); return [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t] }
const bone = (A, B, bow) => { const d = sub(B, A), L = len(d) || 1, m = lerp(A, B, 0.5); return [A, [m[0] + d[1] / L * bow * L, m[1] - d[0] / L * bow * L], B] }

/** the arm's three quadratics [[P0, C, P1] x3] (the middle one is the joint's fillet; with r 0 it is a point) */
export function armCurves(S, E, W, r = 0, bu = 0, bf = 0) {
  const q1 = bone(S, E, bu), q2 = bone(E, W, bf), L1 = len(sub(E, S)), L2 = len(sub(W, E))
  const a = Math.max(0, Math.min(0.98, r)) * Math.min(L1, L2)
  if (a < 0.5) return [q1, [E, E, E], q2]
  const t1 = 1 - a / L1, t2 = a / L2, P1 = qAt(q1, t1), P2 = qAt(q2, t2), d1 = qTan(q1, t1), d2 = qTan(q2, t2)
  // the fillet's control: where the two tangents meet (falls back to the joint)
  const den = d1[0] * d2[1] - d1[1] * d2[0]; let K = E
  if (Math.abs(den) > 1e-6) { const w = sub(P2, P1), s = (w[0] * d2[1] - w[1] * d2[0]) / den, u = (w[0] * d1[1] - w[1] * d1[0]) / den; if (s > 0 && u < 0) K = [P1[0] + d1[0] * s, P1[1] + d1[1] * s] }
  return [[S, lerp(q1[0], q1[1], t1), P1], [P1, K, P2], [P2, lerp(q2[1], q2[2], t2), W]]
}
const f = v => (Math.round(v * 100) / 100).toString()
export function armD(S, E, W, r, bu, bf) {
  const [a, b, c] = armCurves(S, E, W, r, bu, bf)
  return `M${f(a[0][0])} ${f(a[0][1])}Q${f(a[1][0])} ${f(a[1][1])} ${f(a[2][0])} ${f(a[2][1])}Q${f(b[1][0])} ${f(b[1][1])} ${f(b[2][0])} ${f(b[2][1])}Q${f(c[1][0])} ${f(c[1][1])} ${f(c[2][0])} ${f(c[2][1])}`
}
/** the visible elbow: the fillet's middle (the joint itself when sharp) */
export function elbowApex(S, E, W, r, bu, bf) { return qAt(armCurves(S, E, W, r, bu, bf)[1], 0.5) }
/** the forearm's direction where it meets the glove (radians) */
export function wristDir(S, E, W, r, bu, bf) { const c = armCurves(S, E, W, r, bu, bf)[2], d = qTan(c, 1); return Math.atan2(d[1], d[0]) }
/** sample the arm as a polyline (n points per curve) */
export function armPoints(S, E, W, r, bu, bf, n = 24) {
  const out = []; for (const q of armCurves(S, E, W, r, bu, bf)) for (let i = 0; i <= n; i++) out.push(qAt(q, i / n)); return out
}
/** two-bone IK: the elbow for shoulder S, wrist W, bone lengths U, F, on `side` (+1 / -1: the elbow left / right of S->W) */
export function solveElbow(S, W, U, F, side) {
  const d0 = sub(W, S), D = len(d0) || 1, d = Math.max(Math.abs(U - F) + 0.5, Math.min(U + F - 0.5, D))
  const a = (U * U - F * F + d * d) / (2 * d), h = Math.sqrt(Math.max(0, U * U - a * a)), ux = d0[0] / D, uy = d0[1] / D
  return { E: [S[0] + a * ux + side * h * uy, S[1] + a * uy - side * h * ux], short: Math.max(0, D - (U + F)) }
}
/** which side of S->W the elbow E is on (+1 left in screen y-down terms as solveElbow uses) */
export function elbowSide(S, E, W) { const d = sub(W, S), e = sub(E, S); return (d[0] * e[1] - d[1] * e[0]) < 0 ? 1 : -1 }

// A foreshortened leg (thigh and shin pointing at the camera): a short line from the hip into an upright sole-on foot.
// The sole: a tapered superellipse, centre c, half widths at its top a1 and bottom a2, half height b, roundness n (2 an ellipse,
// higher squarer), turned rot degrees. The line ends inside the sole (its fill covers the end).
export function solePoints(c, a1, a2, b, n, rot, N = 64) {
  const k = Math.cos(rot * Math.PI / 180), s = Math.sin(rot * Math.PI / 180), out = []
  for (let i = 0; i < N; i++) {
    const th = (i / N) * 2 * Math.PI, ct = Math.cos(th), st = Math.sin(th)
    const y = b * Math.sign(st) * Math.pow(Math.abs(st), 2 / n), a = a1 + (a2 - a1) * (y / b + 1) / 2
    const x = a * Math.sign(ct) * Math.pow(Math.abs(ct), 2 / n)
    out.push([c[0] + x * k - y * s, c[1] + x * s + y * k])
  }
  return out
}
export function soleD(...args) { const p = solePoints(...args); return 'M' + p.map(q => `${f(q[0])} ${f(q[1])}`).join('L') + 'Z' }
