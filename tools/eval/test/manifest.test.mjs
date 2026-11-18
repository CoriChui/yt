import assert from 'node:assert/strict'
import test from 'node:test'

import { FULL_HASH_LIMIT, buildManifest, checkManifest } from '../lib/manifest.mjs'

const MB = 1024 * 1024
const fakes = (sizes, { mtimeMs = 1000, hashes = {} } = {}) => ({
  stat: (f) => {
    if (!(f in sizes)) throw new Error('ENOENT')
    return { size: sizes[f], mtimeMs }
  },
  hash: (f, mode) => hashes[f] ?? `${mode}:${f}`,
})

test('small file gets a full hash, big file gets edge hashes', () => {
  const io = fakes({ '/a/small.mp4': 10 * MB, '/a/big.mp4': 60 * MB })
  const m = buildManifest(['/a/small.mp4', '/a/big.mp4'], io)
  const [small, big] = m.files
  assert.equal(FULL_HASH_LIMIT, 50 * MB)
  assert.equal(small.full, true)
  assert.equal(small.hash, 'full:/a/small.mp4')
  assert.equal(big.full, false)
  assert.equal(big.hash, 'edges:/a/big.mp4')
  assert.deepEqual({ size: small.size, mtimeMs: small.mtimeMs, path: small.path }, { size: 10 * MB, mtimeMs: 1000, path: '/a/small.mp4' })
})

test('a missing file is listed as missing, a re-render with the same name as changed', () => {
  const sizes = { '/a/gone.mp4': 5 * MB, '/a/render.mp4': 5 * MB, '/a/big.mp4': 60 * MB }
  const m = buildManifest(Object.keys(sizes), fakes(sizes))
  // gone.mp4 is deleted, render.mp4 is rendered again with other content, big.mp4 keeps its edges but is touched later
  const now = fakes({ '/a/render.mp4': 5 * MB, '/a/big.mp4': 60 * MB }, { mtimeMs: 2000, hashes: { '/a/render.mp4': 'full:other' } })
  assert.deepEqual(checkManifest(m, now), { missing: ['/a/gone.mp4'], changed: ['/a/render.mp4', '/a/big.mp4'] })
})

test('a re-render that changes the size is changed even when the hash is not read', () => {
  const m = buildManifest(['/a/x.mp4'], fakes({ '/a/x.mp4': 5 * MB }))
  const r = checkManifest(m, { stat: () => ({ size: 6 * MB, mtimeMs: 1000 }), hash: () => { throw new Error('not needed') } })
  assert.deepEqual(r, { missing: [], changed: ['/a/x.mp4'] })
})

test('checkManifest on an unchanged set returns empty lists', () => {
  const sizes = { '/a/small.mp4': 10 * MB, '/a/big.mp4': 60 * MB }
  const io = fakes(sizes)
  assert.deepEqual(checkManifest(buildManifest(Object.keys(sizes), io), io), { missing: [], changed: [] })
})

test('a file missing at snapshot time is recorded, stays quiet while absent, and is changed when it appears', () => {
  const io = fakes({ '/a/here.mp4': 5 * MB })
  const m = buildManifest(['/a/here.mp4', '/a/absent.mp4'], io)
  assert.deepEqual(m.files[1], { path: '/a/absent.mp4', missing: true })
  assert.deepEqual(checkManifest(m, io), { missing: [], changed: [] })
  assert.deepEqual(checkManifest(m, fakes({ '/a/here.mp4': 5 * MB, '/a/absent.mp4': 1 * MB })), { missing: [], changed: ['/a/absent.mp4'] })
})
