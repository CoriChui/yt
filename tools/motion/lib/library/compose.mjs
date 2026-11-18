// The motion library's composer: pure functions, no imports, so the CLI (node) and the page (browser) run the same code.
// The same strip always gives the same text.
//
// A component, as the composer reads it (the shape of assets/motion-library/components/<id>.json):
//   { id, cat, name, desc, piece, numbers: [{ v, src, tag }], examples, preview, rule, ruleNote, goes: [id], clashes: { id: why }, house? }
// Categories: style, camera, lens, transition, animation, light-grade, type, sound.
//
// PREVIEW KINDS (for the page builder). Every component has preview: { kind, params }. The full list, with each kind's params,
// ranges and what to draw, is assets/motion-library/previews.json (served at GET api/previews). The kinds are:
//   swatch      flat colour blocks as a pattern (a style's palette)
//   pixels      a blocky sprite on a small grid, stepped, scaled up with no smoothing
//   boil        a hand-drawn outline redrawn a few ways in a loop
//   camera      a framed scene that pushes, pulls, pans, orbits, shakes and so on
//   focus       three depth layers, with focus held or racked between them
//   transition  frame A to frame B through a cut, dissolve, wipe, iris, dip and so on
//   enter       one box or a row of boxes arriving: fade, spring, stagger, steps, pulse, shake, draw
//   grade       a fixed picture with saturation, contrast, tint, grain, vignette and halation applied
//   type        a short word with weight, tracking and a reveal
//   sound       a waveform strip with cue markers, at a level under the voice
//
// compose({ components, target, lengthSec }) -> { summary, sections: [{ cat, text }], dropped: [{ id, why }], clashes: [{ a, b, why }], text }
// clashesOf(components) -> [{ a, b, why }]            a and b are component ids
// suggest(components, catalog, limit?) -> [{ id, because: [id], score }]

export const SECTION_ORDER = ['style', 'light-grade', 'type', 'camera', 'lens', 'animation', 'transition', 'sound']
export const CAT_LABEL = {
  style: 'Style', 'light-grade': 'Light and grade', type: 'Type', camera: 'Camera', lens: 'Lens',
  animation: 'Animation', transition: 'Transition', sound: 'Sound',
}
export const TARGETS = ['video', 'hyperframes', 'still']
export const TARGET_LABEL = { video: 'video model shot', hyperframes: 'HyperFrames scene', still: 'still picture' }
// a still has no time, so these pieces are left out of it
export const STILL_DROPS = ['camera', 'transition', 'animation', 'sound']
// two of these in one strip clash unless one lists the other under goes
const ONE_PER_SHOT = { camera: 'Two camera moves in one shot: pick one.', transition: 'Two transitions out of one shot: pick one.' }
// the categories whose first pick joins the one-line summary, in this order
const SUMMARY_ORDER = ['light-grade', 'camera', 'type', 'lens', 'animation', 'transition', 'sound']

const unique = (components) => {
  const seen = new Set()
  return (components ?? []).filter((c) => c && !seen.has(c.id) && seen.add(c.id))
}
const sentence = (s) => {
  const t = String(s).trim()
  return /[.!?]$/.test(t) ? t : `${t}.`
}
const lowerFirst = (s) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s)
const list = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
const hasAbout = (v) => /\b(about|around)\b/i.test(v)

/** The pairs in the strip that clash: [{ a, b, why }], in strip order. */
export function clashesOf(components) {
  const cs = unique(components)
  const out = []
  for (let i = 0; i < cs.length; i++) {
    for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j]
      const why = a.clashes?.[b.id] ?? b.clashes?.[a.id]
      if (why) out.push({ a: a.id, b: b.id, why })
      else if (a.cat === b.cat && ONE_PER_SHOT[a.cat] && !a.goes?.includes(b.id) && !b.goes?.includes(a.id)) {
        out.push({ a: a.id, b: b.id, why: ONE_PER_SHOT[a.cat] })
      }
    }
  }
  return out
}

/**
 * Up to `limit` catalog entries to add next. An entry scores one for each strip component that lists it under goes (or that it
 * lists), and a quarter for filling a category the strip has none of. Entries that clash with the strip, or add a second
 * camera move or transition, are left out. With an empty strip the channel's own defaults come first.
 */
