// The lock on motion.json (tools/core/lib/motion-lock.mjs, yt motion lock): taking, waiting, the stale timeout, the holder's
// own name, two processes writing the same file at once, and the yt writers that take it.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { libraryMain } from '../../motion/lib/library/cli.mjs'
import { loadCatalog, recipeFromRequest, saveRecipe } from '../../motion/lib/library/catalog.mjs'
import { copyLibrary } from '../../motion/test/library-copy.mjs'
import { lockPathOf, lockStatus, releaseMotionLock, takeMotionLock, withMotionLock } from '../lib/motion-lock.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MOTION = path.join(HERE, '..', '..', 'motion', 'motion.mjs')
const LIB = path.join(HERE, '..', 'lib', 'motion-lock.mjs')
const folder = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-lock-'))
  fs.writeFileSync(path.join(d, 'video.json'), JSON.stringify({ slug: 'lock-test', title: 'T', pitch: { id: 'lock-1' }, paths: { output: path.join(d, 'out') } }))
  fs.writeFileSync(path.join(d, 'motion.json'), '{"shots":[]}\n')
  return d
}
const yt = (cwd, args, env = {}) => spawnSync(process.execPath, [MOTION, ...args], { cwd, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '', ...env } })

test('a second taker waits, then fails with who holds it; release lets the next one in', () => {
  const d = folder(), f = path.join(d, 'motion.json')
  const release = takeMotionLock(f, { who: 'ann' })
  assert.equal(lockStatus(f).who, 'ann')
  assert.throws(() => takeMotionLock(f, { who: 'bob', waitMs: 50 }), /motion\.json is locked, held by ann/)
  assert.equal(release(), true)
  assert.equal(lockStatus(f), null)
  takeMotionLock(f, { who: 'bob', waitMs: 50 })()
  assert.ok(!fs.existsSync(lockPathOf(f)))
})

test('a lock older than the stale timeout is taken over; the same holder renews its own', () => {
  const d = folder(), f = path.join(d, 'motion.json')
  let t = 1_000_000
  const now = () => t
  takeMotionLock(f, { who: 'ann', now })
  t += 5 * 60_000
  assert.throws(() => takeMotionLock(f, { who: 'bob', waitMs: 0, now }), /locked/)
  takeMotionLock(f, { who: 'ann', now }) // renew
  t += 9 * 60_000
  assert.throws(() => takeMotionLock(f, { who: 'bob', waitMs: 0, now }), /locked/)
  t += 2 * 60_000
  assert.equal(lockStatus(f, { now }).stale, true)
  takeMotionLock(f, { who: 'bob', waitMs: 0, now })
  assert.equal(lockStatus(f, { now }).who, 'bob')
})

test('release by another name is refused, with --force it goes; a free lock says so', () => {
  const d = folder(), f = path.join(d, 'motion.json')
  assert.equal(releaseMotionLock(f, { who: 'x' }), 'free')
  takeMotionLock(f, { who: 'ann' })
  assert.throws(() => releaseMotionLock(f, { who: 'bob' }), /locked by ann/)
  assert.equal(releaseMotionLock(f, { who: 'ann' }), 'released')
  takeMotionLock(f, { who: 'ann' })
  assert.equal(releaseMotionLock(f, { force: true }), 'released')
  assert.equal(lockStatus(f), null)
})

test('withMotionLock frees the lock when the function throws', () => {
  const d = folder(), f = path.join(d, 'motion.json')
  assert.throws(() => withMotionLock(f, () => { throw new Error('boom') }), /boom/)
  assert.equal(lockStatus(f), null)
})

test('two processes changing one file under the lock lose no edit', async () => {
  const d = folder(), f = path.join(d, 'motion.json')
  fs.writeFileSync(f, '{"n":0}\n')
  const code = `import { withMotionLock } from ${JSON.stringify(LIB)}
import fs from 'node:fs'
for (let i = 0; i < 15; i++) withMotionLock(${JSON.stringify(f)}, () => { const j = JSON.parse(fs.readFileSync(${JSON.stringify(f)}, 'utf8')); j.n += 1; fs.writeFileSync(${JSON.stringify(f)}, JSON.stringify(j)) }, { waitMs: 20000 })`
  const run = () => new Promise((res) => { const p = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' }); p.on('close', res) })
  const codes = await Promise.all([run(), run(), run()])
  assert.deepEqual(codes, [0, 0, 0])
  assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).n, 45)
})

test('yt motion lock: take needs a name, status shows the holder, release frees, run holds it around a command', () => {
  const d = folder()
  assert.match(yt(d, ['lock', 'take']).stderr, /say who takes it/)
  assert.equal(yt(d, ['lock', 'take', '--who', 'ann']).status, 0)
  assert.match(yt(d, ['lock', 'status']).stdout, /locked by ann/)
  const other = yt(d, ['lock', 'take', '--who', 'bob', '--wait', '0'])
  assert.equal(other.status, 1)
  assert.match(other.stderr, /locked, held by ann/)
  assert.match(yt(d, ['lock', 'release', '--who', 'bob']).stderr, /locked by ann, not by bob/)
  assert.equal(yt(d, ['lock', 'release', '--who', 'ann']).status, 0)
  assert.match(yt(d, ['lock', 'status']).stdout, /not locked/)
  const r = yt(d, ['lock', 'run', '--who', 'ann', '--', process.execPath, '-e', `console.log(require('fs').existsSync('.motion.json.lock') + ' ' + process.env.YT_MOTION_LOCK_WHO)`])
  assert.equal(r.stdout.trim(), 'true ann')
  assert.match(yt(d, ['lock', 'status']).stdout, /not locked/)
})

test('yt motion use writes under the lock: refused with who holds it, run through by the holder', async () => {
  const lib = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-lock-lib-'))
  copyLibrary(lib)
  const { components } = loadCatalog(lib)
  saveRecipe(lib, recipeFromRequest({ name: 'Pixel intro', target: 'video', lengthSec: 4, components: ['pixel-art', 'dolly-in', 'chiptune-sting'] }, components))
  const d = folder(), f = path.join(d, 'motion.json')
  const use = () => libraryMain('use', ['pixel-intro'], { dir: lib, cwd: d, env: {}, out: () => {}, err: () => {} })
  const env = { ...process.env }
  try {
    process.env.YT_MOTION_LOCK_WAIT_S = '0'
    delete process.env.YT_MOTION_LOCK_WHO
    const release = takeMotionLock(f, { who: 'ann' })
    await assert.rejects(use, /motion\.json is locked, held by ann/)
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).recipe, undefined)
    process.env.YT_MOTION_LOCK_WHO = 'ann'
    assert.equal(await use(), 0)
    assert.equal(JSON.parse(fs.readFileSync(f, 'utf8')).recipe.id, 'pixel-intro')
    assert.equal(lockStatus(f).who, 'ann', 'the holder still holds it')
    release()
    delete process.env.YT_MOTION_LOCK_WHO
    assert.equal(await use(), 0)
    assert.equal(lockStatus(f), null, 'a writer frees the lock it took')
  } finally {
    for (const k of ['YT_MOTION_LOCK_WAIT_S', 'YT_MOTION_LOCK_WHO']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k] }
  }
})
