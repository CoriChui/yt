// Where yt motion render writes: a Short's motion list renders into the Short's own output folder, never the long
// video's motion folder; any other list keeps <output>/motion.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { openList } from '../render.mjs'

function video() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'yt-openlist-')))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abcdef12' }, paths: { output: path.join(dir, 'out') } }))
  fs.writeFileSync(path.join(dir, 'cut.json'), JSON.stringify({ name: 'C', beats: [] }))
  fs.mkdirSync(path.join(dir, 'shorts', 'demo'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'shorts', 'demo', 'cut.json'), JSON.stringify({ name: 'D', width: 1080, height: 1920, beats: [] }))
  return dir
}

test('a Short motion list renders into the Short output folder', () => {
  const dir = video()
  const list = path.join(dir, 'shorts', 'demo', 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ cut: 'cut.json', shots: [] }))
  assert.equal(openList(list).out, path.join(dir, 'out', 'shorts', 'demo', 'motion'))
  // its run times go in the Short's own build log too
  assert.equal(openList(list).own.paths.output, path.join(dir, 'out', 'shorts', 'demo'))
})

test('the long motion list keeps <output>/motion, and a written out wins', () => {
  const dir = video()
  const list = path.join(dir, 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ cut: 'cut.json', shots: [] }))
  assert.equal(openList(list).out, path.join(dir, 'out', 'motion'))
  assert.equal(openList(list).own.paths.output, path.join(dir, 'out'))
  const short = path.join(dir, 'shorts', 'demo', 'motion.json')
  fs.writeFileSync(short, JSON.stringify({ cut: 'cut.json', out: 'renders', shots: [] }))
  assert.equal(openList(short).out, path.join(dir, 'shorts', 'demo', 'renders'))
})

test('a Short motion list with no "cut" still renders into the Short output folder, from the Short\'s own cut.json', () => {
  const dir = video()
  const list = path.join(dir, 'shorts', 'demo', 'motion.json')
  fs.writeFileSync(list, JSON.stringify({ shots: [] }))
  const o = openList(list)
  assert.equal(o.out, path.join(dir, 'out', 'shorts', 'demo', 'motion'))
  assert.equal(o.cutFile, path.join(dir, 'shorts', 'demo', 'cut.json'))
  assert.equal(o.cut.name, 'D')
  // the long list with no cut stays cut-less
  fs.writeFileSync(path.join(dir, 'motion.json'), JSON.stringify({ shots: [] }))
  assert.equal(openList(path.join(dir, 'motion.json')).cutFile, null)
})
