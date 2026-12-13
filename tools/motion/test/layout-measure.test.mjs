import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { chromePath } from '../lib/hf.mjs'
import { HF_PINS } from '../lib/hf.mjs'
import { renderHfShot } from '../lib/hf-shot.mjs'
import { designLayoutFlags } from '../../roughcut/lib/qa-layout.mjs'
import { ffFixture } from '../../core/test/ff-fixture.mjs'
import { spawnSync } from 'node:child_process'
import { main as checkMotion } from '../check.mjs'

test('DOM boxes catch a clipped column, a highlight beyond its brackets and text outside the frame', async () => {
  const { layoutSamples } = await import('../lib/layout-measure.mjs')
  const saved = Object.fromEntries(['document', 'NodeFilter', 'getComputedStyle'].map(k => [k, globalThis[k]]))
  const rect = (left, top, width, height) => ({ left, top, width, height })
  const element = (id, parentElement, box, style = {}) => ({ id, parentElement, tagName: 'DIV', classList: [],
    getBoundingClientRect: () => box, hasAttribute: () => false, style: { opacity: '1', display: 'block', visibility: 'visible',
      overflowX: 'visible', overflowY: 'visible', borderTopWidth: '0', borderRightWidth: '0', borderBottomWidth: '0', borderLeftWidth: '0', ...style } })
  const root = element('root', null, rect(0, 0, 320, 180))
  const panel = element('brackets', root, rect(20, 20, 100, 100), { overflowX: 'hidden', overflowY: 'hidden' })
  const column = element('column', panel, rect(100, 30, 60, 20))
  const highlight = element('highlight', panel, rect(100, 60, 60, 20))
  const outside = element('outside', root, rect(-10, 130, 50, 20))
  const hidden = element('hidden', panel, rect(-100, 0, 50, 20), { opacity: '0' })
  const nodes = [column, outside, hidden].map(e => ({ parentElement: e, textContent: e.id, box: e.getBoundingClientRect() }))
  root.querySelectorAll = () => [column, highlight]
  globalThis.NodeFilter = { SHOW_TEXT: 4 }
  globalThis.getComputedStyle = e => e.style
  globalThis.document = {
    querySelector: () => root,
    createTreeWalker: () => { let i = -1; return { nextNode() { this.currentNode = nodes[++i]; return this.currentNode } } },
    createRange: () => { let node; return { selectNodeContents: n => { node = n }, getClientRects: () => [node.box] } },
  }
  try {
    const samples = layoutSamples()
    assert.ok(samples.some(s => s.what === '#highlight' && s.container === '#brackets'))
    assert.ok(samples.some(s => s.what.includes('column') && s.container === '#brackets'))
    assert.ok(samples.some(s => s.what.includes('outside') && s.container === 'frame'))
    assert.ok(!samples.some(s => s.what.includes('hidden')))
  } finally {
    for (const [key, value] of Object.entries(saved)) value === undefined ? delete globalThis[key] : globalThis[key] = value
  }
})

test('the real layout finds text and highlights outside their panel, including clipped text', { skip: !chromePath() && 'no headless Chrome' }, async t => {
  const { measureLayout } = await import('../lib/layout-measure.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-layout-'))
  try {
    fs.writeFileSync(path.join(dir, 'index.html'), `<!doctype html><style>
      body{margin:0} #root{width:320px;height:180px;overflow:hidden}
      #panel{position:absolute;left:20px;top:20px;width:100px;height:100px;border:2px solid black;overflow:hidden}
      #column{position:absolute;left:80px;top:10px;width:60px;white-space:nowrap}
      #highlight{position:absolute;left:50px;top:50px;width:100px;height:20px;background:red}
      #good{position:absolute;left:10px;top:75px;font-size:10px}
      </style><div id="root"><div id="panel"><div id="column">This text spills</div>
      <div id="highlight"></div><div id="good">Fits</div></div></div>`)
    let samples
    try { samples = await measureLayout(dir, { width: 320, height: 180, seconds: 1, fps: 30 }) }
    catch (e) {
      if (/MachPortRendezvousServer.*Permission denied/s.test(e.message)) { t.skip('sandbox blocks headless Chrome'); return }
      throw e
    }
    assert.ok(samples.some(s => s.what.includes('This text spills') && s.container.includes('panel')), JSON.stringify(samples))
    assert.ok(samples.some(s => s.what.includes('highlight') && s.container.includes('panel')), JSON.stringify(samples))
    assert.ok(!samples.some(s => s.what.includes('Fits')), JSON.stringify(samples))
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})

