import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { findBannedWord, findEmDashes } from '../../core/lib/text-rules.mjs'

const memeDir = join(FOUNDATION_ROOT, 'tools', 'meme')
const pyDir = join(memeDir, 'py')

function pythonTooOld() {
  const r = spawnSync('python3', ['-c', 'import sys; print(int(sys.version_info >= (3, 11)))'], { encoding: 'utf8' })
  return r.status !== 0 || r.stdout.trim() !== '1'
}

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = join(dir, d.name)
    if (d.isDirectory()) return d.name === 'fixtures' || d.name === '__pycache__' ? [] : files(p)
    return [p]
  })
}

test('python meme tests pass', t => {
  if (pythonTooOld()) return t.skip('python3 3.11 or newer is needed')
  const r = spawnSync('python3', ['-m', 'unittest', 'discover', '-s', join(pyDir, 'tests'), '-t', pyDir], { encoding: 'utf8', cwd: FOUNDATION_ROOT, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })
  assert.equal(r.status, 0, r.stdout + r.stderr)
})

test('meme files carry no banned word or em-dash', () => {
  for (const f of files(memeDir)) {
    const text = readFileSync(f, 'utf8')
    const where = relative(FOUNDATION_ROOT, f)
    assert.deepEqual(findBannedWord(text), [], `${where} has a banned word`)
    assert.deepEqual(findEmDashes(text), [], `${where} has an em-dash`)
  }
})
