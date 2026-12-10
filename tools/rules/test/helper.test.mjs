import { test } from 'node:test'
import assert from 'node:assert/strict'
import { helperRules, importsOf, withoutLeadSection, withoutOwnerQuotes } from '../lib/helper.mjs'

const AGENTS = '# Rules\n\n## Honesty\n\n- Never invent (owner, 2026-11-23: "drop the check").\n\n## Leading the agents\n\n- Brief every agent.\n\n## Outward text\n\n- No em-dashes.\n'

test('the lead section and the owner quotes are left out for a helper', () => {
  const t = withoutOwnerQuotes(withoutLeadSection(AGENTS))
  assert.ok(!t.includes('Brief every agent'))
  assert.ok(t.includes('- Never invent.'))
  assert.ok(t.includes('- No em-dashes.'))
})

test('imports resolve against the video folder', () => {
  assert.deepEqual(importsOf('@/f/AGENTS.md\n@AGENTS.md\nnot an import\n', '/v'), ['/f/AGENTS.md', '/v/AGENTS.md'])
})

test('a helper gets the imported files in order; the voice file only with --voice', () => {
  const files = { '/f/AGENTS.md': AGENTS, '/f/channels/c/rules.md': '- channel rule', '/f/channels/c/voice.md': '- voice rule', '/v/AGENTS.md': '- video note' }
  const opts = { root: '/v', instructions: '@/f/AGENTS.md\n@/f/channels/c/rules.md\n@/f/channels/c/voice.md\n@AGENTS.md\n', foundationRoot: '/f', read: (f) => files[f], exists: (f) => f in files }
  const t = helperRules(opts)
  assert.ok(t.indexOf('channel rule') < t.indexOf('video note'))
  assert.ok(!t.includes('Brief every agent'))
  assert.ok(!t.includes('- voice rule'))
  assert.ok(t.includes('- video note'))
  assert.ok(helperRules({ ...opts, voice: true }).includes('- voice rule'))
})
