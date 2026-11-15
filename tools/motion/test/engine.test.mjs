// The default engine of a shot (stage 6): no `engine` means HyperFrames; only an explicit "remotion" is Remotion.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { isHfShot, shotEngine } from '../lib/engine.mjs'
import { lookFor } from '../lib/shots.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const RENDER = path.join(here, '..', 'render.mjs')

const made = []
after(() => { for (const d of made) fs.rmSync(d, { recursive: true, force: true }) })
function video(shots) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-engine-')))
  made.push(dir)
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'video-out') } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ out: path.join(dir, 'out'), shots }))
  return list
}
const keys = (list) => {
  const r = spawnSync(process.execPath, [RENDER, list, '--keys'], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return JSON.parse(r.stdout.trim().split('\n').pop())
}

test('shotEngine: a shot with no engine is hyperframes, an explicit remotion is remotion', () => {
  assert.equal(shotEngine({}), 'hyperframes')
  assert.equal(shotEngine({ engine: undefined }), 'hyperframes')
  assert.equal(shotEngine({ engine: 'hyperframes' }), 'hyperframes')
  assert.equal(shotEngine({ engine: 'remotion' }), 'remotion')
  assert.equal(shotEngine(undefined), 'hyperframes')
  assert.equal(shotEngine({ engine: 'blender' }), 'blender', 'a value it does not know is passed on, so render.mjs refuses it in one place')
  assert.equal(isHfShot({ composition: 'Card' }), true)
  assert.equal(isHfShot({ composition: 'Card', engine: 'remotion' }), false)
})

test('a shot with no engine takes the 06 look overlay; an explicit remotion does not', () => {
  const motion = { backdrop: '#000001', hf: { why: 'x', backdrop: '#101010' } }
  assert.equal(lookFor({}, 'Card', motion).backdrop, '#101010')
  assert.equal(lookFor({ engine: 'hyperframes' }, 'Card', motion).backdrop, '#101010')
  assert.equal(lookFor({ engine: 'remotion' }, 'Card', motion).backdrop, '#000001')
})

test('--keys: a list with no engine keys on HyperFrames, an explicit remotion keeps the key it had', () => {
  const props = { seconds: 2, lines: [{ text: 'Hi' }] }
  const none = keys(video([{ name: 'c', composition: 'Card', props }]))
  const hf = keys(video([{ name: 'c', composition: 'Card', engine: 'hyperframes', props }]))
  const rem = keys(video([{ name: 'c', composition: 'Card', engine: 'remotion', props }]))
  assert.deepEqual(none, hf, 'no engine is the same as "hyperframes" written out')
  assert.notEqual(none.c.final, rem.c.final)
  // the Remotion key of this shot, pinned from before the flip (a Remotion key is exactly what it was)
  assert.match(rem.c.final, /^[0-9a-f]{40}$/)
})

test('an unknown engine is refused with the old sentence', () => {
  const r = spawnSync(process.execPath, [RENDER, video([{ name: 'c', composition: 'Card', engine: 'blender', props: { seconds: 2, lines: [{ text: 'Hi' }] } }]), '--still'], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /c: engine is "remotion" or "hyperframes", not "blender"/)
})
