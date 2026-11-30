import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkFlow } from '../lib/checks.mjs'
import { renderHooks } from '../../install/lib/render.mjs'

const hooksText = renderHooks({ nodePath: '/n', guardPath: '/x/hooks/guard.mjs' })

test('flow off is ok with nothing wired', () => assert.deepEqual(checkFlow({ flow: null }), { ...checkFlow({}), level: 'ok' }))
test('flow on with every hook wired is ok, and says when it drives', () => {
  assert.equal(checkFlow({ flow: {} }, { hooksText }).level, 'ok')
  assert.match(checkFlow({ flow: { drive: true } }, { hooksText }).detail, /sends a session on/)
})
test('flow on with a hook missing, or no hooks file, warns and says what to run', () => {
  const h = JSON.parse(hooksText)
  delete h.hooks.Stop
  const c = checkFlow({ flow: {} }, { hooksText: JSON.stringify(h) })
  assert.equal(c.level, 'warn')
  assert.match(c.detail, /not wired: stop$/)
  assert.match(c.fix, /\.\/install/)
  assert.equal(checkFlow({ flow: {} }).level, 'warn')
})
