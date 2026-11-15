// The engine of a shot: HyperFrames draws every shot. An old "remotion" is read as hyperframes, with one printed note.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { isHfShot, retiredEngineNote, shotEngine } from '../lib/engine.mjs'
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

test('shotEngine: no engine, hyperframes and the retired remotion are all hyperframes; another value passes through', () => {
  assert.equal(shotEngine({}), 'hyperframes')
  assert.equal(shotEngine({ engine: undefined }), 'hyperframes')
  assert.equal(shotEngine({ engine: 'hyperframes' }), 'hyperframes')
  assert.equal(shotEngine({ engine: 'remotion' }), 'hyperframes')
  assert.equal(shotEngine(undefined), 'hyperframes')
  assert.equal(shotEngine({ engine: 'blender' }), 'blender', 'a value it does not know is passed on, so render.mjs refuses it in one place')
  assert.equal(isHfShot({ composition: 'Card' }), true)
  assert.equal(isHfShot({ composition: 'Card', engine: 'remotion' }), true)
  assert.equal(isHfShot({ composition: 'Card', engine: 'blender' }), false)
})

test('retiredEngineNote: one note for the whole list, naming each shot that still says remotion, and nothing when none does', () => {
  assert.equal(retiredEngineNote([{ name: 'a' }, { name: 'b', engine: 'hyperframes' }]), null)
  const one = retiredEngineNote([{ name: 'a', engine: 'remotion' }, { name: 'b' }])
  assert.match(one, /^note: a say "engine": "remotion"\. Remotion is gone, so HyperFrames draws it/)
  const two = retiredEngineNote([{ name: 'a', engine: 'remotion' }, { name: 'b', engine: 'remotion' }])
  assert.match(two, /^note: a, b say "engine": "remotion"/)
  assert.equal(two.split('\n').length, 1)
})

test('every shot takes the 06 look overlay, an old remotion engine included', () => {
  const motion = { backdrop: '#000001', hf: { why: 'x', backdrop: '#101010' } }
  assert.equal(lookFor({}, 'Card', motion).backdrop, '#101010')
  assert.equal(lookFor({ engine: 'hyperframes' }, 'Card', motion).backdrop, '#101010')
  assert.equal(lookFor({ engine: 'remotion' }, 'Card', motion).backdrop, '#101010')
})

test('--keys: an explicit remotion keys exactly as no engine does, and prints its one note on stderr, not in the JSON', () => {
  const props = { seconds: 2, lines: [{ text: 'Hi' }] }
  const run = (extra) => spawnSync(process.execPath, [RENDER, video([{ name: 'c', composition: 'Card', ...extra, props }]), '--keys'], { encoding: 'utf8' })
  const none = run({})
  const hf = run({ engine: 'hyperframes' })
  const rem = run({ engine: 'remotion' })
  for (const r of [none, hf, rem]) assert.equal(r.status, 0, r.stderr)
  assert.equal(none.stdout, hf.stdout, 'no engine is the same as "hyperframes" written out')
  assert.equal(rem.stdout, none.stdout, 'the retired engine is keyed as hyperframes, so the old render never counts as current')
  assert.equal(none.stderr, '')
  assert.match(rem.stderr, /^note: c say "engine": "remotion"\. Remotion is gone/)
  assert.equal(rem.stderr.trim().split('\n').length, 1, 'one note')
  assert.match(JSON.parse(rem.stdout).c.final, /^[0-9a-f]{40}$/)
})

test('an unknown engine is refused with a sentence', () => {
  const r = spawnSync(process.execPath, [RENDER, video([{ name: 'c', composition: 'Card', engine: 'blender', props: { seconds: 2, lines: [{ text: 'Hi' }] } }]), '--still'], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr, /c: engine is "hyperframes", not "blender"/)
})
