// The reveal-parity probe (test only). It measures when each word of a real Remotion scene first shows, frame by frame, and
// reads when a HyperFrames page schedules the same word, so the HyperFrames ports can prove they reveal on the same frames.
// Remotion side: the scene's .tsx is bundled for node once a process, with `remotion` swapped for a stub that keeps the real
// package and takes the frame and the video config from a global, then server-rendered at every frame of the shot.
// HyperFrames side: the page's `.w[data-at]` words and its first `data-lit-at`, read the way the browser script schedules them.
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { tokensFromConfig } from '../../lib/kit/tokens.mjs'
import { loadConfig } from '../../../core/lib/project.mjs'

const MOTION = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const require = createRequire(path.join(MOTION, 'package.json'))
const COMPS = ['Card', 'Lines', 'Quote']
const PROBE = '__revealProbe'

/** A word is visible once its fade is past this share of full opacity. */
export const VISIBLE = 0.002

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

/** The words in one frame's markup, in page order: leaf `display:inline-block` spans, with their own opacity and whether they carry a colour. */
function wordsIn(html) {
  const out = []
  for (const m of html.matchAll(/<span\b([^>]*)>([^<]*)<\/span>/g)) {
    const st = styleOf(attrsOf(m[1]).style)
    if (st.display !== 'inline-block') continue
    const o = st.opacity === undefined ? 1 : Number.parseFloat(st.opacity)
    out.push({ text: unescape(m[2]), opacity: Number.isFinite(o) ? o : 1, colour: st.color !== undefined && st.color !== '' })
  }
  return out
}

/**
 * Where each word of `words` sits in `ref` (the last frame's words). A word inside an entrance that has not started is not in
 * the markup yet, so a frame may hold fewer words; they are matched from the end, so a missing word is always an earlier one.
 */
function align(words, ref, frame) {
  const at = new Array(words.length)
  let j = ref.length - 1
  for (let i = words.length - 1; i >= 0; i--) {
    while (j >= 0 && ref[j].text !== words[i].text) j--
    if (j < 0) throw new Error(`frame ${frame}: the word "${words[i].text}" is not among the last frame's words`)
    at[i] = j--
  }
  return at
}

/**
 * When each word of a Remotion scene first shows: the first frame whose own opacity is over VISIBLE (null when it never shows
 * inside the shot), in page order, and `litFrame`, the first frame a word carries a colour of its own (the highlight), or null.
 */
export async function remotionReveals(comp, props, { fps = 30, seconds } = {}) {
  if (!COMPS.includes(comp)) throw new Error(`remotionReveals: "${comp}" is not one of ${COMPS.join(', ')}`)
  const { render } = await scenes()
  const total = Math.max(1, Math.round(seconds * fps))
  const cfg = { width: props.format?.width ?? 1920, height: props.format?.height ?? 1080, fps, durationInFrames: total, id: comp, defaultProps: {}, props }
  const frames = []
  try {
    for (let frame = 0; frame < total; frame++) {
      globalThis[PROBE] = { frame, config: cfg }
      frames.push(wordsIn(render(comp, props)))
    }
  } finally {
    delete globalThis[PROBE]
  }
  const ref = frames[total - 1]
  const words = ref.map(w => ({ text: w.text, frame: null }))
  let litFrame = null
  frames.forEach((list, frame) => {
    const at = align(list, ref, frame)
    list.forEach((w, i) => {
      if (words[at[i]].frame === null && w.opacity > VISIBLE) words[at[i]].frame = frame
      if (litFrame === null && w.colour) litFrame = frame
    })
  })
  return { words, litFrame }
}

/**
 * When a HyperFrames page shows each word, read from the times it schedules: every `.w[data-at]` element in page order (its
 * text unescaped) at `firstVisibleFrame(at, fps, tokens.text.opacitySec)`, and the first `data-lit-at` as the first frame after it.
 */
export function hfReveals(html, { fps = 30, tokens }) {
  const fade = tokens.text.opacitySec
  const words = []
  let litFrame = null
  for (const m of html.matchAll(/<([a-zA-Z][\w-]*)\b([^>]*)>/g)) {
    const a = attrsOf(m[2])
    if (litFrame === null && a['data-lit-at'] !== undefined) litFrame = firstFrameAfter(Number(a['data-lit-at']), fps)
    if (a['data-at'] === undefined || !(a.class ?? '').split(/\s+/).includes('w')) continue
    const rest = html.slice(m.index + m[0].length)
    const leaf = rest.match(/^([^<]*)<\/([a-zA-Z][\w-]*)>/)
    if (!leaf || leaf[2] !== m[1]) throw new Error(`hfReveals: a .w word must hold only text: ${m[0]}`)
    words.push({ text: unescape(leaf[1]), frame: firstVisibleFrame(Number(a['data-at']), fps, fade) })
  }
  return { words, litFrame }
}
