// Measure the DOM the scene draws, before clipping hides an overflow. Only an isolated headless browser is used.
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromePath } from './hf.mjs'

/** Runs inside the scene page. Boxes include text ink, columns and highlight shapes. */
export function layoutSamples() {
  const root = document.querySelector('[data-composition-id]') ?? document.getElementById('root') ?? document.body
  const rect = r => [r.left, r.top, r.width, r.height]
  const frame = rect(root.getBoundingClientRect())
  const name = e => e.id ? `#${e.id}` : `${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].join('.') : ''}`
  const visible = e => {
    for (let p = e; p; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) < 0.1) return false
    }
    return true
  }
  const out = []
  const inspect = (e, box, what, own = false) => {
    if (!box[2] || !box[3]) return
    const bounds = [{ box: frame, name: 'frame' }]
    for (let p = own ? e : e.parentElement; p && p !== root; p = p.parentElement) {
      const s = getComputedStyle(p)
      const border = ['Top', 'Right', 'Bottom', 'Left'].some(k => parseFloat(s[`border${k}Width`]) > 0)
      if (border || s.overflowX !== 'visible' || s.overflowY !== 'visible' || p.hasAttribute('data-qa-box') || (p === e && s.display !== 'inline')) {
        bounds.push({ box: rect(p.getBoundingClientRect()), name: name(p) })
      }
    }
    for (const b of bounds) {
      const [x, y, w, h] = box, [bx, by, bw, bh] = b.box
      if (Math.max(bx - x, by - y, x + w - bx - bw, y + h - by - bh) > 1) out.push({ what, box, bounds: b.box, container: b.name })
    }
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const n = walker.currentNode, e = n.parentElement
    if (!n.textContent.trim() || ['SCRIPT', 'STYLE'].includes(e.tagName) || !visible(e)) continue
    const range = document.createRange()
    range.selectNodeContents(n)
    for (const r of range.getClientRects()) inspect(e, rect(r), `${name(e)} text ${n.textContent.trim().slice(0, 60)}`, true)
  }
  for (const e of root.querySelectorAll('rect, mark, [data-qa-box], [id*="highlight"], [class*="highlight"], [class*="column"], [id*="column"]')) {
    if (visible(e)) inspect(e, rect(e.getBoundingClientRect()), name(e))
  }
  return out
}

/** Sample the real scene, with its fonts and animation transforms, at 4 Hz and the last frame. */
export async function measureLayout(dir, { width, height, seconds, fps }, { launch } = {}) {
  let start = launch
  if (!start) {
    const { default: puppeteer } = await import('puppeteer-core')
    start = opts => puppeteer.launch(opts)
  }
  const base = path.resolve(dir)
  let browser
  try {
    browser = await start({ executablePath: chromePath(), headless: true, args: ['--no-sandbox', '--allow-file-access-from-files'], timeout: 20000 })
    const page = await browser.newPage()
    await page.setViewport({ width, height })
    await page.setRequestInterception(true)
    const origin = pathToFileURL(base + path.sep).href
    page.on('request', r => r.url().startsWith(origin) || /^(data|blob):/.test(r.url()) ? r.continue() : r.abort())
    await page.goto(pathToFileURL(path.join(base, 'index.html')).href, { waitUntil: 'load', timeout: 20000 })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(Object.values(window.__hf?.buildReady ?? {}))
    })
    const last = Math.max(0, seconds - 1 / fps)
    const times = [...new Set([...Array.from({ length: Math.ceil(seconds * 4) }, (_, i) => Math.min(last, i / 4)), last])].sort((a, b) => a - b)
    const found = new Map()
    for (let i = 0; i < times.length; i++) {
      const t = times[i]
      await page.evaluate(t => { for (const tl of Object.values(window.__timelines ?? {})) tl.seek(t, false) }, t)
      const samples = await page.evaluate(layoutSamples)
      for (const s of samples) {
        const key = `${s.what}:${s.container}`
        const old = found.get(key)
        if (!old) found.set(key, { first: { ...s, t }, last: i, run: 1, confirmed: false })
        else { old.run = old.last === i - 1 ? old.run + 1 : 1; old.last = i; old.confirmed ||= old.run >= 2 }
      }
    }
    return [...found.values()].filter(s => s.confirmed).map(s => s.first)
  } finally {
    if (browser) await browser.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, spec] = process.argv.slice(2)
  measureLayout(dir, JSON.parse(spec)).then(samples => console.log(JSON.stringify({ samples })), e => { console.error(e.message); process.exitCode = 1 })
}
