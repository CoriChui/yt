import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const yt = path.join(root, 'bin/yt')
const reference = path.join(root, 'tools/roughcut/test/fixtures/overlay-cover/cards-old-10s.mp4')
const render = path.join(root, 'tools/roughcut/test/fixtures/overlay-cover/quick-10s.mp4')
const run = (...args) => spawnSync(yt, ['motion', 'compare', ...args], { encoding: 'utf8' })

test('compare creates aligned frame pairs and refuses to overwrite', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-compare-'))
  const out = path.join(dir, 'comparison.png')
  const r = run(reference, render, '--out', out, '--reference-start', '1', '--render-start', '2', '--duration', '2', '--samples', '2')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /2 aligned frame pairs over 2\.00 s/)
  assert.deepEqual(fs.readFileSync(out).subarray(0, 8), Buffer.from('89504e470d0a1a0a', 'hex'))
  const before = fs.readFileSync(out)
  const again = run(reference, render, '--out', out)
  assert.equal(again.status, 1)
  assert.match(again.stderr, /output already exists/)
  assert.deepEqual(fs.readFileSync(out), before)
})

test('compare rejects invalid ranges before creating output', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-compare-'))
  const out = path.join(dir, 'comparison.png')
  const r = run(reference, render, '--out', out, '--reference-start', '9', '--duration', '9')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /duration exceeds/)
  assert.equal(fs.existsSync(out), false)
  const bad = run(reference, render, '--out', out, '--samples', '1')
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /2 to 12/)
})
