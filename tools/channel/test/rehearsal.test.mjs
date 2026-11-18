// scripts/channel-rehearsal.sh on fake sources only: a small SQLite db, a few ideas files and a fake env file in a temp folder.
// The script builds its scratch foundation from `git archive HEAD`, so it runs the committed migration code.
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, lstatSync, rmSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'

const SCRIPT = join(FOUNDATION_ROOT, 'scripts', 'channel-rehearsal.sh')
const SECRET = 'sk-fake-SECRET-value-0001'
const THREAD = '424242'

/** A small real SQLite db in WAL mode, closed cleanly, made in a child so the output stays quiet. */
function makeDb(file, { corrupt = false } = {}) {
  const script = `import { DatabaseSync } from 'node:sqlite'
const db = new DatabaseSync(process.argv[1])
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE ideas(x TEXT); CREATE TABLE verdicts(y TEXT); CREATE TABLE empty_one(z TEXT)")
const a = db.prepare('INSERT INTO ideas VALUES (?)')
for (let i = 0; i < 300; i++) a.run('idea ' + i + ' ' + 'y'.repeat(100))
const b = db.prepare('INSERT INTO verdicts VALUES (?)')
for (let i = 0; i < 7; i++) b.run('v' + i)
db.close()`
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script, file])
  if (corrupt) {
    const bytes = readFileSync(file)
    for (let i = 4096; i < bytes.length; i += 97) bytes[i] = 0xff
    writeFileSync(file, bytes)
  }
}

/** Fake real sources in a temp folder, in the shape the real ones have. */
function sources({ corrupt = false } = {}) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'yt-rehearsal-src-')))
  const data = join(root, 'main', 'scout', 'data')
  mkdirSync(join(data, 'finder', 'q1'), { recursive: true })
  makeDb(join(data, 'scout.db'), { corrupt })
  writeFileSync(join(data, 'forecasts.jsonl'), '{"id":1}\n{"id":2}\n')
  writeFileSync(join(data, 'pack.md'), '# pack\n')
  writeFileSync(join(data, 'finder', 'q1', 'a.json'), '{"a":1}')
  const envFile = join(root, 'main', 'scout', '.env')
  writeFileSync(envFile, `# scout\nYOUTUBE_API_KEY=${SECRET}\nOWN_CHANNEL_ID=UC${SECRET}\nexport TELEGRAM_THREAD_ID="${THREAD}"\nDATA_DIR=${data}\nTZ=UTC\n`)
  const movies = join(root, 'movies', 'yt')
  mkdirSync(join(movies, 'ideas', 'one'), { recursive: true })
  writeFileSync(join(movies, 'ideas', 'one', 'idea.json'), '{"t":"x"}')
  writeFileSync(join(movies, 'ideas', 'list.md'), 'ideas\n')
  mkdirSync(join(movies, 'brand'), { recursive: true })
  writeFileSync(join(movies, 'brand', 'logo.svg'), '<svg/>')
  const ranks = join(movies, 'measure-ranks.jsonl')
  writeFileSync(ranks, '{"videoId":"a","label":"48h"}\n')
  const env = { ...process.env, REHEARSAL_SCOUT_DATA: data, REHEARSAL_SCOUT_ENV: envFile, REHEARSAL_MOVIES: movies, REHEARSAL_RANKS: ranks }
  return { root, data, envFile, movies, env }
}

/** Every path under the roots with its mode, size and bytes, to prove the originals did not change. */
function snapshot(...roots) {
  const out = {}
  const walk = (p) => {
    const st = lstatSync(p)
    out[p] = st.isDirectory() ? `dir ${st.mtimeMs}` : `${st.size} ${st.mtimeMs} ${readFileSync(p).toString('base64')}`
    if (st.isDirectory()) for (const n of readdirSync(p).sort()) walk(join(p, n))
  }
  for (const r of roots) walk(r)
  return out
}

const run = (scratch, env) => spawnSync('/bin/bash', [SCRIPT, scratch], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 })
const newScratch = () => join(realpathSync(mkdtempSync(join(tmpdir(), 'yt-rehearsal-parent-'))), 'scratch')

test('the rehearsal migrates a scratch copy of fake data, prints the checks, and changes nothing outside the scratch folder', () => {
  const s = sources()
  const before = snapshot(s.root)
  const scratch = newScratch()
  const r = run(scratch, s.env)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.deepEqual(snapshot(s.root), before, 'the originals are read only')
  // counts, integrity and rows of every table, before and after
  assert.match(r.stdout, /-- before/)
  assert.match(r.stdout, /-- after/)
  assert.equal(r.stdout.match(/scout\.db integrity_check: ok/g).length, 2)
  for (const t of ['ideas: 300', 'verdicts: 7', 'empty_one: 0']) assert.equal(r.stdout.match(new RegExp(`rows ${t}`, 'g')).length, 2, t)
  assert.match(r.stdout, /scout-data\s+\d+ files\s+\d+ bytes/)
  assert.match(r.stdout, /same \(before and after the migration\)/)
  assert.match(r.stdout, /old copies are gone/)
  // the data really moved, inside the scratch folder
  assert.ok(existsSync(join(scratch, 'foundation', 'scout', 'data', 'agent-devlog', 'scout.db')))
  assert.ok(existsSync(join(scratch, 'home', 'Movies', 'yt', 'channels', 'agent-devlog', 'ideas', 'one', 'idea.json')))
  assert.ok(existsSync(join(scratch, 'home', 'Movies', 'yt', 'channels', 'agent-devlog', 'measure-ranks.jsonl')))
})

