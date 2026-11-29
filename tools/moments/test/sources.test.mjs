import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { factProblems } from '../../hook/lib/score.mjs'
import { resolveTool } from '../../yt/lib/dispatch.mjs'
import { appendGaps, collectMoments, readTranscript } from '../lib/sources.mjs'
import { mergeMoments, momentId } from '../lib/ids.mjs'
import { transcriptMoments } from '../lib/find.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const FIXTURE = join(here, 'fixtures', 'transcript.jsonl')

test('the transcript adapter reads what it knows and counts what it skips', () => {
  const { entries, skipped } = readTranscript(readFileSync(FIXTURE, 'utf8'))
  assert.deepEqual(skipped, { 'not JSON': 1, 'file-history-snapshot': 1, 'user line without a timestamp': 1 })
  const kinds = transcriptMoments(entries, 'agent').map(m => m.kind)
  for (const k of ['prompt', 'long-run', 'tool-error', 'correction', 'turn-done']) assert.ok(kinds.includes(k), k)
  assert.ok(!transcriptMoments(entries, 'agent').some(m => /helper/.test(m.text)), 'helpers (sidechains) are left out')
})

test('a moment id comes from what the moment is, and a merge keeps every old id', () => {
  const a = { at: '2026-11-09T10:00:00.000Z', side: 'agent', kind: 'prompt', text: 'Build the timer' }
  assert.match(momentId(a), /^m-[0-9a-f]{8}$/)
  assert.equal(momentId(a), momentId({ ...a }))
  assert.notEqual(momentId(a), momentId({ ...a, text: 'Build the clock' }))
  const old = [{ ...a, id: momentId(a), where: [] }, { id: 'm-00000000', at: '2026-11-08T09:00:00.000Z', side: 'obs', kind: 'marker', text: 'from yesterday', where: [] }]
  const b = { at: '2026-11-09T10:05:00.000Z', side: 'agent', kind: 'turn-done', text: 'Done' }
  const merged = mergeMoments(old, [{ ...a, where: ['cast x @ 0:00:01'] }, b].map(m => ({ ...m, id: momentId(m) })))
  assert.deepEqual(merged.map(m => m.id), ['m-00000000', momentId(a), momentId(b)])
  assert.deepEqual(merged[1].where, ['cast x @ 0:00:01'], 'a moment seen again gets its new where')
})

test('a gap row goes into the scratchpad Log table once', () => {
  const pad = '# Scratchpad\n\n## Log\n\n| time | rec offset | what | fix | edit note |\n|---|---|---|---|---|\n| 10:00 | 0:01 | old row | x | y |\n\n## Decisions\n'
  const gap = { id: 'm-12345678', at: '2026-11-09T10:04:00.000Z', side: 'agent', kind: 'correction', text: 'Turns out | it was a string' }
  const once = appendGaps(pad, [gap])
  assert.equal(once.added, 1)
  assert.match(once.text, /\| old row \| x \| y \|\n\| \d\d:\d\d:\d\d \| none \| no footage covers moment m-12345678 \(correction: Turns out \\\| it was a string\) \|/)
  assert.ok(once.text.indexOf('m-12345678') < once.text.indexOf('## Decisions'))
  const twice = appendGaps(once.text, [gap])
  assert.equal(twice.added, 0)
  assert.equal(twice.text, once.text)
  assert.equal(appendGaps('# no log here\n', [gap]).added, 0)
})

function videoFolder() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'yt-moments-')))
  const logs = join(root, 'logs')
  const sessionDir = join(logs, root.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(sessionDir, { recursive: true })
  copyFileSync(FIXTURE, join(sessionDir, 's1.jsonl'))
  const out = join(root, 'out')
  mkdirSync(join(out, 'state'), { recursive: true })
  writeFileSync(join(out, 'state', 'markers.jsonl'), [
    { id: 'k-1', at: '2026-11-09T10:01:00.000Z', name: 'countdown works', chapter: true },
    { id: 'k-2', at: '2026-11-09T10:02:00.000Z', name: 'wrong button', chapter: true },
    { at: '2026-11-09T10:02:05.000Z', void: 'k-2' },
  ].map(l => JSON.stringify(l)).join('\n') + '\n')
  mkdirSync(join(root, 'casts'))
  const start = Date.parse('2026-11-09T10:00:00.000Z') / 1000
  writeFileSync(join(root, 'casts', '2026-11-09-100000-agent.cast'), [JSON.stringify({ version: 3, term: { cols: 80, rows: 24 }, timestamp: start }), JSON.stringify([150, 'o', 'x']), JSON.stringify([60, 'o', 'y'])].join('\n') + '\n')
  writeFileSync(join(root, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: 'p' }, paths: { output: out }, moments: { sessionLogs: logs, footageDirs: [] } }))
  writeFileSync(join(root, 'scratchpad.md'), '# Scratchpad\n\n## Log\n\n| time | rec offset | what | fix | edit note |\n|---|---|---|---|---|\n\n## Decisions\n')
  return root
}

