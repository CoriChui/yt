// The path of the hand-drawn loop (parts.tsx): a superellipse a little outside a box, with a small wobble, as an SVG path and
// its exact length (a guessed length leaves a stray dash past the end of the dash pattern). Plain numbers so a test can check it.

/** { d, len }: a loop around the box x, y, w, h, `pad` outside it; `wob` is the wobble (0.012 is 1.2 percent), `start` where it starts (radians). */
export function loopPath(x, y, w, h, pad, wob, start) {
  const cx = x + w / 2
  const cy = y + h / 2
  const a = w / 2 + pad
  const b = h / 2 + pad
  const pts = []
  let len = 0
  let px = 0
  let py = 0
  const N = 90
  for (let i = 0; i <= N + 8; i++) {
    const th = start + (i / N) * Math.PI * 2
    const c = Math.cos(th)
    const s = Math.sin(th)
    const r = 1 + wob * Math.sin(th * 3 + start)
    const X = cx + a * r * Math.sign(c) * Math.abs(c) ** (1 / 3) // superellipse, n = 6
    const Y = cy + b * r * Math.sign(s) * Math.abs(s) ** (1 / 3)
    if (i) len += Math.hypot(X - px, Y - py)
    px = X
    py = Y
    pts.push(`${i ? 'L' : 'M'}${X.toFixed(1)} ${Y.toFixed(1)}`)
  }
  return { d: pts.join(' '), len: len + 2 }
}
