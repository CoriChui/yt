// The owner's per-video exception to the vendor name rule: privacy.allowVendorName in the video's own video.json.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT, rtPaths, runtimeName } from '../lib/foundation.mjs'
import { vendorNameException } from '../lib/vendor-exception.mjs'
import { findBannedWord } from '../lib/text-rules.mjs'
import { validate } from '../lib/validate.mjs'

const ALLOW = { why: 'the owner named it', date: '2026-11-18' }
function video(over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'yt-vendor-'))
  writeFileSync(join(dir, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'abc' }, ...over }))
  return dir
}

test('no exception without the key, with the note and problem empty', () => {
  const dir = video()
  try {
    assert.deepEqual(vendorNameException(dir), { on: false, note: null, problem: null })
    assert.deepEqual(vendorNameException(null), { on: false, note: null, problem: null })
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the key in the video\'s own video.json turns it on and the note carries the why and date', () => {
  const dir = video({ privacy: { allowVendorName: ALLOW } })
  try {
    const e = vendorNameException(dir)
    assert.equal(e.on, true)
    assert.equal(e.problem, null)
    assert.match(e.note, /the owner named it/)
    assert.match(e.note, /2026-11-18/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('a blank why or date keeps the rule and names the problem', () => {
  for (const bad of [{ why: '', date: '2026-11-18' }, { why: 'x', date: '' }, { why: 'x' }, true]) {
    const dir = video({ privacy: { allowVendorName: bad } })
    try {
      const e = vendorNameException(dir)
      assert.equal(e.on, false)
      assert.ok(e.problem, JSON.stringify(bad))
    } finally { rmSync(dir, { recursive: true, force: true }) }
  }
})

test('it never works in the foundation checkout, even with the key in a video.json there', () => {
  assert.equal(vendorNameException(FOUNDATION_ROOT).on, false)
  const dir = video({ privacy: { allowVendorName: ALLOW } })
  try {
    mkdirSync(join(dir, 'tools', 'core', 'lib'), { recursive: true })
    writeFileSync(join(dir, 'tools', 'core', 'lib', 'foundation.mjs'), '')
    const e = vendorNameException(dir)
    assert.equal(e.on, false)
    assert.match(e.problem, /foundation/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('the schema wants why and a date', () => {
  const v = (allowVendorName) => validate('video', { slug: 'v', title: 'V', pitch: { id: 'abc' }, privacy: { allowVendorName } }).filter((m) => m.includes('privacy'))
  assert.deepEqual(v(ALLOW), [])
  assert.notDeepEqual(v({ why: 'x' }), [])
  assert.notDeepEqual(v({ why: 'x', date: 'today' }), [])
  assert.notDeepEqual(v(true), [])
})

test('findBannedWord with the exception leaves the product name alone and still finds the instructions file name', () => {
  const rt = runtimeName()
  const file = rtPaths().instructionsFileName
  assert.equal(findBannedWord(`a ${rt} entry`).length, 1)
  assert.deepEqual(findBannedWord(`a ${rt} entry`, { allowVendorName: true }), [])
  assert.equal(findBannedWord(`see ${file} here`, { allowVendorName: true }).length, 1)
  assert.equal(findBannedWord(`see ${file.toLowerCase()} here`, { allowVendorName: true }).length, 1)
})
