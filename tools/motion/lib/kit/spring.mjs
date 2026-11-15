// A spring from 0 to 1, as a damped oscillator stepped once a frame from rest: the curve the Remotion kit's springs
// draw (the Focus pop card), so both engines put a sprung picture on the same frame at the same place. Pure.
// Each step solves the oscillator exactly over one frame's time from the last position and speed (an under-damped
// spring), or with the critically damped solution when the damping is that high or more.

const DEFAULTS = { damping: 10, mass: 1, stiffness: 100 }

function step(x, v, dt, { damping: c, mass: m, stiffness: k }) {
  // x: distance still to go (1 at rest at the start), v: speed toward the end, dt in seconds
  const zeta = c / (2 * Math.sqrt(k * m))
  const w0 = Math.sqrt(k / m)
  const u0 = -v
  if (zeta < 1) {
    const w1 = w0 * Math.sqrt(1 - zeta ** 2)
    const env = Math.exp(-zeta * w0 * dt)
    const sin = Math.sin(w1 * dt)
    const cos = Math.cos(w1 * dt)
    const left = env * (sin * ((u0 + zeta * w0 * x) / w1) + x * cos)
    const speed = zeta * w0 * left - env * (cos * (u0 + zeta * w0 * x) - w1 * x * sin)
    return [left, speed]
  }
  const env = Math.exp(-w0 * dt)
  const left = env * (x + (u0 + w0 * x) * dt)
  const speed = env * (u0 * (dt * w0 - 1) + dt * x * w0 * w0)
  return [left, speed]
}

/**
 * Where a spring that starts at rest at 0 and settles at 1 is after `frame` frames (fractional allowed; before 0 it is 0)
 * at `fps`, for a config { damping, stiffness, mass } (missing keys take 10, 100 and 1).
 */
export function spring(frame, fps, config = {}) {
  const cfg = { damping: config.damping ?? DEFAULTS.damping, mass: config.mass ?? DEFAULTS.mass, stiffness: config.stiffness ?? DEFAULTS.stiffness }
  if (!(cfg.damping > 0)) throw new Error('a spring needs damping above 0')
  const end = Math.max(0, frame)
  let left = 1
  let speed = 0
  let last = 0
  const advance = now => {
    const dt = Math.min(now - last, 64) / 1000
    ;[left, speed] = step(left, speed, dt, cfg)
    last = now
  }
  for (let f = 0; f <= Math.floor(end); f++) advance((f / fps) * 1000)
  if (end % 1 > 0) advance((end / fps) * 1000)
  return 1 - left
}
