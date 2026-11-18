// Which scout data folder a new video's pitch comes from. Temp folders only.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { pitchSource } from '../lib/source.mjs'

function root(...dbs) {
  const r = mkdtempSync(join(tmpdir(), 'yt-src-'))
  for (const d of dbs) {
    mkdirSync(join(r, 'scout', 'data', d), { recursive: true })
    writeFileSync(join(r, 'scout', 'data', d, 'scout.db'), '')
  }
  return r
}
const legacyRoot = () => {
  const r = mkdtempSync(join(tmpdir(), 'yt-src-'))
  mkdirSync(join(r, 'scout', 'data'), { recursive: true })
  writeFileSync(join(r, 'scout', 'data', 'scout.db'), '')
  return r
}

test('a story pitch comes from scout/data/story, with forecasts beside it', () => {
  const r = root('story')
  const s = pitchSource('story', { foundationRoot: r, db: 'data/scout.db' })
  assert.equal(s.dbPath, join(r, 'scout', 'data', 'story', 'scout.db'))
  assert.equal(s.forecastsPath, join(r, 'scout', 'data', 'story', 'forecasts.jsonl'))
})

test('story with no scout.db of its own refuses, naming the channel and the path, even when agent-devlog has data', () => {
  const r = legacyRoot()
  assert.throws(() => pitchSource('story', { foundationRoot: r, db: 'data/scout.db' }), (e) => /story/.test(e.message) && e.message.includes(join(r, 'scout', 'data', 'story', 'scout.db')))
  const r2 = root('agent-devlog')
  assert.throws(() => pitchSource('story', { foundationRoot: r2, db: 'data/scout.db' }), /story/)
})

test('agent-devlog uses its own folder when it has a db, else the legacy folder, else refuses', () => {
  const own = root('agent-devlog')
  assert.equal(pitchSource('agent-devlog', { foundationRoot: own, db: 'data/scout.db' }).dbPath, join(own, 'scout', 'data', 'agent-devlog', 'scout.db'))
  const old = legacyRoot()
  assert.equal(pitchSource('agent-devlog', { foundationRoot: old, db: 'data/scout.db' }).dbPath, join(old, 'scout', 'data', 'scout.db'))
  assert.throws(() => pitchSource('agent-devlog', { foundationRoot: mkdtempSync(join(tmpdir(), 'yt-src-')), db: 'data/scout.db' }), /agent-devlog/)
})

test('init usage names --channel', async () => {
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync(process.execPath, [join(import.meta.dirname, '..', 'init.mjs')], { encoding: 'utf8' })
  assert.match(r.stderr, /--channel/)
})
