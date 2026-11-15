// The StandIn scene and the standin flag: a drawn stand-in for footage not recorded yet. It says "STAND-IN, illustration"
// in its own heading and never points at real or rehearsal footage (no file:, dir: or frame: value at any depth).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { sceneProblems } from '../lib/props.mjs'
import { isStandin, standinFlagProblem, standInHeading } from '../lib/standin.mjs'
import { checkIllustrations } from '../../roughcut/lib/qa-words.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const good = { seconds: 6, panes: 4, captions: ['one', 'two', 'three', 'four'], forWhat: 'the four-pane layout' }

test('a clean StandIn has no problems', () => {
  assert.deepEqual(sceneProblems('StandIn', good), [])
  assert.deepEqual(sceneProblems('StandIn', { ...good, line: 'moving text' }), [])
})

test('panes outside 1 to 6, a caption count that is not the pane count, and an empty forWhat are problems', () => {
  assert.ok(sceneProblems('StandIn', { ...good, panes: 0, captions: [] }).length >= 1)
  assert.ok(sceneProblems('StandIn', { ...good, panes: 7, captions: Array(7).fill('x') }).length >= 1)
  assert.ok(sceneProblems('StandIn', { ...good, panes: 2.5 }).length >= 1)
  assert.match(sceneProblems('StandIn', { ...good, captions: ['a', 'b'] }).join(), /captions/)
  assert.match(sceneProblems('StandIn', { ...good, forWhat: ' ' }).join(), /forWhat/)
})

test('a file:, dir: or frame: value at any depth is a problem', () => {
  for (const v of ['file:~/a.mp4', 'dir:~/frames', 'frame:~/x.png']) {
    assert.match(sceneProblems('StandIn', { ...good, extra: { deep: [v] } }).join(), /file:|dir:|frame:/, v)
    assert.match(sceneProblems('StandIn', { ...good, captions: ['a', v, 'c', 'd'] }).join(), /file:|dir:|frame:/, v)
  }
})

test('a shot with standin: true is checked the same way, whatever its scene', () => {
  const props = { seconds: 3, lines: [{ text: 'x' }], image: 'file:~/rehearsal.png' }
  assert.deepEqual(sceneProblems('Card', props), [])
  assert.match(sceneProblems('Card', props, { standin: true }).join(), /stand-in/i)
  assert.deepEqual(sceneProblems('Card', { seconds: 3, lines: [{ text: 'x' }] }, { standin: true }), [])
})

test('the heading says STAND-IN and illustration and passes the illustration-label rule', () => {
  const h = standInHeading('the four-pane layout')
  assert.match(h, /STAND-IN/)
  assert.match(h, /illustration/)
  assert.match(h, /four-pane layout/)
  const shot = { name: 's', composition: 'StandIn', standin: true, props: good }
  const flags = checkIllustrations([{ n: 1, voice: '', evidence: 'illustration' }], [{ beat: 1, shot }], ['illustration'])
  assert.deepEqual(flags, [])
})

test('StandIn is registered in Root.tsx', () => {
  const root = fs.readFileSync(path.join(here, '..', 'src', 'Root.tsx'), 'utf8')
  assert.match(root, /\['StandIn', StandIn,/)
  assert.match(root, /from '\.\/StandIn'/)
})

test('render refuses a standin shot that carries a file: prop, before the media resolver rewrites it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-standin-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: path.join(dir, 'out') } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ shots: [{ name: 'c', composition: 'Card', standin: true, props: { seconds: 2, lines: [{ text: 'x' }], image: 'file:/nope/a.png' } }] }))
  const r = spawnSync(process.execPath, [path.join(here, '..', 'render.mjs'), list, '--still'], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr + r.stdout, /stand-in never points at footage/)
})

test('the caption does not bob: no idle sine drift in the scene, only the sweep repeats', () => {
  const src = fs.readFileSync(path.join(here, '..', 'src', 'StandIn.tsx'), 'utf8')
  assert.ok(!/Math\.sin\(/.test(src), 'an idle bob breaks the no-idle-drift rule')
  assert.ok(!/\brise\b/.test(src))
  assert.ok(/SWEEP/.test(src), 'the deliberate sweep stays')
})

test('the standin flag is a boolean: true is a stand-in, anything else truthy is a problem and still counts as one', () => {
  assert.equal(isStandin({ standin: true }), true)
  assert.equal(isStandin({ standin: false }), false)
  assert.equal(isStandin({}), false)
  assert.equal(isStandin({ standin: 'true' }), true)
  assert.equal(isStandin({ standin: 1 }), true)
  assert.equal(isStandin({ composition: 'StandIn' }), true, 'the StandIn scene is a stand-in whatever the flag says')
  assert.equal(isStandin({ composition: 'StandIn', standin: false }), true)
  assert.equal(isStandin({ composition: 'Card' }), false)
  assert.equal(standinFlagProblem({ name: 'a', standin: true }), null)
  assert.equal(standinFlagProblem({ name: 'a', standin: false }), null)
  assert.equal(standinFlagProblem({ name: 'a' }), null)
  for (const v of ['true', 1, 'yes', 0, null]) assert.match(standinFlagProblem({ name: 'a', standin: v }), /standin must be true or false/)
})

test('render refuses a standin flag that is not a boolean, even when the props carry footage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-standin-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: path.join(dir, 'out') } }))
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ shots: [{ name: 'c', composition: 'Card', standin: 'true', props: { seconds: 2, lines: [{ text: 'x' }], image: 'file:/nope/a.png' } }] }))
  const r = spawnSync(process.execPath, [path.join(here, '..', 'render.mjs'), list, '--still'], { encoding: 'utf8' })
  assert.notEqual(r.status, 0)
  assert.match(r.stderr + r.stdout, /standin must be true or false/)
})
