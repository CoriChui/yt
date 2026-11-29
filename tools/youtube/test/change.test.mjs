// One change from preview to yes: --preview prints and sends nothing, with no terminal and no prompt; without it the
// typed yes is needed, and a no sends nothing; --yes (owner 2026-11-29) answers for them, with or without a terminal.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runChange } from '../lib/confirm.mjs'

function plan() {
  const p = { lines: ['title:', '- a', '+ b'], applied: 0 }
  p.apply = async () => { p.applied++ }
  return p
}

test('--preview prints the change and exits without a terminal, a prompt or a call', async () => {
  const p = plan()
  const out = []
  const r = await runChange(p, { preview: true, isTTY: false, ask: () => assert.fail('asked'), log: (m) => out.push(m) })
  assert.equal(r, 'preview')
  assert.equal(p.applied, 0)
  assert.deepEqual(out, ['title:', '- a', '+ b', 'preview only: nothing was sent'])
})

test('without --preview: no terminal refuses, a no sends nothing, a yes applies', async () => {
  const p = plan()
  await assert.rejects(runChange(p, { preview: false, isTTY: false, ask: async () => true, log: () => {} }), /terminal/)
  assert.equal(await runChange(p, { preview: false, isTTY: true, ask: async () => false, log: () => {} }), 'no')
  assert.equal(p.applied, 0)
  assert.equal(await runChange(p, { preview: false, isTTY: true, ask: async () => true, log: () => {} }), 'done')
  assert.equal(p.applied, 1)
})

test('--yes applies without a terminal and without asking, and still prints the change first', async () => {
  const p = plan()
  const out = []
  const r = await runChange(p, { preview: false, yes: true, isTTY: false, ask: () => assert.fail('asked'), log: (m) => out.push(m) })
  assert.equal(r, 'done')
  assert.equal(p.applied, 1)
  assert.deepEqual(out, ['title:', '- a', '+ b', 'done'])
})
