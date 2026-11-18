import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const entry = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval.mjs')
const project = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-eval-cli-'))
  fs.writeFileSync(path.join(dir, 'video.json'), JSON.stringify({ slug: 'x', title: 'x', pitch: { id: 'x' }, paths: { outputBase: path.join(dir, 'base') } }))
  return dir
}
const run = (dir, args) => spawnSync(process.execPath, [entry, ...args], { cwd: dir, encoding: 'utf8' })

test('a missing --cut exits 1 with one yt eval line', () => {
  const r = run(project(), ['snapshot', 'ep1', '--video', 'video.json'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: .*--cut/)
  assert.equal(r.stderr.trim().split('\n').length, 1)
})

test('a bad name exits 1 with one yt eval line', () => {
  const r = run(project(), ['snapshot', 'Bad Name', '--cut', 'c.json', '--video', 'video.json'])
  assert.equal(r.status, 1)
  assert.match(r.stderr, /^yt eval: usage/)
  assert.equal(r.stderr.trim().split('\n').length, 1)
})
