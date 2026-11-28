// Picture layers for the Dot scene (owner pick 2026-11-26): a plate behind Dot and props in front of it, as drawn by an
// image model, wobbling on Dot's own boil seed so the room and Dot read as one drawing. A layer may shake (the alarm
// clock) with ring marks around it, and carry a label that changes at set times (its digits). Pure: the page calls
// layersAt at each seek and drawLayers puts the result on the parts.
//
// layers: [{ image, x = 0, y = 0, width = 1920, front?, ink?, shake?: [{ at, seconds }], puff?: [{ at, seconds }], ring?: true | { x, y, width, height }, label?: { text, x, y, size,
//   changes?: [{ at, text }] } }]   x, y: the picture's top-left in the 1920 x 1080 design box; width: its drawn width (the
//   height follows the picture); front: drawn over the Dots; ink: thickens its lines by about this many design px (a
//   picture drawn much smaller than it was made); ring: ring marks while it shakes, around the picture or around the box given (the object inside it)
// Scenes 5 and 6 (2026-11-26): show: [{ at, until }] draws it only inside those windows (a TV channel); squash: [{ at,
//   seconds, amount, stay? }] presses it down from its bottom edge by amount (a share of its height) and springs back to
//   stay of that (a cushion sat on); keys: [{ at, x, y, width?, rot?, ease? }] moves it (its top-left and width, turned rot
//   degrees about its middle; ease 'linear' or eased in and out into that key), held at its own place before the first and
//   at the last after (flat: a share from above 0 to 1 that squashes it vertically on the screen after it is turned, so a
//   thing lying on a surface reads in perspective); clip: [[x, y], ...] cuts it to a polygon (the TV screen); reveal: { at, seconds, from, to } shows
//   only what lies left of an edge going from x from to x to (the chart line drawn left to right)

const isNum = v => typeof v === 'number' && Number.isFinite(v)
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')

/** What is wrong with a layer list, as sentences. */
export function layerProblems(layers) {
  if (layers === undefined) return []
  if (!Array.isArray(layers)) return ['layers must be a list of pictures ([{ image, x, y, width }])']
  const p = []
  layers.forEach((l, i) => {
    const at = `layers[${i}]`
    if (typeof l?.image !== 'string' || !l.image) { p.push(`${at}: needs image (a picture the shot carries)`); return }
    if (![l.x, l.y, l.width].every(v => v === undefined || isNum(v)) || (l.width !== undefined && l.width <= 0)) p.push(`${at}: x, y and width must be numbers (design px; width above 0)`)
    if (l.ink !== undefined && !(isNum(l.ink) && l.ink >= 0 && l.ink <= 4)) p.push(`${at}: ink must be a number from 0 to 4 (design px of extra line weight)`)
    if (l.front !== undefined && typeof l.front !== 'boolean') p.push(`${at}: front must be true or false`)
    const r = l.ring
    if (r !== undefined && typeof r !== 'boolean' && !(isNum(r?.x) && isNum(r?.y) && isNum(r?.width) && isNum(r?.height))) p.push(`${at}: ring is true, or the box { x, y, width, height } to ring around (the object inside the picture)`)
    if (l.shake !== undefined && !(Array.isArray(l.shake) && l.shake.every(s => isNum(s?.at) && isNum(s?.seconds) && s.seconds > 0))) p.push(`${at}: shake: each needs at and seconds ([{ at, seconds }])`)
    if (l.puff !== undefined && !(Array.isArray(l.puff) && l.puff.every(s => isNum(s?.at) && isNum(s?.seconds) && s.seconds > 0))) p.push(`${at}: puff: each needs at and seconds ([{ at, seconds }])`)
    if (l.show !== undefined && !(Array.isArray(l.show) && l.show.every(w => isNum(w?.at) && isNum(w?.until) && w.until > w.at))) p.push(`${at}: show: each needs at and until after it ([{ at, until }])`)
    if (l.squash !== undefined && !(Array.isArray(l.squash) && l.squash.every(q => isNum(q?.at) && isNum(q?.seconds) && q.seconds > 0.1 && isNum(q?.amount) && q.amount > 0 && q.amount < 1 && (q.stay === undefined || (isNum(q.stay) && q.stay >= 0 && q.stay <= 1)))))
      p.push(`${at}: squash: each needs at, seconds and an amount (a share of its height, under 1; stay from 0 to 1)`)
    if (l.keys !== undefined && !(Array.isArray(l.keys) && l.keys.length > 0 && l.keys.every(k => isNum(k?.at) && isNum(k?.x) && isNum(k?.y) && (k.width === undefined || (isNum(k.width) && k.width > 0)) && (k.rot === undefined || isNum(k.rot)) && (k.flat === undefined || (isNum(k.flat) && k.flat > 0 && k.flat <= 1)))))
      p.push(`${at}: keys: each needs at, x and y (and width above 0, rot in degrees, flat from above 0 to 1, if given)`)
    if (l.clip !== undefined && !(Array.isArray(l.clip) && l.clip.length >= 3 && l.clip.every(q => Array.isArray(q) && q.length === 2 && q.every(isNum)))) p.push(`${at}: clip: a polygon, at least 3 points [[x, y], ...] in design px`)
    const rv = l.reveal
    if (rv !== undefined && !(isNum(rv?.at) && isNum(rv?.seconds) && rv.seconds > 0 && isNum(rv?.from) && isNum(rv?.to))) p.push(`${at}: reveal needs at, seconds, from and to (design x of the edge)`)
    const b = l.label
    if (b !== undefined && !(typeof b?.text === 'string' && isNum(b.x) && isNum(b.y) && isNum(b.size) && b.size > 0)) p.push(`${at}: label needs text, x, y and size`)
    else if (b?.changes !== undefined && !(Array.isArray(b.changes) && b.changes.every(c => isNum(c?.at) && typeof c?.text === 'string'))) p.push(`${at}: label.changes: each needs at and text`)
  })
  return p
}

