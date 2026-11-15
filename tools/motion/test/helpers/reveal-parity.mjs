// The reveal-parity probe (test only). It measures when each word of a real Remotion scene first shows, frame by frame, and
// reads when a HyperFrames page schedules the same word, so the HyperFrames ports can prove they reveal on the same frames.
// Remotion side: the scene's .tsx is bundled for node once a process, with `remotion` swapped for a stub that keeps the real
// package and takes the frame and the video config from a global, then server-rendered at every frame of the shot.
// HyperFrames side: the page's `.w[data-at]` words, the entrances and fades around them, and its `data-lit-at`, read the way
// the browser script schedules them. On both sides a word's opacity is its own times every parent's, and a frame past the
// end of the shot is null.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { tokensFromConfig } from '../../lib/kit/tokens.mjs'
import { loadConfig } from '../../../core/lib/project.mjs'

const MOTION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(path.join(MOTION, 'package.json'))
const COMPS = ['Card', 'Lines', 'Quote', 'Picture', 'Doodle', 'Deck', 'Notes', 'StandIn', 'Focus']
const PROBE = '__revealProbe'

/** A word is visible once its fade is past this share of full opacity. */
export const VISIBLE = 0.002

const framesOf = (seconds, fps) => {
  if (!(Number.isFinite(seconds) && seconds > 0)) throw new Error(`the probe needs the shot's seconds, got ${seconds}`)
  return Math.max(1, Math.round(seconds * fps))
}

/** The smallest whole frame `f >= 0` with `(f / fps - at) / fadeSec > VISIBLE`. */
export function firstVisibleFrame(at, fps, fadeSec) {
  if (![at, fps, fadeSec].every(Number.isFinite) || fps <= 0 || fadeSec <= 0) throw new Error(`firstVisibleFrame(${at}, ${fps}, ${fadeSec}): needs finite numbers, fps and fade above 0`)
  let f = Math.max(0, Math.floor((at + VISIBLE * fadeSec) * fps) - 1)
  while (!((f / fps - at) / fadeSec > VISIBLE)) f++
  return f
}

/** The smallest whole frame `f >= 0` with `f / fps > at`: a colour switch lands on the first frame after its time. */
function firstFrameAfter(at, fps) {
  if (!Number.isFinite(at)) throw new Error(`a lit time "${at}" is not a number`)
  let f = Math.max(0, Math.floor(at * fps) - 1)
  while (!(f / fps > at)) f++
  return f
}

let config
/** `props` as the renderer passes them: plus the config's token table and look, a 1920 x 1080 format at `fps`, and `seconds`. */
export function sceneProps(props, { fps = 30, seconds } = {}) {
  config ??= loadConfig(null).config
  return { ...props, tokens: tokensFromConfig(config.motion), theme: config.look.motion, format: { width: 1920, height: 1080, fps }, seconds }
}

const STUB = `export * from 'remotion'
const probe = () => globalThis.${PROBE}
export const useCurrentFrame = () => probe().frame
export const useVideoConfig = () => probe().config
// media in a server render: a plain tag, and a Sequence that says where it starts (its frame offset)
import { createElement as h } from 'react'
export const Img = ({ src, style }) => h('img', { src, style })
export const OffthreadVideo = ({ src, style }) => h('video', { src, style })
export const Sequence = ({ from, children }) => h('div', { 'data-seq-from': from }, children)
`
const ENTRY = `import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
${COMPS.map(c => `import { ${c} } from './src/${c}.tsx'`).join('\n')}
const COMPS = { ${COMPS.join(', ')} }
export const render = (comp, props) => renderToStaticMarkup(createElement(COMPS[comp], props))
`

