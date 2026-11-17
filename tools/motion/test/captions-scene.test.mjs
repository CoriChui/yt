// The Short captions scene draws in the video's own style: its face, its caption role, a panel plate only when the style
// asks for one, and the accent word in the accent role.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { loadConfig } from '../../core/lib/project.mjs'
import { build, captionsBody } from '../hf/Captions/scene.mjs'
import { NO_STYLE } from '../lib/short-style.mjs'
import { plainStyle, steppedStyle } from './helpers/styles.mjs'

const s = loadConfig(null).config.shorts
const cues = [{ start: 0, end: 0.8, words: [{ text: 'It', accent: false }] }, { start: 0.8, end: 1.4, words: [{ text: 'failed', accent: true }] }]
const props = (style) => ({ cues, style, kit: s.kit, safe: s.safeBox, format: { width: 1080, height: 1920, fps: 30 } })
const ctx = { width: 540, height: 960, fps: 30, seconds: 2, media: {} }

test('plate none: no panel box; plate panel: one panel box a cue', () => {
  const none = captionsBody(props(plainStyle()), ctx)
  assert.doesNotMatch(none, /var\(--s-panel\)/)
  const style = { ...plainStyle(), captions: { ...plainStyle().captions, plate: 'panel' } }
  assert.equal(captionsBody(props(style), ctx).match(/background:var\(--s-panel\)/g).length, 2)
})

test('the words use the style\'s caption role and weight; the accent word the accent role', () => {
  const style = { ...steppedStyle(), captions: { ...steppedStyle().captions, role: 'ink', weight: 800 } }
  const body = captionsBody(props(style), ctx)
  assert.match(body, /color:var\(--s-ink\)/)
  assert.match(body, /font-weight:800/)
  assert.match(body, /<span style="color:var\(--s-accent\)">failed<\/span>/)
})

test('the page declares the style face only, is transparent, and refuses with no style', async () => {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-caps-scene-'))
  const style = plainStyle()
  const { files } = await build(props(style), { ...ctx, scratch })
  const html = files['index.html']
  assert.match(html, new RegExp(`font-family:'${style.face.family}'`))
  assert.doesNotMatch(html, /Martian Mono|#ffd60a|#3ad6ff/i)
  assert.match(html, /--s-ink:/)
  await assert.rejects(build({ ...props(style), style: undefined }, { ...ctx, scratch }), (e) => e.message === NO_STYLE)
})
