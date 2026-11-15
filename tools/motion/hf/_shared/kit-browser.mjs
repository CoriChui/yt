// The one browser script of the shared stage. kit.mjs writes plain HTML in node with every start time as a data-*
// attribute; schedule() turns those attributes into tweens on the page's paused GSAP timeline, with the numbers of the
// Remotion kit (lib/kit/tokens.mjs) and its curves (lib/kit/ease.mjs, passed to GSAP as plain functions). kit.mjs
// bundles this file into vendor/yt-kit.js (window.YtKit). It runs in node too, so the tests read what it schedules.
//
// The attributes it reads:
//   .w[data-at]          a word: fade, blur, tracking and rise from that time (the Remotion revealStyle)
//   [data-enter]         an entrance of a kind (tile, label, card, big, strip, layout) with data-at, data-dx, data-dy, data-scale
//   [data-fade-at]       opacity only, linear over text.opacitySec
//   [data-show-at]       visible from that time, a step (the page starts it hidden)
//   [data-dim-at]        opacity down to tokens.dim, linear over 0.3 s
//   [data-lit-at]        colour switch to the look variable in data-lit, on the first frame after that time
//   [data-tween]         a JSON list of { at, dur, ease, from, to } tweens or { at, set } sets (ease: an EASE name or `reveal`)
//   [data-frames]        a JSON list of [frame, props]: those properties are set from that frame on (half a frame early)
//   #grain               the grain tile, stepped every 2 frames
//   #design              the design box, which drifts only when the tokens give a drift rate (off by default)
import { EASE, cubicBezier } from '../../lib/kit/ease.mjs'
import { grainStep } from '../../lib/kit/timing.mjs'
import { driftRate } from '../../lib/kit/tokens.mjs'

/** The curve of each kind of entrance, by EASE name. */
export const KIND_EASE = Object.freeze({ tile: 'out', label: 'out', card: 'inOut', big: 'dolly', strip: 'slide', layout: 'fan' })
/** The tokens.dur key of each kind of entrance. */
export const KIND_DUR = Object.freeze({ tile: 'tile', label: 'label', card: 'card', big: 'dolly', strip: 'strip', layout: 'layout' })

/** the curves a data-tween may name: the kit's, and the Remotion scenes' common ease-out */
const EASES = Object.freeze({ ...EASE, reveal: cubicBezier(0.16, 1, 0.3, 1) })

const DIM_SEC = 0.3
const RISE_SEC = 0.3
// a colour switch lands on the first frame after its time, like the Remotion `lit > 0`
const AFTER = 1e-6

const all = (root, sel) => Array.from(root.querySelectorAll(sel))
const num = (v, d) => (v === undefined || v === '' ? d : Number(v))

function words(tl, root, tok) {
  const x = tok.text
  for (const el of all(root, '.w[data-at]')) {
    const s = num(el.dataset.at)
    const chars = Array.from(el.textContent ?? '').length
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: x.opacitySec, ease: EASE.linear }, s)
    if (x.blur > 0) tl.fromTo(el, { filter: `blur(${x.blur}px)` }, { filter: 'blur(0px)', duration: x.blurSec, ease: EASE.linear }, s)
    // the tracking closes up while the right margin gives the width back, so the line never shifts
    if (x.trackEm) tl.fromTo(el, { letterSpacing: `${x.trackEm}em`, marginRight: `${-x.trackEm * chars}em` }, { letterSpacing: '0em', marginRight: '0em', duration: x.trackSec, ease: EASE.out }, s)
    if (x.rise) tl.fromTo(el, { y: x.rise }, { y: 0, duration: RISE_SEC, ease: EASE.out }, s)
  }
}

function entrances(tl, root, tok) {
  for (const el of all(root, '[data-enter]')) {
    const kind = el.dataset.enter
    if (!(kind in KIND_EASE)) throw new Error(`data-enter "${kind}": one of ${Object.keys(KIND_EASE).join(', ')}`)
    const at = num(el.dataset.at)
    const fade = tok.fade[kind]
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: fade, ease: EASE.linear }, at)
    tl.fromTo(el, { x: num(el.dataset.dx, 0), y: num(el.dataset.dy, 30), scale: num(el.dataset.scale, 1) }, { x: 0, y: 0, scale: 1, duration: tok.dur[KIND_DUR[kind]], ease: EASE[KIND_EASE[kind]] }, at)
    // the soft blur clears 15 percent slower than the fade
    if (tok.soft[kind] > 0) tl.fromTo(el, { filter: `blur(${tok.soft[kind]}px)` }, { filter: 'blur(0px)', duration: fade * 1.15, ease: EASE.linear }, at)
  }
}

