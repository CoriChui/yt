// The critic-then-rewrite writer step, with the model calls mocked.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { criticRewrite } from '../lib/critic.mjs'
import { parseWriter } from '../lib/bakeoff.mjs'

const RT = runtimeName()
const v = (id, text) => ({ id, text, facts: ['f'] })

test('parseWriter: critic effort then rewrite effort', () => {
  const w = parseWriter(`${RT}:${RT}-model@high>low`)
  assert.equal(w.criticEffort, 'high')
  assert.equal(w.effort, 'low')
  assert.equal(parseWriter('codex:gpt-x@high>low'), null)
  assert.equal(parseWriter(`${RT}:m@high>nope`), null)
})

test('criticRewrite: the critic flags at high, only flagged lines are rewritten at low', async () => {
  const calls = []
  const call = async ({ effort, system, user }) => {
    calls.push(effort)
    if (/critic/.test(system)) return 'sure: {"flags":[{"id":"b","why":"flat"},{"id":"zzz","why":"unknown id"}]}'
    assert.equal(JSON.parse(user).line, 'Long flat line here.')
    return '"Short fix."'
  }
  const lines = new Map([['A', [v('a', 'Fine one.'), v('b', 'Long flat line here.')]], ['B', []]])
  const r = await criticRewrite({ lines, beats: [{ label: 'A', facts: ['x'] }], call, criticEffort: 'high', rewriteEffort: 'low' })
  assert.deepEqual(calls, ['high', 'low'])
  assert.equal(r.flagged, 1)
  assert.equal(r.rewritten, 1)
  assert.deepEqual(r.lines.get('A').map((x) => x.text), ['Fine one.', 'Short fix.'])
  assert.equal(r.lines.get('A')[1].id, 'b')
})

test('criticRewrite: a failing call or a too-long rewrite keeps the line', async () => {
  const bad = await criticRewrite({ lines: new Map([['A', [v('a', 'Keep.')]]]), beats: [], call: async () => { throw new Error('down') }, criticEffort: 'high', rewriteEffort: 'low' })
  assert.equal(bad.lines.get('A')[0].text, 'Keep.')
  const long = await criticRewrite({ lines: new Map([['A', [v('a', 'Keep.')]]]), beats: [], call: async ({ system }) => (/critic/.test(system) ? '{"flags":[{"id":"a","why":"x"}]}' : 'This is far too long a rewrite now'), criticEffort: 'high', rewriteEffort: 'low' })
  assert.equal(long.lines.get('A')[0].text, 'Keep.')
})

test('parseWriter: a mixed writer names backend, model and effort per step', () => {
  const w = parseWriter(`mix:codex:gpt-6.3-astra@low/${RT}:${RT}-opus@high/codex:gpt-6.3-astra@low`)
  assert.equal(w.kind, 'mix')
  assert.deepEqual(w.draft, { kind: 'codex', model: 'gpt-6.3-astra', effort: 'low' })
  assert.deepEqual(w.critic, { kind: 'runtime', model: `${RT}-opus`, effort: 'high' })
  assert.deepEqual(w.rewrite, { kind: 'codex', model: 'gpt-6.3-astra', effort: 'low' })
  assert.equal(parseWriter('mix:codex:a@low/codex:b@high'), null)
  assert.equal(parseWriter('mix:codex:a@low/codex:b@nope/codex:c'), null)
  assert.equal(parseWriter('mix:codex/codex:b/codex:c'), null)
})

test('criticRewrite: the call gets the step, and the prompts carry the shared rules and allow quotes', async () => {
  const seen = []
  const call = async ({ step, system }) => {
    seen.push([step, system])
    return step === 'critic' ? '{"flags":[{"id":"a","why":"flat"}]}' : 'Fix.'
  }
  await criticRewrite({ lines: new Map([['A', [v('a', 'A longer flat line.')]]]), beats: [], call, criticEffort: 'high', rewriteEffort: 'low' })
  assert.deepEqual(seen.map((x) => x[0]), ['critic', 'rewrite'])
  for (const [, system] of seen) {
    assert.match(system, /your own reaction to what happened are welcome/)
    assert.match(system, /Patterns from the top outlier videos/)
    assert.doesNotMatch(system, /no direct speech/i)
  }
})

test('jsonIn: a reply with a second object or a note after the JSON still parses the first', async () => {
  const { jsonIn } = await import('../lib/model-call.mjs')
  assert.deepEqual(jsonIn('{"a":1}\n\n{"note":"x"}'), { a: 1 })
  assert.deepEqual(jsonIn('Here: {"a":"} brace"} done {not json}'), { a: '} brace' })
  assert.throws(() => jsonIn('{nope} {also nope}'), /does not parse/)
})
