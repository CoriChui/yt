import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checklist, parseArgs, verdictProblems } from '../core.mjs'

test('accepts a range or a part, and rejects incomplete and conflicting ranges', () => {
  assert.deepEqual(parseArgs(['run', '--from', '1', '--to', '2']), { video: null, part: null, from: 1, to: 2 })
  assert.equal(parseArgs(['run', '--part', 'intro']).part, 'intro')
  for (const a of [['run', '--from', '1'], ['run', '--from', '2', '--to', '1'], ['run', '--part', 'a', '--from', '1', '--to', '2'], ['run', '--video'], ['run', '--unknown', 'x']]) assert.throws(() => parseArgs(a))
})

test('collects rules from each source and validates complete answers', () => {
  const rules = checklist({ rules: '- One\n  continued', requirements: '- Two', videoRules: '- Three' })
  assert.deepEqual(rules.map(r => r.id), ['qa:1', 'shot:1', 'video:1'])
  assert.equal(rules[0].text, 'One continued')
  const verdicts = rules.map(r => ({ id: r.id, verdict: 'pass', frame: '0.png', reason: 'Clear' }))
  assert.deepEqual(verdictProblems({ verdicts }, rules, ['0.png']), [])
  verdicts[0].frame = 'missing.png'
  verdicts.pop()
  assert.equal(verdictProblems({ verdicts }, rules, ['0.png']).length, 2)
})

test('a pass judged from the text alone may carry no frame; a fail or a wrong frame may not', () => {
  const rules = checklist({ rules: '- One' })
  const v = (o) => ({ verdicts: [{ id: 'qa:1', reason: 'ok', ...o }] })
  assert.deepEqual(verdictProblems(v({ verdict: 'pass', frame: null, needsFrame: false }), rules, ['0.png']), [])
  assert.equal(verdictProblems(v({ verdict: 'fail', frame: null, needsFrame: false }), rules, ['0.png']).length, 1)
  assert.equal(verdictProblems(v({ verdict: 'pass', frame: 'qa:1', needsFrame: false }), rules, ['0.png']).length, 1)
})
