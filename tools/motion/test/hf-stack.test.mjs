// The Stack: two Focus panels on one backdrop with a rule between, and the Focus page untouched by the split of its layers.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { build as buildFocus } from '../hf/Focus/scene.mjs'
import { build as buildStack } from '../hf/Stack/scene.mjs'
import { sceneProblems } from '../lib/props.mjs'
import { FOCUS_CASES } from './helpers/focus-cases.mjs'
import { ctxOf, full } from './helpers/stage3.mjs'

const CLIP = '_assets/c.mp4'
const MEDIA = { [CLIP]: '/nowhere/c.mp4', '_assets/p.png': '/nowhere/p.png', top: '/nowhere/top.mp4', bottom: '/nowhere/bottom.mp4' }
const sha = s => crypto.createHash('sha256').update(s).digest('hex')

test('Focus page HTML is unchanged by the layer split', async () => {
  // the hashes of every Focus case's page as the scene built it before focusLayers existed
  const saved = JSON.parse(readFileSync(new URL('./fixtures/focus-page-hashes.json', import.meta.url), 'utf8'))
  for (const [label, props] of FOCUS_CASES) {
    for (const sharp of [false, true]) {
      const p = full({ video: CLIP, fit: { x: 0, y: 0, w: 1920, h: 1080 }, ...props, ...(sharp ? { sharp: true } : {}), ...(props.pop ? { pop: { ...props.pop, image: '_assets/p.png' } } : {}) }, { fps: 30, seconds: props.seconds })
      const b = await buildFocus(p, ctxOf(p, { media: MEDIA }))
      assert.equal(sha(b.files['index.html']), saved[`${label}${sharp ? ' sharp' : ''}`], label)
    }
  }
})

const panel = (video, y) => ({ video, fit: { x: -100, y, w: 3413, h: 1920 }, samples: [{ t: 0, target: { x: 400, y: y + 400, w: 200, h: 40 }, seen: true, cam: { s: 1, tx: 0, ty: 0 }, blur: [], hide: [{ x: 10, y: y + 10, w: 50, h: 20, color: '#000000' }] }], spot: 'ink', kind: 'point' })
const stackProps = () => {
  const p = full({ top: panel('top', 0), bottom: { ...panel('bottom', 962), mute: true }, rule: { y: 958, h: 4 } }, { fps: 30, seconds: 2 })
  return { ...p, format: { width: 1080, height: 1920, fps: 30 } }
}

test('Stack draws two windows, one rule in the line colour, and only the top sound', async () => {
  const p = stackProps()
  const { files, sound } = await buildStack(p, ctxOf(p, { media: MEDIA }))
  const html = files['index.html']
  assert.equal((html.match(/<video /g) ?? []).length, 2)
  assert.match(html, /top:958px;[^"]*height:4px;[^"]*background:var\(--c-line\)/)
  assert.deepEqual(sound, { media: 'top', rate: 1 })
  assert.doesNotMatch(html, /box-shadow/)
  assert.match(html, /"grain":0[,}]/)
  // each panel is clipped to its box and keeps its own ids and engine track
  assert.match(html, /id="top-frame" style="[^"]*left:0px;top:0px;width:1080px;height:958px;overflow:hidden/)
  assert.match(html, /id="bottom-frame" style="[^"]*left:0px;top:962px;width:1080px;height:958px;overflow:hidden/)
  assert.match(html, /id="bottom-clip"[^>]*data-track-index="1"/)
  const ids = html.match(/ id="[^"]+"/g) ?? []
  assert.deepEqual(ids.filter((x, i) => ids.indexOf(x) !== i), [], 'every id once')
})

test('a muted top panel hands back no sound; the Stack prop checks name the panel', async () => {
  const p = stackProps()
  p.top.mute = true
  assert.equal((await buildStack(p, ctxOf(p, { media: MEDIA }))).sound, undefined)
  const bad = stackProps()
  delete bad.bottom.fit
  assert.match(sceneProblems('Stack', bad, { engine: 'hyperframes' }).join('\n'), /bottom: fit needs x, y, w and h/)
})
