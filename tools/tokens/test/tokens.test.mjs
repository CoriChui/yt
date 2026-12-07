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

const MIN = 60e3
const at = (base, min) => new Date(Date.parse(base) + min * MIN).toISOString()
const msg = (id, ts, model, u, extra = {}) => JSON.stringify({ type: 'assistant', timestamp: ts, ...extra, message: { id, model, usage: u } })
const tmpFile = (name, text) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tokens-s-'))
  const f = path.join(dir, name)
  fs.writeFileSync(f, text)
  return f
}

test('a transcript with a line far over the chunk size is streamed without crashing and its numbers are right', async () => {
  const { scanFile: scan } = await import('../tokens.mjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-tokens-big-'))
  const f = path.join(dir, 'big.jsonl')
  const fd = fs.openSync(f, 'w')
  const u = { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 }
  fs.writeSync(fd, msg('a', '2026-11-01T10:00:00Z', 'm-opus-5-5', u) + '\n')
  // One 40 MB tool result line, then plenty of filler lines, then a last message after the chunk boundaries.
  fs.writeSync(fd, JSON.stringify({ type: 'user', timestamp: '2026-11-01T10:01:00Z', pad: 'x'.repeat(40 << 20) }) + '\n')
  const filler = JSON.stringify({ type: 'user', timestamp: '2026-11-01T10:02:00Z', pad: 'y'.repeat(1 << 20) }) + '\n'
  for (let i = 0; i < 40; i++) fs.writeSync(fd, filler)
  fs.writeSync(fd, msg('b', '2026-11-01T10:03:00Z', 'm-opus-5-5', u) + '\n')
  fs.closeSync(fd)
  const r = scan(f, '', { chunkBytes: 4 << 20, maxLineBytes: 8 << 20 })
  assert.equal(r.n, 2)
  assert.equal(r.tot.output_tokens, 4)
  assert.equal(r.tot.cache_read_input_tokens, 6)
})

test('a line cut at a chunk edge still parses', async () => {
  const { scanFile: scan } = await import('../tokens.mjs')
  const u = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 1, cache_creation_input_tokens: 1 }
  const text = Array.from({ length: 200 }, (_, i) => msg(`m${i}`, at('2026-11-01T10:00:00Z', i), 'm-sonnet-5-5', u)).join('\n')
  const f = tmpFile('edge.jsonl', text)
  assert.equal(scan(f, '', { chunkBytes: 1000 }).n, 200)
})

test('dollars use each model price, cache reads at the model rate', async () => {
  const { dollarsOf } = await import('../tokens.mjs')
  const M = 1e6
  const t = { input_tokens: M, cache_creation_input_tokens: M, cache_read_input_tokens: M, output_tokens: M }
  const opus55 = dollarsOf('m-opus-5-5', t)
  assert.equal(+opus55.toFixed(4), 4 + 5 + 0.2 + 20)
  const sonnet55 = dollarsOf('m-sonnet-5-5-20261001', t)
  assert.equal(+sonnet55.toFixed(4), 2 + 2.5 + 0.1 + 10)
  assert.equal(+dollarsOf('m-fable-5-2', t).toFixed(4), 8 + 10 + 0.2 + 40)
  assert.equal(dollarsOf('m-mystery-9', t), null)
})

test('one hour cache writes are priced at the 1h rate when the transcript splits them', async () => {
  const { dollarsOf } = await import('../tokens.mjs')
  const t = { input_tokens: 0, cache_creation_input_tokens: 2e6, cache_read_input_tokens: 0, output_tokens: 0, ephemeral_1h_input_tokens: 1e6 }
  assert.equal(+dollarsOf('m-opus-5-5', t).toFixed(4), 5 + 8)
})

test('haiku 5.5 uses the higher price for a prompt over 100k tokens', async () => {
  const { dollarsOf } = await import('../tokens.mjs')
  const small = dollarsOf('m-haiku-5-5', { input_tokens: 1e6, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }, { prompt: 50e3 })
  const big = dollarsOf('m-haiku-5-5', { input_tokens: 1e6, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, output_tokens: 0 }, { prompt: 150e3 })
  assert.equal(+small.toFixed(4), 0.1)
  assert.equal(+big.toFixed(4), 0.5)
})

test('scanFile counts compactions, cache re-writes after idle gaps, active time and dollars', async () => {
  const { scanFile: scan } = await import('../tokens.mjs')
  const base = '2026-11-01T10:00:00Z'
  const w = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000 }
  const r0 = { input_tokens: 0, output_tokens: 1000000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const f = tmpFile('act.jsonl', [
    msg('a', at(base, 0), 'm-opus-5-5', w),
    JSON.stringify({ type: 'user', timestamp: at(base, 2) }),
    msg('b', at(base, 4), 'm-opus-5-5', r0),
    JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: at(base, 5), compactMetadata: { preTokens: 150000 } }),
    msg('c', at(base, 20), 'm-opus-5-5', w),
    msg('d', at(base, 21), 'm-opus-5-5', w),
  ].join('\n'))
  const r = scan(f)
  assert.equal(r.compactions, 1)
  assert.equal(r.compactTokens, 150000)
  assert.equal(r.rewrites.n, 1)
  assert.equal(r.rewrites.tokens, 1000)
  // spans: 0-4 and 20-21, so 5 minutes active
  assert.equal(r.active, 5 * MIN)
  assert.equal(r.spans.length, 2)
  assert.equal(+r.dollars.toFixed(6), +(20 + (3000 * 5) / 1e6).toFixed(6))
  assert.deepEqual(r.unpriced, {})
})

test('a model with no confirmed price is reported, not guessed', async () => {
  const { scanFile: scan } = await import('../tokens.mjs')
  const u = { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const r = scan(tmpFile('u.jsonl', msg('a', '2026-11-01T10:00:00Z', 'm-mystery-9', u)))
  assert.equal(r.dollars, 0)
  assert.equal(r.unpriced['m-mystery-9'], 1)
})

test('unionMs merges active spans of parallel agents into wall clock time', async () => {
  const { unionMs } = await import('../tokens.mjs')
  const a = [[0, 10 * MIN]]
  const b = [[5 * MIN, 12 * MIN], [60 * MIN, 61 * MIN]]
  assert.equal(unionMs([a, b]), 12 * MIN + 1 * MIN)
})

test('main prints dollars, compactions, re-writes and active hours', () => {
  const { home } = fixture()
  const out = []
  main(['--project', '/tmp/my video'], { home, log: (s) => out.push(s) })
  const text = out.join('\n')
  assert.match(text, /compactions \d+/)
  assert.match(text, /cache re-writes after idle/)
  assert.match(text, /active .* h wall clock/)
  assert.match(text, /weighted [\d,]+ /)
})

test('--all sums every project, most expensive first, with the agents and the 150k+ share', () => {
  const { home } = fixture()
  const other = path.join(home, `.${runtimeName()}`, 'projects', projectSlug('/tmp/small'))
  fs.mkdirSync(other, { recursive: true })
  fs.writeFileSync(path.join(other, 's.jsonl'), line('z1', '2026-11-03T10:00:00Z', { input_tokens: 10, output_tokens: 1 }))
  const out = []
  main(['--all'], { home, log: (s) => out.push(s) })
  assert.match(out[0], /^2 projects \. about \$\d+ at API prices \. agents \d+% \. transcripts at 150k\+ context per message 0%$/)
  assert.match(out[1], /tmp-my-video$/)
  assert.match(out[2], /tmp-small$/)
})