/** The filters every layer shares: the wobble (seeded by Dot's boil) and the labels' rough edge. */
export function layerDefs(wobble = 3.5) {
  return `<filter id="layer-boil" x="0" y="0" width="1920" height="1080" filterUnits="userSpaceOnUse"><feTurbulence id="layer-noise" type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="7"/><feDisplacementMap in="SourceGraphic" scale="${wobble}" xChannelSelector="R" yChannelSelector="G"/></filter>`
    + `<filter id="layer-rough" x="-5%" y="-20%" width="110%" height="140%"><feTurbulence id="layer-rough-noise" type="fractalNoise" baseFrequency="0.04" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="3" xChannelSelector="R" yChannelSelector="G"/></filter>`
}

// ring marks either side of a box and two ticks above it
const ringPath = (x, y, w, h) => {
  const l = x - 26, r = x + w + 26, m = y + h * 0.35, cx = x + w / 2
  return `M${l} ${m - 30} l-24 -10 l14 -10 l-26 -12 M${l + 6} ${m + 50} l-28 6 l16 10 l-26 8 `
    + `M${r} ${m - 30} l24 -12 l-12 -10 l26 -12 M${r - 6} ${m + 50} l28 4 l-14 12 l26 6 M${cx - 50} ${y - 6} l-6 -22 M${cx + 50} ${y - 6} l6 -22`
}

