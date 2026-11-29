import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkCapture } from '../lib/checks.mjs'

const wired = JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'node /x/hooks/guard.mjs prompt' }] }] } })
const has = (...files) => (p) => files.includes(p)

test('capture: final says off, whatever else is set', () => {
  const c = checkCapture({ capture: 'final' }, '/v', { exists: has(), hooksText: null })
  assert.equal(c.level, 'ok')
  assert.match(c.detail, /off \(capture: final\)/)
})

test('capture: build with no tracked paths warns, and so does a static kind with no build command', () => {
  const none = checkCapture({ capture: 'build' }, '/v', { exists: has(), hooksText: wired })
  assert.equal(none.level, 'warn')
  assert.match(none.detail, /capture\.freeze\.paths is empty/)
  assert.match(none.fix, /capture: "final"/)
  const stat = checkCapture({ capture: { mode: 'build', freeze: { kind: 'static', paths: ['world'] } } }, '/v', { exists: has('/v/world'), hooksText: wired })
  assert.equal(stat.level, 'warn')
  assert.match(stat.detail, /static kind but capture\.freeze\.build is not set/)
})

test('capture: a tracked path that is not there warns by name', () => {
  const c = checkCapture({ capture: { freeze: { paths: ['world', '/abs/game'] } } }, '/v', { exists: has('/v/world'), hooksText: wired })
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /\/abs\/game is not there/)
  assert.doesNotMatch(c.detail, /world is not there/)
})

test('capture: build with the prompt hook unwired warns; wired and tracked is ok', () => {
  const cfg = { capture: { freeze: { paths: ['world'] } } }
  const unwired = checkCapture(cfg, '/v', { exists: has('/v/world'), hooksText: JSON.stringify({ hooks: {} }) })
  assert.equal(unwired.level, 'warn')
  assert.match(unwired.detail, /prompt hook is not wired/)
  assert.match(unwired.fix, /\.\/install/)
  const good = checkCapture(cfg, '/v', { exists: has('/v/world'), hooksText: wired })
  assert.equal(good.level, 'ok')
  assert.match(good.detail, /build: copy freezes of world/)
  // no hooks.json to read (not installed yet) is said too
  assert.match(checkCapture(cfg, '/v', { exists: has('/v/world'), hooksText: null }).detail, /prompt hook is not wired/)
})
