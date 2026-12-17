import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { loadRubric, rubricField } from '../lib/records.mjs'
import { refsConfig } from '../lib/paths.mjs'
import { createRequire } from 'node:module'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const Ajv = createRequire(import.meta.url)('ajv')
const here = path.dirname(fileURLToPath(import.meta.url))
const YT = path.join(here, '..', '..', 'yt', 'yt.mjs')

test('rubric: unique ids, a v on every field, a question on every model field', () => {
  const r = loadRubric()
  assert.equal(r.version, 2)
  const ids = r.fields.map((f) => f.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const f of r.fields) {
    assert.ok(Number.isInteger(f.v) && f.v >= 1, `${f.id} v`)
    assert.ok(['tool', 'model', 'deep'].includes(f.source), `${f.id} source`)
    assert.ok(['number', 'bool', 'oneof', 'list', 'text'].includes(f.type), `${f.id} type`)
    if (f.source === 'model') assert.ok(f.question, `${f.id} has no question`)
  }
})

test('rubric: every oneof ends with unclear (peak_kinds too); hook_family resolves from config', () => {
  for (const f of loadRubric().fields) {
    if (f.type === 'oneof') {
      if (f.id === 'hook_family') {
        assert.equal(f.options, 'hook.families')
        continue
      }
      assert.ok(Array.isArray(f.options), `${f.id} options`)
      assert.equal(f.options.at(-1), 'unclear', f.id)
    }
  }
  const peak = rubricField('peak_kinds')
  assert.equal(peak.type, 'list')
  assert.equal(peak.options.at(-1), 'unclear')
  assert.ok(!peak.options.includes('cannot-tell'))
  const music = rubricField('style_music_under_talk')
  assert.equal(music.source, 'deep')
  assert.equal(music.v, 2)
  assert.throws(() => rubricField('nope'), /no rubric field/)
})

test('rubric: the contract field ids are all there', () => {
  const have = new Set(loadRubric().fields.map((f) => f.id))
  for (const id of ['views', 'multiple', 'picture_colours', 'format', 'hook_family', 'hook_stake_sec', 'story_attempts', 'style_music_under_talk', 'picture_main', 'shot_median_sec', 'beats']) assert.ok(have.has(id), id)
  assert.equal(have.size, 24 + 14 + 6)
})

test('refs config: defaults from config/defaults.json, each group with a why, overrides merge', () => {
  const d = JSON.parse(fs.readFileSync(path.join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
  assert.deepEqual(d.refs.proven.pull, [30, 40])
  assert.equal(d.refs.report.seed, 7)
  assert.ok(d.refs.why.controls && d.refs.why.picture)
  assert.equal(refsConfig({ refs: { deep: { n: 8 } } }).deep.n, 8)
  assert.equal(refsConfig({ refs: { deep: { n: 8 } } }).deep.min, 3)
  assert.equal(refsConfig({}).trending.rows, 10)
})

const schema = (k) => JSON.parse(fs.readFileSync(path.join(FOUNDATION_ROOT, 'schema', `refs-${k}.schema.json`), 'utf8'))
const ok = (k, v) => {
  const check = new Ajv({ allErrors: true }).compile(schema(k))
  return check(v)
}

test('schemas: valid samples pass, invalid ones fail', () => {
  const id = 'ZKU21Kr6-yI'
  const set = { schema_version: 1, made_at: '2026-12-17T00:00:00Z', format: 'long', proven: [{ id, channel_id: 'UC1', multiple: 12.5, age_days: 40, concept: 3 }], trending: [{ id, channel_id: 'UC2', velocity: 900, ratio: 4, age_hours: 30 }], controls: [{ id, channel_id: 'UC1', of: id }], short: null }
  assert.equal(ok('set', set), true)
  assert.equal(ok('set', { ...set, format: 'medium' }), false)
  assert.equal(ok('concept', [{ id, score: 3, reason: 'same stakes' }]), true)
  assert.equal(ok('concept', [{ id, score: 4, reason: 'x' }]), false)
  const ans = (evidence) => ({ coder: 'c1', videos: [{ id, fields: { ending: { value: 'win', evidence } } }] })
  assert.equal(ok('coded-answer', ans(['t:12.5'])), true)
  assert.equal(ok('coded-answer', ans(['p:2-3'])), true)
  assert.equal(ok('coded-answer', ans(['x:1'])), false)
  const snap = { schema_version: 1, rubric_version: 1, fetched_at: 'now', lane: 'proven', id, title: 't', channel: 'c', channel_id: 'UC1', followers: 10, published_at: null, duration: 60, view_count: 1, like_count: null, comment_count: null, tags: [], description: null, chapters: [], heatmap: null, heatmap_reason: 'not in the page', live_status: null, storyboard: null, thumb: null, refetch_after: null, refetched_at: null, language: 'en' }
  assert.equal(ok('snapshot', snap), true)
  assert.equal(ok('snapshot', { ...snap, heatmap_reason: 'another reason' }), true)
  assert.equal(ok('snapshot', { ...snap, lane: 'other' }), false)
  assert.equal(ok('snapshot', { ...snap, language: null }), true)
  assert.equal(ok('snapshot', { ...snap, language: 5 }), false)
  assert.equal(ok('snapshot', { ...snap, thumb: { file: 'thumb.jpg', size: 'maxresdefault' } }), true)
})

test('yt refs with no arguments prints the usage and exits 2', () => {
  const r = spawnSync('node', [YT, 'refs'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stdout + r.stderr, /yt refs find/)
})

test('yt refs nope exits 2 and names the subcommands', () => {
  const r = spawnSync('node', [YT, 'refs', 'nope'], { encoding: 'utf8' })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /find, fetch, code, deep, report, status/)
})

test('yt refs fetch outside a video folder asks for --out and exits 1', () => {
  const r = spawnSync('node', [YT, 'refs', 'fetch'], { encoding: 'utf8', cwd: os.tmpdir() })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /give --out <dir>/)
})

test('yt refs find outside a video folder asks for --out and exits 1', () => {
  const r = spawnSync('node', [YT, 'refs', 'find', '--query', 'x'], { encoding: 'utf8', cwd: os.tmpdir() })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /give --out <dir>/)
})

test('refs config: proven.minMultiple is 3 and says why', () => {
  const d = JSON.parse(fs.readFileSync(path.join(FOUNDATION_ROOT, 'config', 'defaults.json'), 'utf8'))
  assert.equal(d.refs.proven.minMultiple, 3)
  assert.equal(d.refs.why.minMultiple, 'owner kept it after the hand-run Snake study, relayed by the snake-game session 2026-12-17')
})
