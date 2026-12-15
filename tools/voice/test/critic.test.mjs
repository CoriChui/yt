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

test('parseArgs: shared critic mode names the draft plus the rewriters as the writers', async () => {
  const { parseArgs } = await import('../lib/bakeoff.mjs')
  const fail = (m) => { throw new Error(m) }
  const o = parseArgs(['--shared-critic', `${RT}:opus@high`, '--rewriters', `codex:astra,${RT}:sonnet@low`, '--beats', '1,2'], fail)
  assert.deepEqual(o.writers, ['draft', 'codex:astra', `${RT}:sonnet@low`])
  assert.throws(() => parseArgs(['--shared-critic', `${RT}:opus@high`], fail), /go together/)
  assert.throws(() => parseArgs(['--shared-critic', 'codex:x@nope', '--rewriters', 'codex:y'], fail), /no critic/)
})

test('sharedWriter: one critic pass is shared, each rewriter fixes only the flagged lines, the draft stays', async () => {
  const { sharedWriter, costOf } = await import('../bakeoff.mjs')
  const seen = []
  const ask = async (o) => {
    seen.push(o.backend + ':' + (o.model ?? o.codexModel))
    if (/critic/.test(o.system)) return { text: '{"flags":[{"id":"b","why":"flat"}]}' }
    return { text: `fixed by ${o.model ?? o.codexModel}` }
  }
  const draft = { beats: [{ label: 'A', versions: [v('old', 'older'), v('a', 'Fine one.')] }, { label: 'B', versions: [v('b', 'Long flat line is here.')] }] }
  const s = sharedWriter({ draft, beats: [], critic: { kind: 'runtime', model: 'opus', effort: 'high' }, rewriters: [{ name: 'x', kind: 'codex', model: 'astra', effort: 'low' }, { name: 'y', kind: 'runtime', model: 'sonnet', effort: 'low' }], ask })
  const labels = ['A', 'B']
  const [d, x, y] = await Promise.all([s.write('draft', labels), s.write('x', labels), s.write('y', labels)])
  assert.equal(d.lines.get('B')[0].text, 'Long flat line is here.')
  assert.deepEqual(x.lines.get('A').map((q) => q.text), ['Fine one.'])
  assert.equal(x.lines.get('B')[0].text, 'fixed by astra')
  assert.equal(y.lines.get('B')[0].text, 'fixed by sonnet')
  assert.equal(seen.filter((q) => q === 'default:opus').length, 2)
  assert.deepEqual(s.tallies.get('critic').calls, { claude: 2, codex: 0 })
  assert.deepEqual(s.tallies.get('x').calls, { claude: 0, codex: 1 })
  assert.ok(costOf('gpt-6.3-astra', s.tallies.get('x')) > 0)
  assert.equal(costOf('mystery', s.tallies.get('x')), null)
})