/** The markup of the layers `which` picks (by index in the full list). `sizes`: image -> { w, h } in pixels. */
export function layerMarkup(layers = [], sizes = {}, which = () => true) {
  return layers.map((l, i) => {
    if (!which(l, i)) return ''
    const x = l.x ?? 0, y = l.y ?? 0, w = l.width ?? 1920
    const s = sizes[l.image], h = s ? Math.round(w * s.h / s.w) : 1080
    const pic = `<image href="./${esc(l.image)}" x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="none" filter="url(#layer-boil)"/>`
    const ink = l.ink > 0 ? `<defs><filter id="layer-${i}-ink" x="-5%" y="-5%" width="110%" height="110%"><feMorphology operator="erode" radius="${l.ink}"/></filter></defs><g filter="url(#layer-${i}-ink)">${pic}</g>` : pic
    const b = l.label
    const label = b ? `<text id="layer-${i}-label" x="${b.x}" y="${b.y}" text-anchor="middle" font-family="Menlo, monospace" font-weight="bold" font-size="${b.size}" fill="var(--c-ink)" filter="url(#layer-rough)">${esc(b.text)}</text>` : ''
    const box = typeof l.ring === 'object' ? l.ring : { x, y, width: w, height: h }
    const ring = l.ring ? `<path id="layer-${i}-ring" d="${ringPath(box.x, box.y, box.width, box.height)}" fill="none" stroke="var(--c-ink)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" filter="url(#layer-rough)" visibility="hidden"/>` : ''
    let g = `<g id="layer-${i}">${ink}${label}${ring}</g>`
    // a wipe (reveal) and a polygon (clip) cut the layer outside its moving group, so they stay where they are
    if (l.reveal) g = `<clipPath id="layer-${i}-wipe" clipPathUnits="userSpaceOnUse"><rect id="layer-${i}-reveal" x="-4000" y="-4000" width="${4000 + l.reveal.from}" height="10000"/></clipPath><g clip-path="url(#layer-${i}-wipe)">${g}</g>`
    if (l.clip) g = `<clipPath id="layer-${i}-clip" clipPathUnits="userSpaceOnUse"><polygon points="${l.clip.map(q => q.join(',')).join(' ')}"/></clipPath><g clip-path="url(#layer-${i}-clip)">${g}</g>`
    return g
  }).join('')
}

const inside = (ws, t) => ws.some(w => t >= w.at - 1e-6 && t < w.until - 1e-6)
const smoothU = u => u * u * (3 - 2 * u)
const r4 = v => Math.round(v * 1e4) / 1e4
/** How far a squash presses at `t` (a share of the height): down over its first 0.1 s, springing back past its rest and
 *  settling on `stay` of the press by its end, held after. */
function squashAt(list, t) {
  let k = 0
  for (const q of list) {
    if (t < q.at - 1e-6) continue
    const e = t - q.at, stay = q.stay ?? 0
    if (e >= q.seconds) { k = q.amount * stay; continue }
    if (e < 0.1) { k = q.amount * (1 - (1 - e / 0.1) ** 3); continue }
    const v = (e - 0.1) / (q.seconds - 0.1)
    k = q.amount * (stay + (1 - stay) * (1 - v) * Math.cos(2.5 * Math.PI * v))
  }
  return k
}
/** Where a layer's keys put it at `t`: { x, y, width, rot }, or null at its own place (before the first key). */
function keyAt(l, t) {
  const keys = [...l.keys].sort((a, b) => a.at - b.at)
  if (t < keys[0].at - 1e-6) return null
  const w0 = l.width ?? 1920
  const full = keys.map(k => ({ x: k.x, y: k.y, width: k.width ?? w0, rot: k.rot ?? 0, flat: k.flat ?? 1, at: k.at, ease: k.ease }))
  let i = full.findIndex(k => k.at > t + 1e-6)
  if (i === -1) return full[full.length - 1]
  const a = full[i - 1], b = full[i]
  const u = (t - a.at) / (b.at - a.at), e = b.ease === 'linear' ? u : smoothU(u)
  const mix = (p, q) => p + (q - p) * e
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), width: mix(a.width, b.width), rot: mix(a.rot, b.rot), flat: mix(a.flat, b.flat) }
}

/** The layers at seek time `t` (stepped to `step` fps), wobbling on `seed`: per layer its shake transform, ring and
 *  label, whether it is shown, and its wipe's edge. `sizes` (image -> { w, h }) gives the heights a squash or keys need. */
