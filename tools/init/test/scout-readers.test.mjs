// Every tool that reads the scout's data folder follows the scout's own rule: scout/data/<id>/ when its db exists, the
// old shared scout/data/ only for agent-devlog. After a migration the data is only in scout/data/agent-devlog/, and each
// reader must still find it. Temp folders and a real sqlite3 db only; the real scout/data is never read.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { channelPaths, scoutDataDir } from '../../core/lib/channel.mjs'
import { scoutState } from '../../doctor/lib/checks.mjs'
import { readPitch } from '../../hook/lib/refs.mjs'
import { configSource } from '../lib/source.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const pitchCli = join(here, '..', 'pitch.mjs')
const PITCH = 'abcdef12-0000-4000-8000-000000000001'

// A scout root with a real db (one pitch, the analytics state) in data/<sub>, plus a forecast line beside it.
function scoutRoot(sub) {
  const root = mkdtempSync(join(tmpdir(), 'yt-readers-'))
  const dir = sub ? join(root, 'data', sub) : join(root, 'data')
  mkdirSync(dir, { recursive: true })
  execFileSync('sqlite3', [join(dir, 'scout.db'), `create table pitches(id text, title text, build text, why_now text, axes text, evidence text,
      scores text, packaging text, promote text, short text, risk text, effort_days int);
    insert into pitches values('${PITCH}', 'Migrated pitch', 'A build', 'Now', '["useful"]', '[]', '{}', '{"title":"T"}', '[]', 'A short', null, 2);
    create table health_state(key text, value text);
    insert into health_state values('analytics_status', 'ok'), ('reach_job_id', 'job-7');`])
  writeFileSync(join(dir, 'forecasts.jsonl'), `${JSON.stringify({ type: 'score', pitchId: PITCH, at: '2026-11-01', report: 'r' })}\n`)
  return root
}
const cfg = (root, id = 'agent-devlog') => ({ channel: { id }, pitch: { id: PITCH }, scout: { root, db: 'data/scout.db', fixture: null } })

test('scoutDataDir: after a migration agent-devlog reads scout/data/agent-devlog', () => {
  const root = scoutRoot('agent-devlog')
  try {
    assert.deepEqual(scoutDataDir('agent-devlog', { scoutRoot: root }), { dir: join(root, 'data', 'agent-devlog'), dbPath: join(root, 'data', 'agent-devlog', 'scout.db'), legacy: false })
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('scoutDataDir: the old shared folder is for agent-devlog only, and no db at all is null', () => {
  const root = scoutRoot(null)
  try {
    assert.equal(scoutDataDir('agent-devlog', { scoutRoot: root }).dir, join(root, 'data'))
    assert.equal(scoutDataDir('agent-devlog', { scoutRoot: root }).legacy, true)
    assert.equal(scoutDataDir('story', { scoutRoot: root }), null)
    assert.equal(scoutDataDir('agent-devlog', { scoutRoot: join(root, 'nothing') }), null)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('yt pitch finds the pitch after a migration', () => {
  const root = scoutRoot('agent-devlog')
  const video = mkdtempSync(join(tmpdir(), 'yt-readers-video-'))
  try {
    writeFileSync(join(video, 'video.json'), JSON.stringify({ slug: 'v', title: 'V', pitch: { id: PITCH }, scout: { root }, paths: { output: join(video, 'out') } }))
    const r = spawnSync(process.execPath, [pitchCli, 'abcdef12'], { cwd: video, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
    assert.equal(r.status, 0, r.stderr)
    assert.equal(JSON.parse(r.stdout).title, 'Migrated pitch')
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(video, { recursive: true, force: true })
  }
})

test("the hook's pitch evidence (readPitch) finds the pitch after a migration", () => {
  const root = scoutRoot('agent-devlog')
  try {
    assert.equal(readPitch(cfg(root)).title, 'Migrated pitch')
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('readPitch for story never reads the old shared folder', () => {
  const root = scoutRoot(null)
  try {
    assert.throws(() => readPitch(cfg(root, 'story')), /story/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test("the doctor's analytics state comes from the migrated db", () => {
  const root = scoutRoot('agent-devlog')
  try {
    assert.deepEqual(scoutState(cfg(root)), { analytics_status: 'ok', reach_job_id: 'job-7' })
    assert.equal(scoutState(cfg(join(root, 'nothing'))), null)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('init: the pitch db and the forecasts come from the migrated folder', () => {
  const root = scoutRoot('agent-devlog')
  try {
    const own = join(root, 'data', 'agent-devlog')
    assert.deepEqual(configSource(cfg(root)), { dbPath: join(own, 'scout.db'), forecastsPath: join(own, 'forecasts.jsonl') })
    assert.deepEqual(configSource(cfg(root), { fixture: true }), { dbPath: join(own, 'scout.db'), forecastsPath: join(own, 'forecasts.jsonl') })
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('init with a fixture and no scout db at all does not fail and has no forecasts', () => {
  const root = mkdtempSync(join(tmpdir(), 'yt-readers-'))
  try {
    assert.deepEqual(configSource(cfg(root, 'story'), { fixture: true }), { dbPath: null, forecastsPath: null })
    assert.throws(() => configSource(cfg(root, 'story')), /channel story has no scout database/)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('yt channel path scout-data follows the db: a new folder without a db does not win over the old one', () => {
  const foundationRoot = mkdtempSync(join(tmpdir(), 'yt-readers-f-'))
  try {
    const old = join(foundationRoot, 'scout', 'data')
    mkdirSync(join(old, 'agent-devlog'), { recursive: true })
    writeFileSync(join(old, 'scout.db'), '')
    writeFileSync(join(old, 'agent-devlog', 'pack.md'), 'stray')
    const config = { channel: { id: 'agent-devlog' }, paths: { outputBase: join(foundationRoot, 'out') } }
    assert.equal(channelPaths(config, { foundationRoot }).scoutData, old)
    writeFileSync(join(old, 'agent-devlog', 'scout.db'), '')
    assert.equal(channelPaths(config, { foundationRoot }).scoutData, join(old, 'agent-devlog'))
  } finally { rmSync(foundationRoot, { recursive: true, force: true }) }
})
