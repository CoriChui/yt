// short-overlay-missing: a Short's built timeline must carry its text overlay (V2) unless the Short turns it off.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { shortOverlayProblem } from '../lib/short-overlay.mjs'

const short = (overlay) => ({ short: { name: 's' }, shorts: { captions: overlay === undefined ? {} : { overlay } }, captions: { overlay: true } })

test('a Short built with --no-captions, with its overlay not turned off, is a problem', () => {
  const p = shortOverlayProblem({ config: short(), noCaptions: true, captions: null })
  assert.match(p, /short-overlay-missing/)
  assert.match(p, /shorts\.captions\.overlay/)
})

test('a Short with its overlay turned off on purpose is let through', () => {
  assert.equal(shortOverlayProblem({ config: short(false), noCaptions: true, captions: null }), null)
})

test('a Short whose timeline got its overlay is fine', () => {
  assert.equal(shortOverlayProblem({ config: short(), noCaptions: false, captions: { file: 'x.mov' } }), null)
})

test('a long video is never held to it', () => {
  assert.equal(shortOverlayProblem({ config: { captions: { overlay: false } }, noCaptions: true, captions: null }), null)
})