test('no secret value is printed or copied: the scratch env holds key names, placeholders, and the DATA_DIR path', () => {
  const s = sources()
  const scratch = newScratch()
  const r = run(scratch, s.env)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(`${SECRET}|${THREAD}`))
  const files = []
  const walk = (p) => {
    for (const e of readdirSync(p, { withFileTypes: true })) {
      if (e.name === 'node_modules') continue
      const q = join(p, e.name)
      if (e.isDirectory()) walk(q)
      else if (e.isFile() && !e.name.endsWith('.db')) files.push(q)
    }
  }
  // the archived code (this test file included) is not data; every place data or env values could land is
  for (const d of ['home', 'foundation/scout', 'foundation/channels']) walk(join(scratch, d))
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8').replace(/\0/g, ''), new RegExp(`${SECRET}|${THREAD}`), relative(scratch, f))
  // the migration commented the moved keys out of the scratch env; the other keys are still placeholders
  const env = readFileSync(join(scratch, 'foundation', 'scout', '.env'), 'utf8')
  assert.match(env, /YOUTUBE_API_KEY=placeholder/)
  assert.match(env, /TZ=placeholder/)
  assert.match(env, /OWN_CHANNEL_ID=placeholder/)
  assert.doesNotMatch(env, new RegExp(s.data.replaceAll('/', '\\/') + '(?!\\S)'), 'DATA_DIR no longer names the real folder')
})

test('it refuses a scratch folder that is not empty, or is inside the repo, and writes nothing', () => {
  const s = sources()
  const full = newScratch()
  mkdirSync(full, { recursive: true })
  writeFileSync(join(full, 'keep.txt'), 'mine')
  const a = run(full, s.env)
  assert.notEqual(a.status, 0)
  assert.match(a.stderr, /not empty/)
  assert.deepEqual(readdirSync(full), ['keep.txt'])
  const inside = join(FOUNDATION_ROOT, 'tmp-rehearsal-scratch')
  const b = run(inside, s.env)
  assert.notEqual(b.status, 0)
  assert.match(b.stderr, /inside the repo/)
  assert.equal(existsSync(inside), false)
})

test('a damaged database stops the rehearsal with a non-zero exit', () => {
  const s = sources({ corrupt: true })
  const r = run(newScratch(), s.env)
  assert.notEqual(r.status, 0, 'a database that fails its integrity check must not pass')
  assert.doesNotMatch(r.stdout + r.stderr, new RegExp(SECRET))
})

test('it needs the scout data folder and the env file, and says which is missing', () => {
  const s = sources()
  const a = run(newScratch(), { ...s.env, REHEARSAL_SCOUT_DATA: join(s.root, 'nope') })
  assert.equal(a.status, 2)
  assert.match(a.stderr, /REHEARSAL_SCOUT_DATA/)
  const b = run(newScratch(), { ...s.env, REHEARSAL_SCOUT_ENV: join(s.root, 'nope.env') })
  assert.equal(b.status, 2)
  assert.match(b.stderr, /REHEARSAL_SCOUT_ENV/)
})

test('a missing scout.db or ideas folder fails the run plainly, before anything is copied', () => {
  const s = sources()
  rmSync(join(s.data, 'scout.db'))
  const scratch = newScratch()
  const a = run(scratch, s.env)
  assert.equal(a.status, 2)
  assert.match(a.stderr, /no scout\.db in .*nothing to rehearse/)
  assert.doesNotMatch(a.stdout, /rehearsal clean/)
  assert.equal(existsSync(scratch), false)
  const t = sources()
  rmSync(join(t.movies, 'ideas'), { recursive: true })
  const b = run(newScratch(), t.env)
  assert.equal(b.status, 2)
  assert.match(b.stderr, /no ideas folder/)
})

test('optional sources (brand, ranks, ledger) may be absent: the run still passes and says what it skipped', () => {
  const s = sources()
  rmSync(join(s.movies, 'brand'), { recursive: true })
  rmSync(s.env.REHEARSAL_RANKS)
  const r = run(newScratch(), s.env)
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /not there, skipped: brand/)
  assert.match(r.stdout, /not there, skipped: measure-ranks\.jsonl/)
})

test('a running scout (something holds scout.db open) stops the run before the copy', async () => {
  const s = sources()
  const holder = spawn(process.execPath, ['-e', `const fs = require('node:fs'); fs.openSync(process.argv[1], 'r'); console.log('ready'); setInterval(() => {}, 1000)`, join(s.data, 'scout.db')], { stdio: ['ignore', 'pipe', 'inherit'] })
  try {
    await new Promise((resolve) => holder.stdout.once('data', resolve))
    const scratch = newScratch()
    const r = run(scratch, s.env)
    assert.equal(r.status, 2, r.stdout + r.stderr)
    assert.match(r.stderr, /a scout is running.*stop it and rerun/)
    assert.equal(existsSync(scratch), false)
  } finally {
    holder.kill()
  }
})

test('a pid that pgrep lists but lsof cannot read does not end the run silently', () => {
  const s = sources()
  const bin = mkdtempSync(join(tmpdir(), 'yt-rehearsal-bin-'))
  writeFileSync(join(bin, 'pgrep'), '#!/bin/sh\necho 999999\n', { mode: 0o755 })
  writeFileSync(join(bin, 'lsof'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const r = run(newScratch(), { ...s.env, PATH: `${bin}:${process.env.PATH}` })
  assert.equal(r.status, 0, r.stdout + r.stderr)
  assert.match(r.stdout, /rehearsal clean/)
})