let bundled
/** The three scenes bundled for node, once a process. The bundle is written to a temp folder, loaded, and removed. */
function scenes() {
  bundled ??= (async () => {
    const esbuild = require('esbuild')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-reveal-'))
    const drop = () => fs.rmSync(dir, { recursive: true, force: true })
    process.once('exit', drop)
    const swap = {
      name: 'remotion-probe',
      setup(b) {
        b.onResolve({ filter: /^remotion$/ }, a => (a.namespace === 'probe-stub' ? { path: require.resolve('remotion') } : { path: 'remotion', namespace: 'probe-stub' }))
        b.onLoad({ filter: /.*/, namespace: 'probe-stub' }, () => ({ contents: STUB, loader: 'js', resolveDir: MOTION }))
      },
    }
    const out = path.join(dir, 'scenes.cjs')
    try {
      await esbuild.build({
        stdin: { contents: ENTRY, resolveDir: MOTION, sourcefile: 'reveal-probe-entry.mjs', loader: 'js' },
        bundle: true,
        platform: 'node',
        format: 'cjs',
        jsx: 'automatic',
        define: { 'process.env.NODE_ENV': '"production"' },
        outfile: out,
        logLevel: 'silent',
        plugins: [swap],
      })
      return require(out)
    } finally {
      drop()
    }
  })()
  return bundled
}

// ---- reading markup

const unescape = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  const k = e.toLowerCase()
  if (k[0] === '#') return String.fromCodePoint(k[1] === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10))
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[k]
})

const attrsOf = s => Object.fromEntries([...s.matchAll(/([\w-]+)="([^"]*)"/g)].map(m => [m[1], unescape(m[2])]))

function styleOf(css = '') {
  const out = {}
  for (const decl of css.split(';')) {
    const i = decl.indexOf(':')
    if (i > 0) out[decl.slice(0, i).trim().toLowerCase()] = decl.slice(i + 1).trim()
  }
  return out
}

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'])

/**
 * Every element of `html` as it closes, children before parents, with its tag, attributes, parent, how many child elements it
 * has and its own text. Attribute values are escaped in both markups, so a plain tag pattern is enough.
 */
function elements(html) {
  const out = []
  const root = { tag: '', attrs: {}, parent: null, kids: 0, text: '', seq: -1 }
  const stack = [root]
  let seq = 0
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g)) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) {
      if (top.tag !== m[1]) throw new Error(`the probe cannot read this markup: </${m[1]}> closes <${top.tag}>`)
      out.push(stack.pop())
    } else if (m[2] !== undefined) {
      top.kids++
      const el = { tag: m[2], attrs: attrsOf(m[3]), parent: top, kids: 0, text: '', seq: seq++ }
      if (/\/\s*$/.test(m[3]) || VOID.has(m[2].toLowerCase())) out.push(el)
      else stack.push(el)
    } else if (m[4] !== undefined) top.text += m[4]
  }
  if (stack.length > 1) throw new Error(`the probe cannot read this markup: <${stack[stack.length - 1].tag}> is never closed`)
  return out
}

const ancestors = el => {
  const out = []
  for (let p = el.parent; p && p.parent; p = p.parent) out.push(p)
  return out
}

const opacityOf = el => {
  const v = styleOf(el.attrs.style).opacity
  const o = v === undefined ? 1 : Number.parseFloat(v)
  return Number.isFinite(o) ? o : 1
}

/**
 * The words in one frame of Remotion markup, in page order: leaf `display:inline-block` spans, each with its opacity (its own
 * times every parent's) and whether it carries a colour of its own.
 */
export function markupWords(html) {
  const out = []
  for (const el of elements(html)) {
    if (el.tag !== 'span' || el.kids > 0) continue
    const st = styleOf(el.attrs.style)
    if (st.display !== 'inline-block') continue
    const opacity = ancestors(el).reduce((o, p) => o * opacityOf(p), opacityOf(el))
    out.push({ el, text: unescape(el.text), opacity, colour: st.color !== undefined && st.color !== '' })
  }
  // elements() lists children before parents, so leaves come in page order already; drop the element itself
  return out.map(({ el, ...w }) => w)
}

/**
 * Where each word of a frame sits among the last frame's words. A word inside an entrance that has not started is not in the
 * markup yet, so a frame holds the last stretch of the last frame's words, exactly; anything else stops the probe.
 */
export function lastStretch(words, ref, frame) {
  const from = ref.length - words.length
  if (from < 0 || words.some((w, i) => w.text !== ref[from + i].text)) {
    throw new Error(`frame ${frame}: its words [${words.map(w => JSON.stringify(w.text)).join(', ')}] are not the last ${words.length} of the last frame's [${ref.map(w => JSON.stringify(w.text)).join(', ')}]`)
  }
  return words.map((_, i) => from + i)
}

