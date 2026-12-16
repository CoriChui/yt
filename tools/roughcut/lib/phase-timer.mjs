// Times the phases of one step. lap(name) books the time since the last lap to that phase (a name used twice adds up).
// The timeline step uses it so timings.jsonl shows where its minutes go (probe, RIFE, captions, ...).
export function phaseTimer(now = () => Date.now()) {
  const t0 = now()
  let last = t0
  const phases = {}
  return {
    lap(name) {
      const t = now()
      phases[name] = +((phases[name] ?? 0) + (t - last) / 1000).toFixed(2)
      last = t
    },
    /** { phases: { name: seconds }, sec: seconds in all } */
    result() { return { phases: { ...phases }, sec: +((now() - t0) / 1000).toFixed(2) } },
  }
}

/** "timeline phases: probe 17.0 s, rife 180.2 s, ... (total 210.4 s)", the slowest first; null with no phases. */
export function phasesLine(r) {
  const e = Object.entries(r?.phases ?? {}).filter(([, v]) => typeof v === 'number' && v > 0).sort((a, b) => b[1] - a[1])
  if (!e.length) return null
  return `timeline phases: ${e.map(([k, v]) => `${k} ${v.toFixed(1)} s`).join(', ')} (total ${Number(r.sec ?? 0).toFixed(1)} s)`
}
