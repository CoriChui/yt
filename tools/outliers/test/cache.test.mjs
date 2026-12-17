import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import path from 'node:path'
import { channelCacheFile } from '../lib/cache.mjs'
import { WINDOWS } from '../lib/windows.mjs'

// The formula outliers.mjs used inline before it moved into cache.mjs.
const key = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12)
const old = (dir, url, limit) => path.join(dir, `channel-${key(url + (limit ?? 'all'))}.json`)

test('channelCacheFile keeps the file names outliers.mjs wrote before', () => {
  const url = 'https://www.youtube.com/channel/UCx'
  assert.equal(channelCacheFile('/c', url, 35), old('/c', url, 35))
  assert.equal(channelCacheFile('/c', url, null), old('/c', url, null))
  assert.match(path.basename(channelCacheFile('/c', url, 35)), /^channel-[0-9a-f]{12}\.json$/)
})

test('the today window is the last day', () => {
  assert.equal(WINDOWS.today.days, 1)
  assert.equal(WINDOWS.today.sp, 'CAMSBAgCEAE%3D')
})
