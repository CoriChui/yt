// Loudness: parse ffmpeg's loudnorm JSON, judge it against a target, build the filters.

/** The JSON block loudnorm prints at the end of ffmpeg's stderr. Numbers come back as strings. */
export function parseLoudnorm(stderr) {
  const end = stderr.lastIndexOf('}');
  const start = stderr.lastIndexOf('{', end);
  if (start < 0 || end < 0) throw new Error('no loudnorm JSON in ffmpeg output');
  const j = JSON.parse(stderr.slice(start, end + 1));
  const num = (k) => {
    const v = Number(j[k]);
    if (!Number.isFinite(v)) throw new Error(`loudnorm: bad value for ${k}: ${j[k]}`);
    return v;
  };
  return { i: num('input_i'), tp: num('input_tp'), lra: num('input_lra'), thresh: num('input_thresh'), offset: num('target_offset') };
}

/** Pass/fail: integrated within the tolerance (1 LU) of the target, true peak at or under the ceiling. */
export function judge(m, target = -14, peak = -1, tolerance = 1) {
  const delta = m.i - target;
  const lufsOk = Math.abs(delta) <= tolerance;
  const peakOk = m.tp <= peak;
  return { lufsOk, peakOk, pass: lufsOk && peakOk, delta: Math.round(delta * 10) / 10 };
}

export function measureFilter(target = -14, peak = -1, lra = 11) {
  return `loudnorm=I=${target}:TP=${peak}:LRA=${lra}:print_format=json`;
}

/** Second pass: feeds the first measurement back in and applies one fixed gain (linear). */
// The fix aims `margin` dB under the true-peak ceiling: in linear mode loudnorm can land a little over its
// own TP target (seen: -0.95 dBTP for a -1 target), and the check judges the result against the ceiling.
// When that gain would push the peaks over the ceiling, loudnorm cannot stay linear and lands short of the
// target (seen: -15.3 LUFS for -14 on a take at -18.9 LUFS and -0.4 dBTP). A limiter runs first then, holding the
// sample peaks a further LIMIT_SLACK dB down so the true peaks still fit after the gain.
const LIMIT_SLACK = 1;
export function limitFor(m, target = -14, peak = -1, margin = 0.5) {
  const room = peak - margin - (target - m.i) - LIMIT_SLACK;
  if (m.tp + (target - m.i) <= peak - margin) return null;
  return Math.min(1, Math.max(0.0625, 10 ** (room / 20)));
}
export function fixFilter(m, target = -14, peak = -1, lra = 11, margin = 0.5) {
  const limit = limitFor(m, target, peak, margin);
  const pre = limit === null ? '' : `alimiter=limit=${limit.toFixed(4)}:level=0:attack=5:release=50,`;
  return `${pre}loudnorm=I=${target}:TP=${peak - margin}:LRA=${lra}:measured_I=${m.i}:measured_TP=${m.tp}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true:print_format=json`;
}

export function formatReport(m, v, target, peak) {
  return [
    `integrated  ${m.i.toFixed(1)} LUFS  (target ${target}, ${v.lufsOk ? 'ok' : `off by ${v.delta > 0 ? '+' : ''}${v.delta} LU`})`,
    `true peak   ${m.tp.toFixed(1)} dBTP  (ceiling ${peak}, ${v.peakOk ? 'ok' : 'over'})`,
    `range       ${m.lra.toFixed(1)} LU`,
    v.pass ? 'PASS' : 'FAIL',
  ].join('\n');
}