function marks(tl, root, tok) {
  for (const el of all(root, '[data-fade-at]')) tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: tok.text.opacitySec, ease: EASE.linear }, num(el.dataset.fadeAt))
  for (const el of all(root, '[data-show-at]')) tl.set(el, { opacity: 1 }, num(el.dataset.showAt))
  for (const el of all(root, '[data-dim-at]')) tl.fromTo(el, { opacity: 1 }, { opacity: tok.dim, duration: DIM_SEC, ease: EASE.linear }, num(el.dataset.dimAt))
  for (const el of all(root, '[data-lit-at]')) {
    const v = el.dataset.lit
    if (!/^--[a-z][\w-]*$/i.test(String(v))) throw new Error(`data-lit "${v}": a look variable like --h-quote`)
    tl.set(el, { color: `var(${v})` }, num(el.dataset.litAt) + AFTER)
  }
}

function listOf(el, key, what) {
  let list
  try { list = JSON.parse(el.dataset[key]) } catch { list = null }
  if (!Array.isArray(list)) throw new Error(`${what}: not a JSON list`)
  return list
}

function custom(tl, root, fps) {
  for (const el of all(root, '[data-tween]')) {
    for (const s of listOf(el, 'tween', 'data-tween')) {
      if (!Number.isFinite(s?.at)) throw new Error('data-tween needs at and dur (or at and set)')
      if (s.set) { tl.set(el, s.at <= 0 ? { ...s.set, immediateRender: true } : s.set, s.at); continue }
      if (!Number.isFinite(s.dur) || !s.from || !s.to) throw new Error('data-tween needs at and dur (and from and to)')
      const name = s.ease ?? 'linear'
      if (!(name in EASES)) throw new Error(`data-tween ease "${name}": one of ${Object.keys(EASES).join(', ')}`)
      tl.fromTo(el, s.from, { ...s.to, duration: s.dur, ease: EASES[name] }, s.at)
    }
  }
  // each listed frame sets its properties half a frame early, so a seek to the frame's own time always lands past it
  for (const el of all(root, '[data-frames]')) {
    // a set at time 0 draws at once: a fresh seek to 0 renders nothing, and frame 0 must already have its state
    for (const [f, props] of listOf(el, 'frames', 'data-frames')) {
      const at = Math.max(0, (f - 0.5) / fps)
      tl.set(el, at === 0 ? { ...props, immediateRender: true } : props, at)
    }
  }
}

function grain(tl, root, tok, fps, seconds) {
  if (!(tok.grain > 0)) return
  const frames = Math.round(seconds * fps)
  for (const el of all(root, '#grain')) {
    // half a frame early, so a seek to the frame's own time always lands past the step
    for (let f = 0; f < frames; f += 2) {
      const [gx, gy] = grainStep(f)
      tl.set(el, { backgroundPosition: `${gx}px ${gy}px` }, Math.max(0, (f - 0.5) / fps))
    }
  }
}

// the Remotion plain-hold drift: the box passes through its fitted scale in the middle of the shot
function drift(tl, root, tok, seconds) {
  const rate = driftRate(tok)
  if (!(rate > 0)) return
  for (const el of all(root, '#design')) {
    const s = num(el.dataset.s, 1)
    tl.fromTo(el, { scale: s * (1 - (rate * seconds) / 2) }, { scale: s * (1 + (rate * seconds) / 2), duration: seconds, ease: EASE.linear }, 0)
  }
}

// The tweens are planned first, then added. A GSAP fromTo draws its start values the moment it is made, so when two
// tweens touch one property of one element (an entrance fade, then a dim), the later one would overwrite the start
// state, and a seek back to the start would give another frame than a fresh seek there. Only the earliest tween of
// each property of an element draws on creation; every later one gets immediateRender: false and waits for its time.
function plan() {
  const list = []
  return {
    list,
    fromTo(target, from, to, at) { list.push({ m: 'fromTo', target, from, to, at }) },
    set(target, to, at) { list.push({ m: 'set', target, to, at }) },
  }
}

// A number, or a string with numbers in it ("blur(7px)", "0.06em"), `k` of the way from a to b.
function mix(a, b, k) {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * k
  if (typeof a !== 'string' || typeof b !== 'string') return k < 1 ? a : b
  const re = /-?\d*\.?\d+(?:e-?\d+)?/g
  const na = a.match(re)
  const nb = b.match(re)
  if (!na || !nb || na.length !== nb.length || a.replace(re, '#') !== b.replace(re, '#')) return k < 1 ? a : b
  let i = 0
  return a.replace(re, () => { const v = Number(na[i]) + (Number(nb[i]) - Number(na[i])) * k; i++; return String(Math.round(v * 1e6) / 1e6) })
}

