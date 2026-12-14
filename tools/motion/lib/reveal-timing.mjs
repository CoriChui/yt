import { parseArgs } from 'node:util'

export const USAGE = 'usage: yt motion reveal-start <cue seconds> --duration <seconds> --reveal <fraction from 0 to 1>'

/** The reveal fraction is elapsed time through the transition, including any easing. */
export function revealStart(cue, duration, fraction) {
  if (!Number.isFinite(cue)) throw new Error('cue time must be finite')
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('reveal duration must be positive seconds')
  if (!Number.isFinite(fraction) || fraction < 0 || fraction > 1) throw new Error('reveal fraction must be from 0 to 1')
  return cue - duration * fraction
}

export function main(args) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { duration: { type: 'string' }, reveal: { type: 'string' }, help: { type: 'boolean' } },
  })
  if (values.help) {
    console.log(USAGE)
    return true
  }
  if (positionals.length !== 1 || !positionals[0].trim() || !values.duration?.trim() || !values.reveal?.trim()) throw new Error(USAGE)
  const start = revealStart(Number(positionals[0]), Number(values.duration), Number(values.reveal))
  if (start < -1e-9) throw new Error('the transition would start before time zero; use a later cue or a shorter transition')
  console.log(Math.max(start, 0).toFixed(6))
  return true
}
