// Is the subject in frame? A capture's aims-log.json says where the camera pointed from which game second; an event
// says where the subject was over a window. The camera box is in the map's diamond axes: u = rx - ry, v = rx + ry,
// half-widths halfU and halfV (the game's config says them, or --box). Pure functions; yt capture verify wraps them.

const num = (v) => typeof v === 'number' && Number.isFinite(v)
const YES = 0.8
const NO = 0.2

/** Events from a JSON-lines text: { id, t0, t1, rx, ry } or { id, t0, t1, track: [{ t, rx, ry }] }. */
export function parseEvents(text) {
  const out = []
  text.split('\n').forEach((raw, i) => {
    if (!raw.trim()) return
    let e
    try { e = JSON.parse(raw) } catch { throw new Error(`events line ${i + 1}: not JSON`) }
    const placed = (num(e.rx) && num(e.ry)) || (Array.isArray(e.track) && e.track.length && e.track.every((p) => [p.t, p.rx, p.ry].every(num)))
    if (!e.id || !num(e.t0) || !num(e.t1) || e.t1 < e.t0 || !placed) throw new Error(`events line ${i + 1}: needs id, t0, t1 (t1 not before t0) and rx, ry or a track`)
    out.push(e)
  })
  return out
}

/** The subject's tile at game second t: the fixed one, or the track interpolated (held at its ends). */
function where(e, t) {
  if (!e.track) return [e.rx, e.ry]
  const tr = [...e.track].sort((a, b) => a.t - b.t)
  if (t <= tr[0].t) return [tr[0].rx, tr[0].ry]
  for (let i = 1; i < tr.length; i++) {
    if (t <= tr[i].t) {
      const k = (t - tr[i - 1].t) / (tr[i].t - tr[i - 1].t || 1)
      return [tr[i - 1].rx + k * (tr[i].rx - tr[i - 1].rx), tr[i - 1].ry + k * (tr[i].ry - tr[i - 1].ry)]
    }
  }
  return [tr.at(-1).rx, tr.at(-1).ry]
}

/** Per event: inFrame yes|partial|no, the share of its window (sampled each half game second) the subject was inside the box. */
export function verifyMoments(log, events, box) {
  const aims = [...(log.aims ?? [])].filter((a) => num(a.estGame)).sort((a, b) => a.estGame - b.estGame)
  const from = aims[0]?.estGame ?? Infinity
  const to = log.endGame ?? Infinity
  return events.map((e) => {
    let n = 0
    let hit = 0
    let unfilmed = 0
    const step = 0.5
    for (let t = e.t0; t <= e.t1 + 1e-9; t += step) {
      n++
      if (t < from || t > to) { unfilmed++; continue }
      let cam = aims[0]
      for (const a of aims) if (a.estGame <= t) cam = a
      const [rx, ry] = where(e, t)
      if (Math.abs((rx - ry) - (cam.rx - cam.ry)) <= box.halfU && Math.abs((rx + ry) - (cam.rx + cam.ry)) <= box.halfV) hit++
    }
    const share = +(hit / n).toFixed(3)
    const inFrame = share >= YES ? 'yes' : share < NO ? 'no' : 'partial'
    const row = { id: e.id, t0: e.t0, t1: e.t1, inFrame, share }
    if (unfilmed === n) row.note = `not filmed: the capture covers game ${from} to ${to} s`
    else if (unfilmed) row.note = `${unfilmed} of ${n} samples are outside what was filmed (game ${from} to ${to} s)`
    return row
  })
}

export const summarize = (rows) => ({ yes: rows.filter((r) => r.inFrame === 'yes').length, partial: rows.filter((r) => r.inFrame === 'partial').length, no: rows.filter((r) => r.inFrame === 'no').length })
