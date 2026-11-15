// Test helper: a HyperFrames page run through real GSAP in node. The page's tags become plain objects (id, class, data-*,
// inline style, text), GSAP tweens their numeric properties, and `frames` seeks every frame in order and reads them.
// Used by the stage 3 parity tests to compare each frame's numbers with the Remotion scene's markup.

import { schedule } from '../../hf/_shared/kit-browser.mjs'

const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link'])

export function styleOf(css = '') {
  const out = {}
  for (const d of css.split(';')) {
    const i = d.indexOf(':')
    if (i > 0) out[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim()
  }
  return out
}

/** Every element of `html` in page order: { tag, id, cls, attrs, dataset, style, text, parent, depth }. Parent is the element object or null. */
export function parseDom(html) {
  const els = []
  const stack = []
  for (const m of html.matchAll(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g)) {
    if (m[1]) continue
    if (m[2]) { stack.pop(); continue }
    if (m[3]) {
      const attrs = Object.fromEntries([...m[4].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], unescape(a[2])]))
      const dataset = {}
      for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) dataset[camel(k.slice(5))] = v
      const el = { tag: m[3], id: attrs.id ?? '', cls: (attrs.class ?? '').split(/\s+/).filter(Boolean), attrs, dataset, style: styleOf(attrs.style), text: '', parent: stack[stack.length - 1] ?? null, depth: stack.length }
      els.push(el)
      if (!VOID.has(m[3]) && !/\/\s*$/.test(m[4])) stack.push(el)
    } else if (m[5] && stack.length) stack[stack.length - 1].text += unescape(m[5])
  }
  return els
}

/** A root whose querySelectorAll knows `#id`, `.class`, `[data-x]`, `tag` and their joins, comma separated. */
export function fakeRoot(els) {
  const matches = (el, sel) => {
    const m = sel.match(/^([a-z]+)?(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[data-([\w-]+)\])?$/)
    if (!m) throw new Error(`the fake root does not know the selector ${sel}`)
    const [, tag, id, cls, data] = m
    return (!tag || el.tag === tag) && (!id || el.id === id) && (!cls || el.cls.includes(cls)) && (!data || camel(data) in el.dataset)
  }
  return { querySelectorAll: sel => els.filter(el => sel.split(',').some(s => matches(el, s.trim()))) }
}

/**
 * Runs the page's schedule with real GSAP, seeks frame 0 to the last in order, and returns `read(els)` for each frame.
 * `els` are the page's elements (the same objects every frame, GSAP writes opacity, x, y, scale, rotation and custom
 * properties on them). A fresh timeline each call.
 */
export async function hfFrames(html, { tokens, fps = 30, seconds }, read) {
  const { gsap } = await import('gsap')
  const els = parseDom(html)
  const tl = gsap.timeline({ paused: true })
  schedule(tl, fakeRoot(els), tokens, { fps, seconds })
  const total = Math.max(1, Math.round(seconds * fps))
  const out = []
  for (let f = 0; f < total; f++) {
    tl.seek(f / fps)
    out.push(read(els, f))
  }
  return out
}

const VISIBLE = 0.002
/**
 * The frame each `.w` word of a page first shows, as GSAP draws it (its own opacity times every parent's; a parent that
 * waits for a data-show-at starts hidden), in page order, null when it never shows. The real tweens, not the attributes.
 */
export async function wordFrames(html, { tokens, fps = 30, seconds }) {
  const rows = await hfFrames(html, { tokens, fps, seconds }, els => els.filter(e => e.cls.includes('w')).map(w => {
    let o = w.opacity ?? 1
    for (let p = w.parent; p; p = p.parent) o *= p.opacity ?? (p.dataset.showAt !== undefined ? 0 : 1)
    return o
  }))
  const words = parseDom(html).filter(e => e.cls.includes('w'))
  return words.map((w, i) => ({ text: w.text, frame: rows.findIndex(r => r[i] > VISIBLE) }))
}