export function suggest(components, catalog, limit = 6) {
  const cs = unique(components)
  const inStrip = new Set(cs.map((c) => c.id))
  const cats = new Set(cs.map((c) => c.cat))
  const rows = []
  ;(catalog ?? []).forEach((cand, order) => {
    if (inStrip.has(cand.id)) return
    if (ONE_PER_SHOT[cand.cat] && cats.has(cand.cat)) return
    if (clashesOf([...cs, cand]).some((x) => x.a === cand.id || x.b === cand.id)) return
    const because = cs.filter((c) => c.goes?.includes(cand.id) || cand.goes?.includes(c.id)).map((c) => c.id)
    let score = because.length + (cats.has(cand.cat) ? 0 : 0.25)
    if (cs.length === 0) score = cand.house ? 1 : 0
    if (because.length === 0 && cs.length > 0) return
    if (score <= 0) return
    rows.push({ id: cand.id, because, score, order })
  })
  rows.sort((x, y) => y.score - x.score || x.order - y.order)
  return rows.slice(0, limit).map(({ id, because, score }) => ({ id, because, score }))
}

function sectionText(comps) {
  const pieces = comps.map((c) => sentence(c.piece))
  const lower = pieces.join(' ').toLowerCase()
  // numbers the pieces already say stay out of the extra line, but an unverified one is always listed, so its "about" shows
  const extra = []
  for (const c of comps) {
    for (const n of c.numbers ?? []) {
      const unverified = n.tag === 'UNVERIFIED'
      if (!unverified && lower.includes(String(n.v).toLowerCase())) continue
      extra.push(unverified && !hasAbout(n.v) ? `about ${n.v}` : n.v)
    }
  }
  const uniqueExtra = [...new Set(extra)]
  return uniqueExtra.length ? `${pieces.join(' ')} Numbers: ${uniqueExtra.join('; ')}.` : pieces.join(' ')
}

function summaryOf(kept) {
  const styles = kept.filter((c) => c.cat === 'style').map((c) => lowerFirst(c.name))
  const others = []
  for (const cat of SUMMARY_ORDER) {
    const first = kept.find((c) => c.cat === cat)
    if (first) others.push(lowerFirst(first.name))
    if (others.length === 3) break
  }
  if (styles.length) {
    const head = `${styles[0][0].toUpperCase()}${styles[0].slice(1)}${styles.length > 1 ? ` and ${list(styles.slice(1))}` : ''} look`
    return others.length ? `${head} with ${list(others)}.` : `${head}.`
  }
  const all = others.length ? others : kept.map((c) => lowerFirst(c.name))
  return `A look built from ${list(all.slice(0, 3))}.`
}

/** The target line: the kind of output and, except for a still, how long it runs. */
function targetLine(target, lengthSec) {
  if (target === 'still') return 'Target: still picture. Camera, transition, animation and sound pieces are left out.'
  return `Target: ${TARGET_LABEL[target]}, ${lengthSec} s.`
}

export function compose({ components, target = 'video', lengthSec = 6 } = {}) {
  if (!TARGETS.includes(target)) throw new Error(`target must be one of ${TARGETS.join(', ')}`)
  if (!(typeof lengthSec === 'number' && lengthSec > 0 && Number.isFinite(lengthSec))) throw new Error('lengthSec must be a number above 0')
  const all = unique(components)
  if (all.length === 0) throw new Error('the strip is empty')
  const dropped = []
  const kept = []
  for (const c of all) {
    if (target === 'still' && STILL_DROPS.includes(c.cat)) dropped.push({ id: c.id, why: `a still has no ${CAT_LABEL[c.cat].toLowerCase()}` })
    else kept.push(c)
  }
  if (kept.length === 0) throw new Error('nothing is left for a still: add a style, light and grade, or type piece')
  const sections = SECTION_ORDER.map((cat) => ({ cat, comps: kept.filter((c) => c.cat === cat) }))
    .filter((s) => s.comps.length)
    .map((s) => ({ cat: s.cat, text: sectionText(s.comps) }))
  const clashes = clashesOf(kept)
  const summary = summaryOf(kept)
  const name = (id) => all.find((c) => c.id === id)?.name ?? id
  const lines = [`Look: ${summary}`, targetLine(target, lengthSec), '', ...sections.map((s) => `${CAT_LABEL[s.cat]}: ${s.text}`)]
  if (dropped.length) lines.push('', `Left out: ${dropped.map((d) => `${name(d.id)} (${d.why})`).join('; ')}.`)
  if (clashes.length) lines.push('', `Watch for: ${clashes.map((x) => `${name(x.a)} with ${name(x.b)}, ${lowerFirst(x.why)}`).join(' ')}`)
  return { summary, sections, dropped, clashes, text: lines.join('\n') }
}