/**
 * A start before 0 means the move is already under way at frame 0 (Remotion's ramps clamp the same way). GSAP would shift the
 * whole timeline for a child that starts before 0, so such a call is rewritten to start at 0: a set draws at once, a tween starts
 * from where it would be and runs the rest of its curve (a tween that is over by 0 becomes a set of its end values).
 */
function clampStart(c) {
  if (!(c.at < 0)) return c
  if (c.m === 'set') return { ...c, at: 0, to: { ...c.to, immediateRender: true } }
  const { duration, ease, immediateRender, ...end } = c.to
  const p0 = -c.at / duration
  if (p0 >= 1) return { m: 'set', target: c.target, to: { ...end, immediateRender: true }, at: 0 }
  const e0 = ease(p0)
  const from = Object.fromEntries(Object.keys(c.from).map(k => [k, mix(c.from[k], end[k], e0)]))
  // the rest of the curve, scaled to run from 0 to 1: ease'(u) = (E(p0 + u (1 - p0)) - E(p0)) / (1 - E(p0))
  const rest = e0 === 1 ? u => u : u => (ease(p0 + u * (1 - p0)) - e0) / (1 - e0)
  return { ...c, at: 0, from, to: { ...end, duration: duration + c.at, ease: rest } }
}

function add(tl, input) {
  const list = input.map(clampStart)
  const claimed = new Map()
  const late = new Set()
  const order = list.map((c, i) => [c, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1])
  for (const [c] of order) {
    const props = Object.keys(c.m === 'fromTo' ? c.from : c.to)
    const mine = claimed.get(c.target) ?? new Set()
    if (c.m === 'fromTo' && props.some(p => mine.has(p))) late.add(c)
    for (const p of props) mine.add(p)
    claimed.set(c.target, mine)
  }
  for (const c of list) {
    if (c.m === 'set') tl.set(c.target, c.to, c.at)
    else tl.fromTo(c.target, c.from, late.has(c) ? { ...c.to, immediateRender: false } : c.to, c.at)
  }
}

/** Adds every tween the page's attributes ask for to `tl`. `tokens` is the full token table (mergeTokens). */
export function schedule(tl, root, tokens, { fps, seconds }) {
  const p = plan()
  words(p, root, tokens)
  entrances(p, root, tokens)
  marks(p, root, tokens)
  custom(p, root, fps)
  drift(p, root, tokens, seconds)
  grain(p, root, tokens, fps, seconds)
  add(tl, p.list)
}

/**
 * Muted clips on canvases (canvas[data-clip]): each draws the frame PNG for the timeline's time on every seek, covering its
 * box, from data-start seconds (nothing before it, the last frame held after the last one). Browser only.
 */
function clips(root) {
  const list = Array.from(root.querySelectorAll('canvas[data-clip]'))
  if (!list.length) return
  const cache = new Map()
  const load = (dir, n) => {
    const key = `${dir}/${n}`
    if (cache.has(key)) return cache.get(key)
    const img = new Image()
    img.src = `${dir}/f${String(n).padStart(5, '0')}.png`
    const p = img.decode().then(() => img, () => { throw new Error(`the clip frame ${img.src} did not load`) })
    cache.set(key, p)
    if (cache.size > 16) cache.delete(cache.keys().next().value)
    return p
  }
  const draw = async (c, t) => {
    const d = c.dataset
    const g = c.getContext('2d')
    g.clearRect(0, 0, c.width, c.height)
    const n = Math.round((t - Number(d.start)) * Number(d.fps))
    if (n < 0) return
    const img = await load(d.dir, Math.min(n, Number(d.count) - 1))
    const k = Math.max(c.width / img.width, c.height / img.height)
    const w = img.width * k
    const h = img.height * k
    g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h)
  }
  let chain = Promise.resolve()
  window.addEventListener('hf-seek', e => {
    const t = e.detail.time
    const run = chain.then(() => Promise.all(list.map(c => draw(c, t))))
    chain = run.catch(() => {})
    e.detail.waitUntil(run)
  })
  window.__hf = window.__hf || {}
  window.__hf.buildReady = window.__hf.buildReady || {}
  window.__hf.buildReady.clips = Promise.all(list.map(c => draw(c, 0)))
}

if (typeof window !== 'undefined') window.YtKit = { schedule, clips }