export function layersAt(layers = [], t, seed, step = 12, sizes = {}) {
  const ts = Math.floor(t * step + 1e-6) / step
  const k = Math.floor(ts * step / 2 + 1e-6) % 2
  return {
    seed,
    layers: layers.map(l => {
      const shaking = (l.shake ?? []).some(s => ts >= s.at - 1e-6 && ts < s.at + s.seconds - 1e-6)
      const cx = (l.x ?? 0) + (l.width ?? 1920) / 2, top = l.y ?? 0
      // a puff swells the picture about its middle at the frame's bottom (a blanket runs off it) and settles: up 4%, back
      const puff = (l.puff ?? []).find(s => ts >= s.at - 1e-6 && ts < s.at + s.seconds - 1e-6)
      const swell = puff ? 1 + 0.04 * Math.sin(Math.PI * (ts - puff.at) / puff.seconds) : 1
      const transform = shaking ? (k ? `translate(3 -2) rotate(2 ${cx} ${top})` : `translate(-3 2) rotate(-2 ${cx} ${top})`)
        : swell > 1 ? `translate(${cx} 1080) scale(${swell.toFixed(4)} ${swell.toFixed(4)}) translate(${-cx} -1080)` : ''
      let label = l.label?.text
      for (const c of [...(l.label?.changes ?? [])].sort((a, b) => a.at - b.at)) if (ts >= c.at - 1e-6) label = c.text
      const w = l.width ?? 1920, s = sizes[l.image], h = s ? w * s.h / s.w : w
      const parts = []
      const key = l.keys ? keyAt(l, ts) : null
      if (key) {
        const cx = (l.x ?? 0) + w / 2, cy = top + h / 2, k = key.width / w
        parts.push(`translate(${r4(key.x + key.width / 2)} ${r4(key.y + h * k / 2)})${key.flat !== 1 ? ` scale(1 ${r4(key.flat)})` : ''} rotate(${r4(key.rot)}) scale(${r4(k)}) translate(${r4(-cx)} ${r4(-cy)})`)
      }
      const press = l.squash ? squashAt(l.squash, ts) : 0
      if (press) { const bottom = r4(top + h); parts.push(`translate(0 ${bottom}) scale(1 ${r4(1 - press)}) translate(0 ${-bottom})`) }
      if (transform) parts.push(transform)
      const rv = l.reveal, edge = rv ? r4(rv.from + (rv.to - rv.from) * Math.min(1, Math.max(0, (ts - rv.at) / rv.seconds))) : undefined
      return { transform: parts.join(' '), ring: shaking && !!l.ring, label, visible: l.show ? inside(l.show, ts) : true, ...(rv ? { reveal: edge } : {}) }
    }),
  }
}

/** Puts layersAt's result on the page. */
export function drawLayers(doc, state) {
  doc.getElementById('layer-noise')?.setAttribute('seed', String(state.seed))
  doc.getElementById('layer-rough-noise')?.setAttribute('seed', String(state.seed))
  state.layers.forEach((s, i) => {
    doc.getElementById(`layer-${i}`)?.setAttribute('transform', s.transform)
    doc.getElementById(`layer-${i}`)?.setAttribute('display', s.visible === false ? 'none' : 'inline')
    if (s.reveal !== undefined) doc.getElementById(`layer-${i}-reveal`)?.setAttribute('width', String(4000 + s.reveal))
    doc.getElementById(`layer-${i}-ring`)?.setAttribute('visibility', s.ring ? 'visible' : 'hidden')
    const label = doc.getElementById(`layer-${i}-label`)
    if (label && s.label !== undefined) label.textContent = s.label
  })
}

/** How dark the room is at `t`: the amount of the last dim step at or before it (0 = lit, 1 = black). */
export function dimAt(dim, t) {
  let a = 0
  for (const d of [...(dim ?? [])].sort((x, y) => x.at - y.at)) if (t >= d.at - 1e-6) a = d.amount
  return a
}