/**
 * Like lastStretch, for a scene whose words sit in several entrances (the StandIn's panes): any blocks of the last frame's words may
 * be missing. The frame's words are laid on the last frame's words with the fewest runs of missing ones, and where several ways
 * tie the earliest words are taken (a later pane is the one that has not come in yet). Throws when they cannot be laid at all.
 */
export function anyStretch(words, ref, frame) {
  const n = words.length
  const m = ref.length
  const memo = new Map()
  // best(i, j, gap): the fewest runs of skipped last-frame words that lay words[i..] on ref[j..], and the matched indexes (the earliest of the ties)
  const best = (i, j, gap) => {
    const key = `${i}:${j}:${gap}`
    if (memo.has(key)) return memo.get(key)
    let r
    if (i === n) r = { cost: j < m && !gap ? 1 : 0, idx: [] }
    else if (j === m) r = { cost: Infinity, idx: [] }
    else {
      const skip = best(i, j + 1, true)
      const skipCost = skip.cost + (gap ? 0 : 1)
      const take = words[i].text === ref[j].text ? best(i + 1, j + 1, false) : { cost: Infinity, idx: [] }
      r = take.cost <= skipCost ? { cost: take.cost, idx: [j, ...take.idx] } : { cost: skipCost, idx: skip.idx }
    }
    memo.set(key, r)
    return r
  }
  const r = best(0, 0, false)
  if (!Number.isFinite(r.cost)) {
    const list = ws => `[${ws.map(w => JSON.stringify(w.text)).join(', ')}]`
    throw new Error(`frame ${frame}: its words ${list(words)} are not among the last frame's ${list(ref)}`)
  }
  return r.idx
}

/**
 * When each word of a Remotion scene first shows: the first frame whose opacity (its own times its parents') is over VISIBLE,
 * null when it never shows inside the shot, in page order. `lit` is whether the word carries a colour of its own on the last
 * frame (the highlight); `litFrame` is the first frame any word carries one, or null.
 */
const rendered = new Map()
/** The static markup of a Remotion scene at every frame of the shot, as a list of strings (kept for the next call with the same arguments). */
export async function remotionFrames(comp, props, { fps = 30, seconds } = {}) {
  if (!COMPS.includes(comp)) throw new Error(`remotionFrames: "${comp}" is not one of ${COMPS.join(', ')}`)
  const total = framesOf(seconds, fps)
  const key = JSON.stringify([comp, props, fps, seconds])
  if (!rendered.has(key)) {
    const { render } = await scenes()
    const cfg = { width: props.format?.width ?? 1920, height: props.format?.height ?? 1080, fps, durationInFrames: total, id: comp, defaultProps: {}, props }
    const out = []
    try {
      for (let frame = 0; frame < total; frame++) {
        globalThis[PROBE] = { frame, config: cfg }
        out.push(render(comp, props))
      }
    } finally {
      delete globalThis[PROBE]
    }
    rendered.set(key, out)
  }
  return rendered.get(key)
}

export async function remotionReveals(comp, props, { fps = 30, seconds, blocks = false } = {}) {
  const total = framesOf(seconds, fps)
  const frames = (await remotionFrames(comp, props, { fps, seconds })).map(markupWords)
  const ref = frames[total - 1]
  const words = ref.map(w => ({ text: w.text, frame: null, lit: w.colour }))
  let litFrame = null
  frames.forEach((list, frame) => {
    const at = (blocks ? anyStretch : lastStretch)(list, ref, frame)
    list.forEach((w, i) => {
      if (words[at[i]].frame === null && w.opacity > VISIBLE) words[at[i]].frame = frame
      if (litFrame === null && w.colour) litFrame = frame
    })
  })
  return { words, litFrame }
}

const ramp = (t, at, dur) => Math.min(1, Math.max(0, (t - at) / dur))

/**
 * When a HyperFrames page shows each word, read from the times it schedules. Every `.w[data-at]` element in page order (its text
 * unescaped) fades over `tokens.text.opacitySec`; every parent `[data-enter]` fades over `tokens.fade[kind]`, a parent
 * `[data-fade-at]` over `tokens.text.opacitySec`, a parent `[data-show-at]` steps on at its time. A word shows on the first frame
 * where the product of those is over VISIBLE, or null past the end of the shot. The browser colours every `[data-lit-at]`
 * element on the first frame after its time, so a word is `lit` when it or a parent lights inside the shot, and `litFrame` is
 * the earliest such frame over the whole page, or null.
 */
