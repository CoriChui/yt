// One line per moment for a helper agent: id, side, kind, text and the footage ranges, and none of the rest of the record.
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

function place(w) {
  const base = w.file ?? w.still ?? ''
  const range = typeof w.videoS === 'number' ? ` ${w.videoS}${typeof w.untilVideoS === 'number' ? `-${w.untilVideoS}` : ''}s` : ''
  const game = w.gameTime ? ` ${w.gameTime}` : ''
  return `${w.type}${base ? ` ${base}` : ''}${range}${game}`
}

/** ids: the moments to show, in that order; none means all. */
export function momentsDigest(moments, ids = null) {
  const byId = new Map(moments.map((m) => [m.id, m]))
  const list = ids ? ids.map((id) => byId.get(id) ?? id) : moments
  return list.map((m) => {
    if (typeof m === 'string') return `${m}: no such moment`
    const where = (m.where ?? []).map(place).join('; ')
    return `${m.id} ${m.side} ${m.kind} "${clip(String(m.text ?? '').replace(/\s+/g, ' '), 120)}" (${where ? clip(where, 240) : 'no footage'})`
  }).join('\n')
}
