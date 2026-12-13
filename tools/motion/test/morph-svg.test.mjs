import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import puppeteer from 'puppeteer-core'
import { page, vendor, morphVendor, morphHead } from '../hf/_shared/stage.mjs'

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
test('local MorphSVG produces seekable intermediate shapes, even after reverse seeking', { skip: !fs.existsSync(chrome) }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-morph-svg-'))
  const ctx = { width: 640, height: 360, fps: 30, seconds: 2, look: {} }
  const body = '<svg viewBox="0 0 640 360"><path id="hero" d="M40 40 L300 40 L300 250 L40 250 Z"/></svg>'
  const script = `gsap.registerPlugin(MorphSVGPlugin); tl.to('#hero',{morphSVG:'M40 140 L500 40 L300 250 L150 150 Z',duration:1,ease:'power2.inOut'},0);`
  for (const [name, data] of Object.entries({ 'index.html': page(ctx, { head: morphHead, body, script }), ...vendor(), ...morphVendor() })) {
    const target = path.join(dir, name); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, data)
  }
  const browser = await puppeteer.launch({ headless: true, executablePath: chrome, args: ['--no-sandbox'] })
  try {
    const p = await browser.newPage(); const errors = []; p.on('pageerror', e => errors.push(e.message))
    await p.setRequestInterception(true); p.on('request', req => req.url().startsWith('file:') ? req.continue() : req.abort())
    await p.goto(pathToFileURL(path.join(dir, 'index.html')).href)
    const values = await p.evaluate(() => { const tl = window.__timelines.root, el = document.querySelector('#hero'); return [0, 0.5, 1, 0.5, 0].map(t => { tl.seek(t); return el.getAttribute('d') }) })
    assert.notEqual(values[0], values[1]); assert.notEqual(values[1], values[2]); assert.equal(values[1], values[3]); assert.deepEqual(errors, [])
    // GSAP normalises line commands to equivalent cubic commands after the first seek.
    const sameGeometry = await p.evaluate(([a, b]) => { const e = document.querySelector('#hero'); e.setAttribute('d', a); const lengthA = e.getTotalLength(); const pointsA = Array.from({length: 21}, (_, i) => e.getPointAtLength(lengthA * i / 20)); e.setAttribute('d', b); const lengthB = e.getTotalLength(); return Math.abs(lengthA - lengthB) < 0.1 && pointsA.every((q, i) => { const p = e.getPointAtLength(lengthB * i / 20); return Math.hypot(q.x - p.x, q.y - p.y) < 0.1 }) }, [values[0], values[4]])
    assert.equal(sameGeometry, true)
  } finally { await browser.close(); fs.rmSync(dir, { recursive: true, force: true }) }
})
