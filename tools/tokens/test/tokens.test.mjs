import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { cost, main, projectSlug, scanFile, collectFiles } from '../tokens.mjs'

const line = (id, ts, u) => JSON.stringify({ type: 'assistant', timestamp: ts, message: { id, usage: u } })

function fixture() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tokens-'))
  const slug = projectSlug('/tmp/my video')
  const root = path.join(home, `.${runtimeName()}`, 'projects', slug)
  fs.mkdirSync(path.join(root, 'abc', 'subagents'), { recursive: true })
  fs.mkdirSync(path.join(root, 'abc', 'workflows', 'w1'), { recursive: true })
  const u = { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 100000, cache_creation_input_tokens: 1000 }
  fs.writeFileSync(path.join(root, 'abc.jsonl'), [line('m1', '2026-11-01T10:00:00Z', u), line('m1', '2026-11-01T10:00:01Z', u), line('m2', '2026-11-02T10:00:00Z', u), 'not json'].join('\n'))
  fs.writeFileSync(path.join(root, 'abc', 'subagents', 'agent-x.jsonl'), line('a1', '2026-11-02T11:00:00Z', u))
  fs.writeFileSync(path.join(root, 'abc', 'subagents', 'agent-x.meta.json'), JSON.stringify({ description: 'editor' }))
  fs.writeFileSync(path.join(root, 'abc', 'workflows', 'w1', 'step.jsonl'), line('w1', '2026-11-02T12:00:00Z', u))
  return { home, root }
}

test('slug turns every non letter or digit into a dash', () => {
  assert.equal(projectSlug('/Users/a b/Desktop/web/video-editing'), '-Users-a-b-Desktop-web-video-editing')
  assert.equal(projectSlug('/tmp/x_y.z'), '-tmp-x-y-z')
})

test('cost weights input 1, write 1.25, read 0.1, output 5', () => {
  assert.equal(cost({ input_tokens: 100, cache_creation_input_tokens: 100, cache_read_input_tokens: 1000, output_tokens: 10 }), 100 + 125 + 100 + 50)
})

test('a message id is counted once, bad lines are skipped, --since drops older ones', () => {
  const { root } = fixture()
  const r = scanFile(path.join(root, 'abc.jsonl'), '')
  assert.equal(r.n, 2)
  assert.equal(r.tot.cache_read_input_tokens, 200000)
  assert.equal(scanFile(path.join(root, 'abc.jsonl'), '2026-11-02').n, 1)
})

test('collectFiles finds main, subagent and workflow transcripts', () => {
  const { root } = fixture()
  assert.equal(collectFiles(root).length, 3)
})

test('main prints totals, the split, top rows, the rule of thumb and the handoff folder', () => {
  const { home } = fixture()
  const out = []
  main(['--project', '/tmp/my video', '--top', '2'], { home, log: (s) => out.push(s) })
  const text = out.join('\n')
  assert.match(text, /3 transcripts, 4 messages/)
  assert.match(text, /main sessions \d+% . agents \d+%/)
  assert.match(text, /~ *100k context\/msg/)
  assert.match(text, /rule of thumb/)
  assert.match(text, /handoffs[\\/]my video/)
  assert.match(text, /agent: editor/)
})

test('main says so when there are no transcripts', () => {
  assert.throws(() => main(['--project', '/tmp/none'], { home: os.tmpdir(), log() {} }), /no transcripts/)
})

test('usageOf returns weighted cost, message count and times, or null with no transcripts', async () => {
  const { usageOf } = await import('../tokens.mjs')
  const { home } = fixture()
  const u = usageOf('/tmp/my video', { home })
  assert.ok(u.messages >= 2)
  assert.ok(u.weighted > 0)
  assert.equal(u.times.length, u.messages)
  assert.equal(usageOf('/tmp/nothing-here-xyz', { home }), null)
})