test('collectMoments reads the agent session, live markers and casts, and says where each moment is', () => {
  const root = videoFolder()
  const { config } = loadConfig(root)
  const r = collectMoments({ config, root, since: Date.parse('2026-11-09T09:00:00Z'), until: Date.parse('2026-11-09T12:00:00Z'), run: () => ({ status: 1, stdout: '' }) })
  const texts = r.moments.map(m => `${m.kind}: ${m.text}`)
  assert.ok(texts.includes('marker: countdown works'))
  assert.ok(!texts.some(t => /wrong button/.test(t)), 'a voided marker is not a moment')
  assert.ok(r.moments.every(m => /^m-[0-9a-f]{8}$/.test(m.id)))
  const prompt = r.moments.find(m => m.kind === 'prompt')
  assert.deepEqual(prompt.where, ['cast 2026-11-09-100000-agent.cast @ 0:00:00'])
  const late = r.moments.find(m => m.kind === 'turn-done' && /bell/.test(m.text))
  assert.deepEqual(late.where, [], 'after the cast ended: a gap')
  assert.equal(r.skipped['not JSON'], 1)
})

const yt = join(here, '..', '..', 'yt', 'yt.mjs')
test('yt moments writes moments.json with ids that yt hook check can use, keeps them on a rerun, and logs gaps once', () => {
  assert.deepEqual(resolveTool('moments'), { entry: 'moments/moments.mjs' })
  const root = videoFolder()
  const run = (...a) => spawnSync(process.execPath, [yt, 'moments', '--since', '2026-11-09T09:00:00Z', '--until', '2026-11-09T12:00:00Z', ...a], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: root } })
  const r = run('--gaps')
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /gap/)
  const first = JSON.parse(readFileSync(join(root, 'moments', 'moments.json'), 'utf8'))
  assert.ok(Array.isArray(first) && first.length > 3)
  const ids = new Set(first.map(m => m.id))
  const refs = { evidenceRefs: new Set(), outlierIds: new Set(), momentIds: ids, mode: 'check' }
  assert.deepEqual(factProblems({ id: 'c1', facts: [{ text: 'the timer counts down', ref: `moment:${first[0].id}` }] }, refs), [])
  assert.equal(factProblems({ id: 'c1', facts: [{ text: 'x', ref: 'moment:m-ffffffff' }] }, refs).length, 1)
  const pad1 = readFileSync(join(root, 'scratchpad.md'), 'utf8')
  assert.match(pad1, /no footage covers moment m-/)
  assert.equal(run('--gaps').status, 0)
  const again = JSON.parse(readFileSync(join(root, 'moments', 'moments.json'), 'utf8'))
  assert.deepEqual(again.map(m => m.id), first.map(m => m.id))
  assert.equal(readFileSync(join(root, 'scratchpad.md'), 'utf8'), pad1, 'no gap row twice')
  assert.match(readFileSync(join(root, 'moments', 'moments.md'), 'utf8'), /m-[0-9a-f]{8}/)
})

test('a cast with one bad line (a partial last line) is kept; the bad line is skipped', () => {
  const root = videoFolder()
  const cast = join(root, 'casts', '2026-11-09-100000-agent.cast')
  writeFileSync(cast, readFileSync(cast, 'utf8') + '[3.5, "o", "half a li')
  const { config } = loadConfig(root)
  const r = collectMoments({ config, root, since: Date.parse('2026-11-09T09:00:00Z'), until: Date.parse('2026-11-09T12:00:00Z'), run: () => ({ status: 1, stdout: '' }) })
  assert.deepEqual(r.footage.map(f => [f.name, f.wallMs]), [['cast 2026-11-09-100000-agent.cast', 210_000]])
  assert.deepEqual(r.moments.find(m => m.kind === 'prompt').where, ['cast 2026-11-09-100000-agent.cast @ 0:00:00'], 'no false gap')
})

