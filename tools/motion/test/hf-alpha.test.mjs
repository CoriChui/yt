// The captions spike of the Shorts plan (Task 6): can HyperFrames render a transparent kit page with real alpha? A 1 s
// 1080x1920 page with one #1a1a1a box and a word on it, rendered as mov: the corner must be fully transparent and the
// box fully opaque in the panel colour. Skipped when ffmpeg or the HyperFrames engine is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'

import { loadConfig } from '../../core/lib/project.mjs'
import { kitFiles, kitPage } from '../hf/_shared/kit.mjs'
import { checkEngine, renderProject, writeProject } from '../lib/hf.mjs'
import { lookFor } from '../lib/shots.mjs'
import { tokensFromConfig } from '../lib/kit/tokens.mjs'

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const engine = haveFfmpeg ? checkEngine() : { ok: false, problems: ['ffmpeg is not installed'] }
const skip = engine.ok ? false : `HyperFrames engine not ready: ${engine.problems.join('; ')}`

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })

/** The frame at `t` as RGBA, read by (x, y). */
export function rgbaAt(file, t, w = 1080, h = 1920) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-threads', '6', '-ss', String(t), '-i', file, '-frames:v', '1', '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], { maxBuffer: w * h * 4 + 1024 })
  assert.equal(r.stdout.length, w * h * 4, String(r.stderr))
  return (x, y) => { const i = (y * w + x) * 4; return { r: r.stdout[i], g: r.stdout[i + 1], b: r.stdout[i + 2], a: r.stdout[i + 3] } }
}
const probe = (file, entries) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', entries, '-of', 'default=nw=1', file], { encoding: 'utf8' }).stdout

test('a transparent kit page renders as ProRes 4444 with real alpha', { skip, timeout: 300000 }, async () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-alpha-')))
  made.push(dir)
  const { config } = loadConfig(null)
  const ctx = { width: 1080, height: 1920, fps: 30, seconds: 1, look: lookFor({ engine: 'hyperframes' }, 'Card', config.look.motion) }
  const body = '<div class="mono" style="position:absolute;left:340px;top:860px;width:400px;height:200px;background:var(--c-panel);color:var(--c-ink);font-size:72px;line-height:200px;text-align:center">alpha</div>'
  writeProject(path.join(dir, 'p'), { 'index.html': kitPage(ctx, { tokens: tokensFromConfig(config.motion), body, transparent: true }), ...(await kitFiles()) })
  const out = path.join(dir, 'out.mov')
  renderProject({ dir: path.join(dir, 'p'), out, width: 1080, height: 1920, fps: 30, seconds: 1, format: 'mov', quality: 'draft' })
  assert.match(probe(out, 'stream=pix_fmt'), /yuva444p/)
  const px = rgbaAt(out, 0.5)
  assert.equal(px(10, 10).a, 0, 'a corner is fully transparent')
  const c = px(540, 960 - 80)
  assert.equal(c.a, 255)
  assert.ok(Math.abs(c.r - 26) <= 3 && Math.abs(c.g - 26) <= 3 && Math.abs(c.b - 26) <= 3, JSON.stringify(c))
  console.log(`# spike: ${probe(out, 'stream=pix_fmt').trim()} corner ${JSON.stringify(px(10, 10))} box ${JSON.stringify(c)}`)
})

test('a Short captions overlay: the panel plate where captionBoxes says, in the style\'s panel colour, alpha 0 around it, nothing after the last cue', { skip, timeout: 300000 }, async () => {
  const { shortCaptionOverlay, shortCaptionSpec } = await import('../../roughcut/lib/captions.mjs')
  const { captionBoxes } = await import('../lib/captions-layout.mjs')
  const { plainStyle } = await import('./helpers/styles.mjs')
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-hf-caps-')))
  made.push(dir)
  const { config: base } = loadConfig(null)
  const style = { ...plainStyle(), captions: { ...plainStyle().captions, plate: 'panel' } }
  const config = { ...base, timeline: { width: 1080, height: 1920, fps: 30 }, shorts: { ...base.shorts, style } }
  const cues = [{ start: 0, end: 0.8, words: [{ text: 'It', accent: false }] }, { start: 0.8, end: 1.4, words: [{ text: 'failed', accent: true }] }]
  const json = path.join(dir, 'captions.json')
  fs.writeFileSync(json, JSON.stringify({ cues }))
  const out = path.join(dir, 'captions-overlay.mov')
  const o = shortCaptionOverlay(json, 2, config, out)
  assert.equal(o.fresh, true)
  assert.equal(shortCaptionOverlay(json, 2, config, out).fresh, false, 'reused when nothing changed')
  assert.match(probe(out, 'stream=pix_fmt'), /yuva444p/)
  const spec = shortCaptionSpec(cues, config)
  const [card] = captionBoxes(cues[0], spec.props.style, spec.props.kit)
  assert.ok(card.y >= base.shorts.kit.wordSlot.y0 && card.y + card.h <= base.shorts.kit.wordSlot.y1, JSON.stringify(card))
  const px = rgbaAt(out, 0.2)
  // inside the plate, clear of the word: the style's panel colour (#1b2128), opaque
  const inCard = px(Math.round(card.x + 6), Math.round(card.y + card.h / 2))
  assert.equal(inCard.a, 255, JSON.stringify(inCard))
  assert.ok(Math.abs(inCard.r - 0x1b) <= 3 && Math.abs(inCard.g - 0x21) <= 3 && Math.abs(inCard.b - 0x28) <= 3, JSON.stringify(inCard))
  assert.equal(px(Math.round(card.x - 6), Math.round(card.y + card.h / 2)).a, 0, 'left of the plate is clear')
  assert.equal(px(540, Math.round(card.y - 6)).a, 0, 'above the plate is clear')
  const after = rgbaAt(out, 1.7)
  for (const [x, y] of [[477, 370], [100, 100], [1000, 1800]]) assert.equal(after(x, y).a, 0)
})

test('with no shorts.style the caption overlay refuses with the style sentence', () => {
  return import('../../roughcut/lib/captions.mjs').then(({ shortCaptionSpec }) => {
    const { config } = loadConfig(null)
    assert.throws(() => shortCaptionSpec([], config), /no shorts\.style/)
  })
})