const isFin = v => typeof v === 'number' && Number.isFinite(v)
/** What is wrong with a shot's strokes: timed lines in design px (a stream, drops), drawn behind the Dots or, front: true, over everything; fill, grow (about origin), move and fade make a puff cloud. */
export function strokeProblems(strokes) {
  if (strokes === undefined) return []
  if (!Array.isArray(strokes)) return ['strokes must be a list']
  return strokes.flatMap((s, i) => (typeof s?.d === 'string' && s.d && isFin(s.at) && isFin(s.until) && s.until > s.at ? [] : [`strokes[${i}]: needs d, at and until after at (a path in design px, shown from at to until)`])
    .concat(s?.width !== undefined && !(isFin(s.width) && s.width > 0) ? [`strokes[${i}]: width must be above 0`] : [])
    .concat(s?.front !== undefined && typeof s.front !== 'boolean' ? [`strokes[${i}]: front must be true or false (drawn over the front layers)`] : [])
    .concat(s?.move !== undefined && !(isFin(s.move?.x) && isFin(s.move?.y)) ? [`strokes[${i}]: move needs x and y (design px it drifts over its life)`] : [])
    .concat(s?.grow !== undefined && !(Array.isArray(s.grow) && s.grow.length === 2 && s.grow.every(v => isFin(v) && v > 0)) ? [`strokes[${i}]: grow must be [from, to] scales above 0`] : [])
    .concat(s?.grow !== undefined && !(isFin(s.origin?.x) && isFin(s.origin?.y)) ? [`strokes[${i}]: grow needs origin { x, y } (the point it grows from)`] : []))
}
/** The strokes' paths, behind the Dots, or with front true only those drawn over the front layers (ids keep their index). */
export const strokeMarkup = (strokes, front = false) => (strokes ?? []).map((s, i) => !!s.front !== front ? '' : `<path id="stroke-${i}" d="${s.d}" fill="${s.fill ?? 'none'}" stroke="${s.color ?? 'var(--c-ink)'}" stroke-width="${s.width ?? 4}" stroke-linecap="round"${s.fill ? ' stroke-linejoin="round"' : ''}${s.flow ? ' stroke-dasharray="14 8"' : ''} visibility="hidden"/>`).join('')
/** Each stroke at `t`: shown or not, and how far its dashes have flowed (they move on each step). */
export function strokesAt(strokes, t, step = 12) {
  return (strokes ?? []).map(s => {
    const visible = t >= s.at - 1e-6 && t < s.until - 1e-6
    // over its life (stepped, like Dot): it grows about its origin, drifts by move, and fades out (a puff cloud)
    const u = Math.min(1, Math.max(0, (Math.floor((t - s.at) * step + 1e-6) / step) / (s.until - s.at)))
    const r = v => Math.round(v * 1e4) / 1e4
    const e = 1 - (1 - u) ** 2   // eased out: a puff pops, then slows
    const k = s.grow ? r(s.grow[0] + (s.grow[1] - s.grow[0]) * e) : 1, mx = r((s.move?.x ?? 0) * e), my = r((s.move?.y ?? 0) * e)
    const o = s.origin ?? { x: 0, y: 0 }
    const transform = s.grow ? `translate(${r(o.x + mx)} ${r(o.y + my)}) scale(${k}) translate(${-o.x} ${-o.y})` : s.move ? `translate(${mx} ${my})` : ''
    return { visible, offset: visible && s.flow ? -((Math.floor((t - s.at) * step + 1e-6) * 6) % 22) : 0, transform, opacity: s.fade ? r(1 - u * u) : 1 }
  })
}
export function drawStrokes(doc, states) {
  states.forEach((s, i) => { const e = doc.getElementById(`stroke-${i}`); if (!e) return; e.setAttribute('visibility', s.visible ? 'visible' : 'hidden'); e.setAttribute('stroke-dashoffset', String(s.offset)); e.setAttribute('transform', s.transform ?? ''); e.setAttribute('opacity', String(s.opacity ?? 1)) })
}