test('a null block inside message content is skipped and counted, not a crash', () => {
  const lines = [
    { type: 'user', timestamp: '2026-11-09T10:00:00.000Z', entrypoint: 'cli', message: { content: 'Build it' } },
    { type: 'assistant', timestamp: '2026-11-09T10:00:05.000Z', message: { content: [null, { type: 'text', text: 'Turns out it was a string.' }] } },
    { type: 'user', timestamp: '2026-11-09T10:00:06.000Z', message: { content: [null, { type: 'tool_result', tool_use_id: 'x', content: 'ok' }] } },
  ].map(l => JSON.stringify(l)).join('\n')
  const { entries, skipped } = readTranscript(lines)
  assert.equal(skipped['null content block'], 2)
  const kinds = transcriptMoments(entries, 'agent').map(m => m.kind)
  assert.ok(kinds.includes('correction'))
})

test('sessions that do not count as interactive are counted, so a renamed entrypoint is not silent', () => {
  const root = videoFolder()
  const { config } = loadConfig(root)
  config.moments.entrypoints = ['terminal']
  const r = collectMoments({ config, root, since: Date.parse('2026-11-09T09:00:00Z'), until: Date.parse('2026-11-09T12:00:00Z'), run: () => ({ status: 1, stdout: '' }) })
  assert.equal(r.sessions.length, 0)
  assert.equal(r.nonInteractive, 1)
})

test('yt moments prints how many sessions it skipped as not interactive', () => {
  const root = videoFolder()
  const cfg = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8'))
  cfg.moments.entrypoints = ['terminal']
  writeFileSync(join(root, 'video.json'), JSON.stringify(cfg))
  const r = spawnSync(process.execPath, [yt, 'moments', '--since', '2026-11-09T09:00:00Z', '--until', '2026-11-09T12:00:00Z'], { cwd: root, encoding: 'utf8', env: { ...process.env, YT_PROJECT: root } })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /1 session skipped as not interactive/)
})

test('collectMoments reads the capture cards and flags as moments, with their card and flag ids, and the ids stay when a card gets its note', () => {
  const root = videoFolder()
  mkdirSync(join(root, 'capture'))
  const card = { id: 'R1', promptAt: '2026-11-09T15:00:30+05:00', words: 'make the road\nwider', changed: null, state: 'closed' }
  writeFileSync(join(root, 'capture', 'cards.jsonl'), JSON.stringify(card) + '\n' + JSON.stringify({ id: 'R2', promptAt: '2026-11-09T20:00:00+05:00', words: 'outside the window' }) + '\n')
  writeFileSync(join(root, 'capture', 'flags.jsonl'), JSON.stringify({ id: 'F1', at: '2026-11-09T10:01:30.000Z', what: 'the first drive', card: 'R1', storyboard: true, yesAt: null }) + '\n')
  const { config } = loadConfig(root)
  const collect = () => collectMoments({ config, root, since: Date.parse('2026-11-09T09:00:00Z'), until: Date.parse('2026-11-09T12:00:00Z'), run: () => ({ status: 1, stdout: '' })}).moments
  const first = collect()
  const c = first.find(m => m.kind === 'card')
  assert.equal(c.card, 'R1')
  assert.equal(c.side, 'owner')
  assert.equal(c.at, '2026-11-09T10:00:30.000Z')
  assert.equal(c.text, 'R1: make the road wider')
  assert.deepEqual(c.where, ['cast 2026-11-09-100000-agent.cast @ 0:00:30'])
  const f = first.find(m => m.kind === 'flag')
  assert.deepEqual([f.flag, f.card, f.text], ['F1', 'R1', 'F1: the first drive (on the storyboard)'])
  assert.ok(!first.some(m => m.card === 'R2'), 'outside the window')
  writeFileSync(join(root, 'capture', 'cards.jsonl'), JSON.stringify({ ...card, changed: 'wider road', after: 'freezes/R1-after' }) + '\n')
  assert.equal(collect().find(m => m.kind === 'card').id, c.id)
})