export function hfReveals(html, { fps = 30, tokens, seconds } = {}) {
  const total = framesOf(seconds, fps)
  const fade = tokens.text.opacitySec
  const all = elements(html)
  const classes = el => (el.attrs.class ?? '').split(/\s+/)
  // the frame each element lights on inside the shot, or null
  const lightsOn = el => {
    if (el.attrs['data-lit-at'] === undefined) return null
    const f = firstFrameAfter(Number(el.attrs['data-lit-at']), fps)
    return f < total ? f : null
  }
  const litFrames = all.map(lightsOn).filter(f => f !== null)
  const litFrame = litFrames.length ? Math.min(...litFrames) : null
  const words = []
  for (const el of all) {
    if (el.attrs['data-at'] === undefined || !classes(el).includes('w')) continue
    if (el.kids > 0) throw new Error(`hfReveals: a .w word must hold only text: <${el.tag} class="${el.attrs.class}"> has child elements`)
    const at = Number(el.attrs['data-at'])
    // every opacity the word sits under, as a function of time, and the earliest frame each allows
    const parts = [t => ramp(t, at, fade)]
    let from = firstVisibleFrame(at, fps, fade)
    for (const p of ancestors(el)) {
      const a = p.attrs
      if (a['data-enter'] !== undefined) {
        const s = Number(a['data-at'])
        const d = tokens.fade[a['data-enter']]
        if (!(d > 0)) throw new Error(`hfReveals: data-enter "${a['data-enter']}" has no fade in the tokens`)
        parts.push(t => ramp(t, s, d))
        from = Math.max(from, firstVisibleFrame(s, fps, d))
      }
      if (a['data-fade-at'] !== undefined) {
        const s = Number(a['data-fade-at'])
        parts.push(t => ramp(t, s, fade))
        from = Math.max(from, firstVisibleFrame(s, fps, fade))
      }
      if (a['data-show-at'] !== undefined) {
        const s = Number(a['data-show-at'])
        parts.push(t => (t >= s ? 1 : 0))
      }
    }
    let frame = from
    while (frame < total && !(parts.reduce((o, f) => o * f(frame / fps), 1) > VISIBLE)) frame++
    const lit = [el, ...ancestors(el)].some(p => lightsOn(p) !== null)
    words.push({ text: unescape(el.text), frame: frame < total ? frame : null, lit })
  }
  return { words, litFrame }
}

/**
 * Fails unless the Remotion and HyperFrames reveals match: the same words in the same order, each on the same frame, the same
 * words lit, and the same `litFrame`. A null (never inside the shot) passes only when it is null on both sides. A Remotion side
 * where no word shows proves nothing, so it fails too.
 */
export function assertParity(remotion, hf, label) {
  if (!remotion.words.some(w => w.frame !== null)) assert.fail(`${label}: no word shows inside the shot on Remotion, so there is nothing to compare`)
  const out = []
  const shown = w => `"${w.text}"`
  if (remotion.words.length !== hf.words.length) out.push(`word count: Remotion ${remotion.words.length} [${remotion.words.map(shown).join(' ')}], HyperFrames ${hf.words.length} [${hf.words.map(shown).join(' ')}]`)
  else {
    remotion.words.forEach((r, i) => {
      const h = hf.words[i]
      if (r.text !== h.text) out.push(`word ${i}: Remotion ${shown(r)}, HyperFrames ${shown(h)}`)
      else if (r.frame !== h.frame) out.push(`word ${i} ${shown(r)}: Remotion frame ${r.frame}, HyperFrames frame ${h.frame}`)
      if (r.text === h.text && r.lit !== h.lit) out.push(`word ${i} ${shown(r)}: lit on Remotion ${r.lit}, on HyperFrames ${h.lit}`)
    })
  }
  if (remotion.litFrame !== hf.litFrame) out.push(`litFrame: Remotion ${remotion.litFrame}, HyperFrames ${hf.litFrame}`)
  if (out.length) assert.fail(`${label}: the reveals differ\n  ${out.join('\n  ')}`)
}