test('layout sampling seeks the animation, ignores a single passing overflow and closes its browser', async () => {
  const { measureLayout, layoutSamples } = await import('../lib/layout-measure.mjs')
  const seeks = []
  let closed = false, requested
  const spill = { what: 'text', box: [90, 0, 50, 20], bounds: [0, 0, 100, 100], container: 'panel' }
  const page = {
    setViewport: async () => {}, setRequestInterception: async () => {},
    on: (_, fn) => { requested = fn }, goto: async () => {},
    evaluate: async (fn, t) => {
      if (fn === layoutSamples) return seeks.length === 1 ? [{ ...spill, what: 'entrance' }, spill] : [spill]
      if (t !== undefined) seeks.push(t)
    },
  }
  const launch = async opts => {
    assert.equal(opts.headless, true)
    return { newPage: async () => page, close: async () => { closed = true } }
  }
  const samples = await measureLayout('/private/tmp/scene', { width: 320, height: 180, seconds: 1, fps: 30 }, { launch })
  assert.deepEqual(samples.map(s => s.what), ['text'])
  assert.deepEqual(seeks, [0, 0.25, 0.5, 0.75, 1 - 1 / 30])
  assert.equal(closed, true)
  let blocked = false
  requested({ url: () => 'https://example.com', abort: () => { blocked = true } })
  assert.equal(blocked, true)
})

test('a layout error still closes the isolated browser', async () => {
  const { measureLayout } = await import('../lib/layout-measure.mjs')
  let closed = false
  await assert.rejects(measureLayout('/private/tmp/scene', { width: 320, height: 180, seconds: 1, fps: 30 }, {
    launch: async () => ({ newPage: async () => { throw new Error('broken page') }, close: async () => { closed = true } }),
  }), /broken page/)
  assert.equal(closed, true)
})

test('rendered shots save layout boxes tied to their media, and failed measurements stay visible', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-layout-render-'))
  const savedLock = process.env.YT_RENDER_LOCK
  const savedHeavy = process.env.YT_HEAVY_LOCK
  process.env.YT_RENDER_LOCK = path.join(dir, 'lock')
  process.env.YT_HEAVY_LOCK = path.join(dir, 'slots')
  try {
    const source = path.join(dir, 'fixture.mp4')
    ffFixture(['-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=1', '-threads', '8', source])
    const hfDir = path.join(dir, 'scenes')
    fs.mkdirSync(path.join(hfDir, 'Example'), { recursive: true })
    fs.writeFileSync(path.join(hfDir, 'Example', 'scene.mjs'), `export function build() { return { files: { 'index.html': '<p>Example</p>' } } }`)
    let error = false
    const run = (cmd, args) => {
      if (args.includes('--version')) return { status: 0, stdout: HF_PINS.hyperframes }
      if (cmd === process.execPath) return error ? { status: 1, stderr: 'layout unavailable' } : { status: 0, stdout: JSON.stringify({ samples: [{ t: 0.5, what: 'highlight', box: [90, 10, 30, 10], bounds: [0, 0, 100, 100], container: 'brackets' }] }) }
      if (cmd === 'ffmpeg') fs.copyFileSync(args[args.indexOf('-i') + 1], args.at(-1))
      else fs.copyFileSync(source, args[args.indexOf('-o') + 1])
      return { status: 0, stdout: '' }
    }
    const t = { shot: { name: 'card' }, comp: 'Example', props: { format: { width: 320, height: 180, fps: 30 }, seconds: 1 }, file: path.join(dir, 'card.draft.mp4') }
    const render = () => renderHfShot({ t, still: false, profile: { name: 'draft', scale: 1 }, hfDir, publicDir: dir, run })
    await render()
    assert.match(designLayoutFlags(t.file, { beat: 1, name: 'card' })[0].evidence, /highlight.*brackets/)
    fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'layout', title: 'Layout test', pitch: { id: 'p1' }, paths: { outputBase: dir } }))
    const listFile = path.join(dir, 'motion.json')
    fs.writeFileSync(listFile, JSON.stringify({ out: dir, shots: [{ name: 'card', composition: 'Card', props: { seconds: 1, lines: [] } }] }))
    const wasOcr = process.env.YT_OCR_BIN
    process.env.YT_OCR_BIN = new URL('../../roughcut/test/fixtures/fake-ocr.mjs', import.meta.url).pathname
    try {
      assert.equal(await checkMotion([listFile]), false, 'motion check reports the measured overflow')
      const report = JSON.parse(fs.readFileSync(`${t.file}.layout.json`, 'utf8'))
      fs.writeFileSync(`${t.file}.layout.json`, JSON.stringify({ ...report, samples: [] }))
      assert.equal(await checkMotion([listFile]), true, 'a checked layout that fits passes')
    } finally { wasOcr === undefined ? delete process.env.YT_OCR_BIN : process.env.YT_OCR_BIN = wasOcr }
    error = true
    await render()
    assert.match(designLayoutFlags(t.file, { beat: 1, name: 'card' })[0].evidence, /layout not checked.*layout unavailable/)
  } finally {
    for (const [key, value] of [['YT_RENDER_LOCK', savedLock], ['YT_HEAVY_LOCK', savedHeavy]]) value === undefined ? delete process.env[key] : process.env[key] = value
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
