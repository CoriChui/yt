// yt channel migrate: moves agent-devlog's data from the old shared paths to its own. A temp foundation and a temp home
// only, with a real small SQLite file. Never the real ~/Movies/yt, scout/data or scout/.env.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, closeSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { channelPaths } from '../../core/lib/channel.mjs'
import { loadChannelConfig } from '../../core/lib/project.mjs'
import { MigrateError, applyMigration, emptySideFiles, planMigration, scoutProcesses, sizeIfThere, sqliteIntegrity } from '../lib/migrate.mjs'
import { runChannel } from '../channel.mjs'

const OWN = 'UCzzSECRETownid0000'
const THREAD = '987654321'
const ENV = `# scout settings\nYOUTUBE_API_KEY_SERVICE=kc-item\nOWN_CHANNEL_ID=${OWN}\nYT_DAILY_BUDGET=5000\nexport TELEGRAM_THREAD_ID="${THREAD}"\nTZ=UTC\n`
const NOW = new Date(2026, 10, 18, 9, 5)
const idle = () => []
const noHandles = () => []

/** A small real SQLite db in WAL mode, closed cleanly (no -wal left), made in a child so the test output stays quiet. */
function makeDb(file) {
  const script = `import { DatabaseSync } from 'node:sqlite'
const db = new DatabaseSync(process.argv[1])
db.exec("PRAGMA journal_mode=WAL; CREATE TABLE t(x TEXT)")
const ins = db.prepare('INSERT INTO t VALUES (?)')
for (let i = 0; i < 400; i++) ins.run('row ' + i + ' ' + 'y'.repeat(100))
db.close()`
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script, file])
}

function copyChannels(fr) {
  for (const id of ['agent-devlog', 'story']) {
    mkdirSync(join(fr, 'channels', id), { recursive: true })
    copyFileSync(join(FOUNDATION_ROOT, 'channels', id, 'config.json'), join(fr, 'channels', id, 'config.json'))
  }
}

/** A temp foundation and home holding all six old sources. `skip` leaves some out. */
function world({ skip = [] } = {}) {
  const fr = mkdtempSync(join(tmpdir(), 'yt-migrate-f-'))
  const home = mkdtempSync(join(tmpdir(), 'yt-migrate-h-'))
  copyChannels(fr)
  const data = join(fr, 'scout', 'data')
  mkdirSync(join(data, 'finder', 'q1'), { recursive: true })
  makeDb(join(data, 'scout.db'))
  writeFileSync(join(data, 'forecasts.jsonl'), '{"id":1}\n{"id":2}\n')
  writeFileSync(join(data, 'pack.md'), '# pack\n')
  writeFileSync(join(data, 'finder', 'q1', 'a.json'), '{"a":1}')
  writeFileSync(join(data, 'other.txt'), 'not ours')
  writeFileSync(join(fr, 'scout', '.env'), ENV)
  const base = join(home, 'Movies', 'yt')
  if (!skip.includes('ideas')) {
    mkdirSync(join(base, 'ideas', 'one'), { recursive: true })
    writeFileSync(join(base, 'ideas', 'one', 'idea.json'), '{"t":"x"}')
    writeFileSync(join(base, 'ideas', 'list.md'), 'ideas\n')
  }
  if (!skip.includes('brand')) {
    mkdirSync(join(base, 'brand'), { recursive: true })
    writeFileSync(join(base, 'brand', 'logo.svg'), '<svg/>')
  }
  if (!skip.includes('ledger')) writeFileSync(join(base, 'packaging-ledger.jsonl'), '{"slug":"a"}\n')
  if (!skip.includes('ranks')) writeFileSync(join(base, 'measure-ranks.jsonl'), '{"slug":"a","rank":1}\n')
  const { config, errors } = loadChannelConfig('agent-devlog', { home, foundationRoot: fr })
  assert.deepEqual(errors, [])
  return { fr, home, base, data, config, newBase: join(base, 'channels', 'agent-devlog'), newData: join(data, 'agent-devlog') }
}

/** Every path under the roots with its size and contents hash stand-in (the bytes), for "nothing changed" checks. */
function snapshot(...roots) {
  const out = {}
  const walk = (root, p) => {
    const st = lstatSync(p)
    const key = `${root}:${relative(root, p)}`
    if (st.isDirectory()) {
      out[key] = 'dir'
      for (const n of readdirSync(p).sort()) walk(root, join(p, n))
    } else if (st.isSymbolicLink()) out[key] = `link ${readlinkSync(p)}`
    else out[key] = `${st.mode.toString(8)} ${readFileSync(p).toString('base64')}`
  }
  for (const r of roots) walk(r, r)
  return out
}

const plan = (w, opts = {}) => planMigration('agent-devlog', { config: w.config, foundationRoot: w.fr, home: w.home, ...opts })
const apply = (p, opts = {}) => applyMigration(p, { now: NOW, scoutRunning: idle, openHandles: noHandles, log: () => {}, ...opts })

test('the dry run lists six moves with sizes and the env key names, and writes nothing', () => {
  const w = world()
  const before = snapshot(w.fr, w.home)
  const p = plan(w)
  assert.deepEqual(p.moves.map((m) => [m.key, m.status]), [
    ['scout-data', 'move'], ['ideas', 'move'], ['brand', 'move'], ['ledger', 'move'], ['ranks', 'move'],
  ])
  const scout = p.moves[0]
  assert.equal(scout.from, w.data)
  assert.equal(scout.to, w.newData)
  assert.deepEqual(scout.items, ['scout.db', 'forecasts.jsonl', 'pack.md', 'finder'])
  assert.equal(scout.files, 4)
  assert.equal(scout.bytes, statSync(join(w.data, 'scout.db')).size + 18 + 7 + 7)
  assert.deepEqual(p.moves.find((m) => m.key === 'ideas'), { key: 'ideas', from: join(w.base, 'ideas'), to: join(w.newBase, 'ideas'), items: null, bytes: 15, files: 2, status: 'move' })
  assert.equal(p.moves.find((m) => m.key === 'ledger').to, join(w.newBase, 'packaging-ledger.jsonl'))
  assert.equal(p.moves.find((m) => m.key === 'ranks').to, join(w.newBase, 'measure-ranks.jsonl'))
  assert.deepEqual(p.env, { from: join(w.fr, 'scout', '.env'), to: join(w.fr, 'channels', 'agent-devlog', 'channel.env'), keys: ['OWN_CHANNEL_ID', 'TELEGRAM_THREAD_ID'], status: 'move', comment: [] })
  assert.equal(JSON.stringify(p).includes(OWN), false, 'the plan never holds an env value')

  const out = [], err = []
  const code = runChannel(['migrate', 'agent-devlog'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => err.push(s) })
  assert.equal(code, 0, err.join('\n'))
  const text = out.join('\n')
  assert.equal(out.filter((l) => l.startsWith('would move')).length, 6, text)
  assert.match(text, /would move OWN_CHANNEL_ID, TELEGRAM_THREAD_ID from .*scout\/\.env to .*channel\.env/)
  assert.match(text, /scout\.db, forecasts\.jsonl, pack\.md, finder\/\} \([\d.]+ KB, 4 files\)/)
  assert.match(text, /--apply/)
  for (const secret of [OWN, THREAD, '5000']) assert.equal((text + err.join('\n')).includes(secret), false, `printed ${secret}`)
  assert.deepEqual(snapshot(w.fr, w.home), before, 'the dry run wrote something')
})

test('the env backup holds only the lines migrate moves, never another key or value', () => {
  const w = world()
  writeFileSync(join(w.fr, 'scout', '.env'), `${ENV}SECRET_KEY=hunter2value\nTELEGRAM_BOT_TOKEN=tok-9999\nDATA_DIR=data\n`)
  const r = apply(plan(w))
  const files = []
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name)) }
  walk(r.backup)
  for (const f of files.filter((f) => /\.env$/.test(f))) {
    const t = readFileSync(f, 'utf8')
    assert.doesNotMatch(t, /SECRET_KEY|hunter2value|tok-9999|TELEGRAM_BOT_TOKEN|YT_DAILY_BUDGET|YOUTUBE_API_KEY/, f)
  }
  assert.match(readFileSync(join(r.backup, 'scout.env'), 'utf8'), /OWN_CHANNEL_ID=/)
})

test('apply leaves a backup of every source, the new files, no old files, and the env split', () => {
  const w = world()
  const old = snapshot(w.data, w.base)
  const dbBytes = readFileSync(join(w.data, 'scout.db'))
  const r = apply(plan(w))
  assert.equal(r.backup, join(w.base, '_backup', '2026-11-18-0905'))
  assert.equal(r.moved, 6)
  assert.deepEqual(r.leftovers, [])

  // backup
  assert.deepEqual(readFileSync(join(r.backup, 'scout-data', 'scout.db')), dbBytes)
  for (const f of ['scout-data/forecasts.jsonl', 'scout-data/pack.md', 'scout-data/finder/q1/a.json', 'ideas/one/idea.json', 'ideas/list.md', 'brand/logo.svg', 'packaging-ledger.jsonl', 'measure-ranks.jsonl']) {
    assert.ok(existsSync(join(r.backup, f)), f)
  }
  assert.equal(readFileSync(join(r.backup, 'scout.env'), 'utf8'), `OWN_CHANNEL_ID=${OWN}\nexport TELEGRAM_THREAD_ID="${THREAD}"\n`)
  assert.equal(statSync(join(r.backup, 'scout.env')).mode & 0o777, 0o600)

  // new files, byte for byte
  assert.deepEqual(readFileSync(join(w.newData, 'scout.db')), dbBytes)
  assert.equal(sqliteIntegrity(join(w.newData, 'scout.db')), 'ok')
  assert.equal(readFileSync(join(w.newData, 'finder', 'q1', 'a.json'), 'utf8'), '{"a":1}')
  assert.equal(readFileSync(join(w.newBase, 'ideas', 'one', 'idea.json'), 'utf8'), '{"t":"x"}')
  assert.equal(readFileSync(join(w.newBase, 'brand', 'logo.svg'), 'utf8'), '<svg/>')
  assert.equal(readFileSync(join(w.newBase, 'packaging-ledger.jsonl'), 'utf8'), '{"slug":"a"}\n')
  assert.equal(readFileSync(join(w.newBase, 'measure-ranks.jsonl'), 'utf8'), '{"slug":"a","rank":1}\n')
  assert.ok(old[`${w.base}:ideas/list.md`])

  // old files gone, the stranger in scout/data stays, no staging or trash left
  for (const p of ['scout.db', 'forecasts.jsonl', 'pack.md', 'finder']) assert.equal(existsSync(join(w.data, p)), false, p)
  for (const p of ['ideas', 'brand', 'packaging-ledger.jsonl', 'measure-ranks.jsonl']) assert.equal(existsSync(join(w.base, p)), false, p)
  assert.equal(readFileSync(join(w.data, 'other.txt'), 'utf8'), 'not ours')
  assert.deepEqual(readdirSync(w.data).filter((n) => n.startsWith('.')), [])
  assert.deepEqual(readdirSync(w.newBase).filter((n) => n.startsWith('.')), [])

  // env: the two keys moved, every other line kept, nothing deleted
  const channelEnv = join(w.fr, 'channels', 'agent-devlog', 'channel.env')
  assert.equal(statSync(channelEnv).mode & 0o777, 0o600)
  assert.match(readFileSync(channelEnv, 'utf8'), new RegExp(`^OWN_CHANNEL_ID=${OWN}$`, 'm'))
  assert.match(readFileSync(channelEnv, 'utf8'), new RegExp(`^TELEGRAM_THREAD_ID="${THREAD}"$`, 'm'))
  assert.doesNotMatch(readFileSync(channelEnv, 'utf8'), /YT_DAILY_BUDGET|TZ=/)
  const scoutEnv = readFileSync(join(w.fr, 'scout', '.env'), 'utf8').split('\n')
  assert.equal(scoutEnv.length, ENV.split('\n').length, 'a line was deleted')
  assert.ok(scoutEnv.includes('YT_DAILY_BUDGET=5000'))
  assert.ok(scoutEnv.includes('TZ=UTC'))
  assert.ok(scoutEnv.includes(`# moved to channels/agent-devlog/channel.env: OWN_CHANNEL_ID=${OWN}`))
  assert.ok(scoutEnv.includes(`# moved to channels/agent-devlog/channel.env: export TELEGRAM_THREAD_ID="${THREAD}"`))
  assert.equal(scoutEnv.some((l) => /^\s*(export\s+)?(OWN_CHANNEL_ID|TELEGRAM_THREAD_ID)\s*=/.test(l)), false)

  // the readers now pick the new paths
  assert.deepEqual(channelPaths(w.config, { foundationRoot: w.fr }).legacy, [])
})

test('a truncated db copy stops before any remove: old files intact, no new files, env untouched', () => {
  const w = world()
  const before = snapshot(w.data, w.fr + '/scout', w.base)
  const copy = (from, to) => {
    cpSync(from, to, { recursive: true })
    if (to.endsWith(join('.agent-devlog.migrating', 'scout.db'))) truncateSync(to, 1024)
  }
  const p = plan(w)
  assert.throws(() => apply(p, { copy }), (e) => {
    assert.ok(e instanceof MigrateError)
    assert.match(e.message, /scout\.db/)
    assert.match(e.message, /nothing old was removed/i)
    assert.match(e.message, new RegExp(join(w.base, '_backup', '2026-11-18-0905').replaceAll('/', '\\/')))
    return true
  })
  const after = snapshot(w.data, w.fr + '/scout', w.base)
  for (const [k, v] of Object.entries(before)) assert.equal(after[k], v, `changed: ${k}`)
  assert.equal(existsSync(w.newData), false)
  assert.equal(existsSync(join(w.newBase, 'ideas')), false)
  assert.equal(existsSync(join(w.fr, 'channels', 'agent-devlog', 'channel.env')), false)
  assert.deepEqual(readdirSync(w.data).filter((n) => n.startsWith('.')), [], 'staging left behind')
  // the readers still pick the old paths
  assert.deepEqual(channelPaths(w.config, { foundationRoot: w.fr }).legacy.sort(), ['brand', 'ideas', 'ledger', 'ranks', 'scoutData'])
})

test('a same-size corrupt db copy fails the integrity check and removes nothing', () => {
  const w = world()
  const copy = (from, to) => {
    cpSync(from, to, { recursive: true })
    if (to.endsWith(join('.agent-devlog.migrating', 'scout.db'))) {
      const fd = openSync(to, 'r+')
      writeSync(fd, Buffer.alloc(4096, 0x41), 0, 4096, 4096)
      closeSync(fd)
    }
  }
  assert.throws(() => apply(plan(w), { copy }), /integrity/)
  assert.ok(existsSync(join(w.data, 'scout.db')))
  assert.ok(existsSync(join(w.base, 'ideas', 'list.md')))
  assert.equal(existsSync(w.newData), false)
  assert.equal(readFileSync(join(w.fr, 'scout', '.env'), 'utf8'), ENV)
})

test('a second apply refuses: nothing left to move', () => {
  const w = world()
  apply(plan(w))
  const again = plan(w)
  assert.deepEqual(again.moves.map((m) => m.status), ['done', 'done', 'done', 'done', 'done'])
  assert.equal(again.env.status, 'done')
  assert.throws(() => apply(again, { now: new Date(2026, 10, 18, 9, 7) }), /nothing to migrate/)
  assert.equal(existsSync(join(w.base, '_backup', '2026-11-18-0907')), false, 'a refused run made a backup')
})

test('a failed remove leaves a complete new copy; the next run reports the leftover instead of copying again', () => {
  const w = world()
  const failing = join(w.base, '.brand.removing')
  const remove = (p) => {
    if (p === failing) throw new Error('EPERM: operation not permitted')
    rmSync(p, { recursive: true })
  }
  assert.throws(() => apply(plan(w), { remove }), (e) => {
    assert.match(e.message, /could not remove/)
    assert.match(e.message, /\.brand\.removing/)
    return true
  })
  assert.equal(readFileSync(join(w.newBase, 'brand', 'logo.svg'), 'utf8'), '<svg/>')
  assert.equal(existsSync(join(w.base, 'brand')), false, 'the old path is out of the way, so readers use the new one')
  assert.deepEqual(channelPaths(w.config, { foundationRoot: w.fr }).legacy, [])
  const next = plan(w)
  assert.equal(next.moves.find((m) => m.key === 'brand').status, 'done')
  assert.deepEqual(next.leftovers, [failing])
  const out = []
  runChannel(['migrate'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => out.push(s) })
  assert.match(out.join('\n'), /left over.*\.brand\.removing/)
  assert.throws(() => apply(next), /nothing to migrate/)
})

test('a remove that fails before the old path moves aside: the old copy matches and is reported as left over', () => {
  const w = world()
  const rename = (from, to) => {
    if (from === join(w.base, 'ideas')) throw new Error('EBUSY')
    renameSync(from, to)
  }
  assert.throws(() => apply(plan(w), { rename }), /could not remove/)
  const next = plan(w)
  assert.equal(next.moves.find((m) => m.key === 'ideas').status, 'leftover')
  assert.throws(() => apply(next), /nothing to migrate/)
  assert.ok(existsSync(join(w.base, 'ideas', 'list.md')), 'the leftover old copy is never removed by a later run')
})

test('only agent-devlog can be migrated', () => {
  const w = world()
  const { config } = loadChannelConfig('story', { home: w.home, foundationRoot: w.fr })
  assert.throws(() => planMigration('story', { config, foundationRoot: w.fr, home: w.home }), (e) => e instanceof MigrateError && !e.message.includes('\n') && /only agent-devlog/.test(e.message))
  const err = []
  assert.equal(runChannel(['migrate', 'story'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: () => {}, err: (s) => err.push(s) }), 1)
  assert.equal(err.length, 1)
})

test('apply refuses while a scout runs or the db has a -wal or -journal beside it, and writes nothing', () => {
  const w = world()
  const before = snapshot(w.fr, w.home)
  assert.throws(() => apply(plan(w), { scoutRunning: () => ['4242'] }), /scout is running.*4242/)
  for (const side of ['-wal', '-journal']) {
    const w2 = world()
    writeFileSync(join(w2.data, `scout.db${side}`), 'x')
    const b2 = snapshot(w2.fr, w2.home)
    assert.throws(() => apply(plan(w2)), new RegExp(`scout\\.db${side}`))
    assert.deepEqual(snapshot(w2.fr, w2.home), b2)
  }
  assert.deepEqual(snapshot(w.fr, w.home), before)
})

test('a destination that already holds different files refuses', () => {
  const w = world()
  mkdirSync(join(w.newBase, 'ideas'), { recursive: true })
  writeFileSync(join(w.newBase, 'ideas', 'new.md'), 'something else')
  const p = plan(w)
  assert.equal(p.moves.find((m) => m.key === 'ideas').status, 'conflict')
  const before = snapshot(w.fr, w.home)
  assert.throws(() => apply(p), /already holds files.*ideas/)
  assert.deepEqual(snapshot(w.fr, w.home), before)
})

test('an empty new folder is not a conflict', () => {
  const w = world()
  mkdirSync(join(w.newBase, 'ideas'), { recursive: true })
  mkdirSync(w.newData, { recursive: true })
  const r = apply(plan(w))
  assert.equal(r.moved, 6)
  assert.equal(readFileSync(join(w.newBase, 'ideas', 'list.md'), 'utf8'), 'ideas\n')
  assert.ok(existsSync(join(w.newData, 'scout.db')))
})

test('missing sources are skipped and listed as skipped', () => {
  const w = world({ skip: ['ranks', 'ledger'] })
  const p = plan(w)
  assert.equal(p.moves.find((m) => m.key === 'ranks').status, 'skipped')
  assert.equal(p.moves.find((m) => m.key === 'ledger').status, 'skipped')
  const out = []
  runChannel(['migrate'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => out.push(s) })
  assert.match(out.join('\n'), /skipped .*measure-ranks\.jsonl: not there/)
  assert.match(out.join('\n'), /skipped .*packaging-ledger\.jsonl: not there/)
  const r = apply(p)
  assert.equal(r.moved, 4)
  assert.equal(existsSync(join(r.backup, 'measure-ranks.jsonl')), false)
})

test('an env value already in channel.env with a different value is a conflict; the same value is a leftover', () => {
  const w = world()
  const ce = join(w.fr, 'channels', 'agent-devlog', 'channel.env')
  writeFileSync(ce, 'OWN_CHANNEL_ID=UCother\n')
  assert.equal(plan(w).env.status, 'conflict')
  assert.throws(() => apply(plan(w)), /OWN_CHANNEL_ID/)
  assert.equal(readFileSync(ce, 'utf8'), 'OWN_CHANNEL_ID=UCother\n')
  writeFileSync(ce, `OWN_CHANNEL_ID=${OWN}\nTELEGRAM_THREAD_ID=${THREAD}\n`)
  assert.equal(plan(w).env.status, 'leftover')
})

test('an existing channel.env keeps its lines and gets the moved keys appended, mode 600', () => {
  const w = world()
  const ce = join(w.fr, 'channels', 'agent-devlog', 'channel.env')
  writeFileSync(ce, '# mine\nSOMETHING=1\n', { mode: 0o644 })
  apply(plan(w))
  const text = readFileSync(ce, 'utf8')
  assert.ok(text.startsWith('# mine\nSOMETHING=1\n'))
  assert.match(text, new RegExp(`^OWN_CHANNEL_ID=${OWN}$`, 'm'))
  assert.equal(statSync(ce).mode & 0o777, 0o600)
})

test('a staging folder left by an interrupted run refuses', () => {
  const w = world()
  mkdirSync(join(w.data, '.agent-devlog.migrating'))
  assert.throws(() => apply(plan(w)), /\.agent-devlog\.migrating/)
})

test('scoutProcesses: pids holding the db open, plus scout runs whose folder is the scout root', () => {
  const calls = []
  const run = (cmd, args) => {
    calls.push([cmd, ...args].join(' '))
    if (cmd === 'lsof' && args[0] === '-t') return '111\n'
    if (cmd === 'pgrep') return '222\n333\n'
    if (cmd === 'lsof' && args.includes('222')) return 'p222\nfcwd\nn/f/scout\n'
    if (cmd === 'lsof' && args.includes('333')) return 'p333\nfcwd\nn/elsewhere\n'
    throw new Error('unexpected ' + cmd)
  }
  assert.deepEqual(scoutProcesses({ dbs: ['/f/scout/data/scout.db'], scoutRoot: '/f/scout', run, exists: () => true }), ['111', '222'])
  const none = (cmd) => {
    const e = new Error('exit 1')
    e.status = 1
    e.stdout = ''
    throw e
  }
  assert.deepEqual(scoutProcesses({ dbs: ['/f/scout/data/scout.db'], scoutRoot: '/f/scout', run: none, exists: () => true }), [])
})

test('the CLI apply prints each step and the backup, and a refusal is one error line with exit 1', () => {
  const w = world()
  const out = [], err = []
  const deps = { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, migrate: { now: NOW, scoutRunning: idle, openHandles: noHandles }, out: (s) => out.push(s), err: (s) => err.push(s) }
  assert.equal(runChannel(['migrate', 'agent-devlog', '--apply'], deps), 0, err.join('\n'))
  assert.equal(out[0], `backup: ${join(w.base, '_backup', '2026-11-18-0905')}`)
  assert.equal(out.at(-1), `done: 6 moves. The backup is at ${join(w.base, '_backup', '2026-11-18-0905')}`)
  assert.equal(out.join('\n').includes(OWN), false)
  out.length = 0
  assert.equal(runChannel(['migrate', '--apply'], deps), 1)
  assert.equal(err.length, 1)
  assert.match(err[0], /^yt channel: nothing to migrate/)
})

// Fix round 1, finding 1: the real scout/.env sets DATA_DIR to the old data folder. Left alone, the scout would keep using
// scout/data/ after the move and make a fresh empty db there while the yt tools read scout/data/agent-devlog/.
const withData = (w, line) => writeFileSync(join(w.fr, 'scout', '.env'), `${ENV}${line}\n`)

test('DATA_DIR pointing at the old data folder is listed by key and commented out by the env move', () => {
  for (const v of ['data', './data', 'data/', '"data"', 'ABS']) {
    const w = world()
    withData(w, `DATA_DIR=${v === 'ABS' ? w.data : v}`)
    const p = plan(w)
    assert.deepEqual(p.problems, [], v)
    assert.deepEqual(p.env.comment, ['DATA_DIR'], v)
  }
  const w = world()
  withData(w, 'export DATA_DIR=./data')
  const out = []
  assert.equal(runChannel(['migrate'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => out.push(s) }), 0)
  assert.match(out.join('\n'), /would comment out DATA_DIR in .*scout\/\.env/)
  assert.equal(out.join('\n').includes('./data'), false, 'the value is never printed')
  apply(plan(w))
  const lines = readFileSync(join(w.fr, 'scout', '.env'), 'utf8').split('\n')
  assert.equal(lines.length, `${ENV}x\n`.split('\n').length, 'a line was deleted')
  assert.ok(lines.some((l) => /^# moved.*: export DATA_DIR=\.\/data$/.test(l)), lines.join('\n'))
  assert.equal(lines.some((l) => /^\s*(export\s+)?DATA_DIR\s*=/.test(l)), false)
  assert.ok(lines.includes('TZ=UTC'))
})

test('DATA_DIR alone still gets commented out after the rest moved earlier', () => {
  const w = world()
  apply(plan(w))
  appendFileSync(join(w.fr, 'scout', '.env'), 'DATA_DIR=data\n')
  const p = plan(w)
  assert.equal(p.env.status, 'done')
  assert.deepEqual(p.env.comment, ['DATA_DIR'])
  apply(p, { now: new Date(2026, 10, 18, 9, 6) })
  assert.match(readFileSync(join(w.fr, 'scout', '.env'), 'utf8'), /^# moved.*: DATA_DIR=data$/m)
  assert.throws(() => apply(plan(w), { now: new Date(2026, 10, 18, 9, 7) }), /nothing to migrate/)
})

test('DATA_DIR set to any other folder refuses, naming the key and not the value', () => {
  const w = world()
  withData(w, 'DATA_DIR=/private/elsewhere-secret')
  const p = plan(w)
  assert.equal(p.problems.length, 1)
  assert.match(p.problems[0], /DATA_DIR/)
  assert.equal(p.problems[0].includes('elsewhere-secret'), false)
  const out = []
  runChannel(['migrate'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => out.push(s) })
  assert.match(out.join('\n'), /refused: .*DATA_DIR/)
  assert.equal(out.join('\n').includes('elsewhere-secret'), false)
  const before = snapshot(w.fr, w.home)
  assert.throws(() => apply(p), (e) => e instanceof MigrateError && /DATA_DIR/.test(e.message) && !e.message.includes('elsewhere-secret'))
  assert.deepEqual(snapshot(w.fr, w.home), before)
})

// Fix round 1, finding 3: a source that changes after it was copied must not be removed (a ledger row appended late was lost).
const oldOf = (w, m) => (m === 'ledger' ? join(w.base, 'packaging-ledger.jsonl') : m === 'ranks' ? join(w.base, 'measure-ranks.jsonl') : join(w.base, m))

test('a source that vanishes before its turn to be copied stops the run, cleans the staged copies and names the source', () => {
  const w = world()
  const before = snapshot(w.data, w.fr + '/scout', w.base)
  const mine = ['ideas', 'brand', 'ledger', 'ranks'].map((m) => oldOf(w, m))
  let gone = null
  const copy = (from, to) => {
    cpSync(from, to, { recursive: true })
    if (!gone && to.includes('.migrating')) {
      gone = mine.find((p) => p !== from && existsSync(p))
      rmSync(gone, { recursive: true, force: true })
    }
  }
  assert.throws(() => apply(plan(w), { copy }), (e) => {
    assert.ok(e instanceof MigrateError, `plain error: ${e.message}`)
    assert.ok(e.message.includes(gone), e.message)
    assert.match(e.message, /nothing old was removed/i)
    return true
  })
  const left = [w.base, w.newBase, w.data, join(w.fr, 'channels', 'agent-devlog')].filter(existsSync).flatMap((d) => readdirSync(d).filter((n) => n.endsWith('.migrating')))
  assert.deepEqual(left, [], 'staged copies left behind')
  assert.ok(existsSync(join(w.data, 'scout.db')), 'the old db was removed')
  const after = snapshot(w.data, w.fr + '/scout', w.base)
  for (const [k, v] of Object.entries(before)) {
    const at = join(k.slice(0, k.indexOf(':')), k.slice(k.indexOf(':') + 1))
    if (at === gone || at.startsWith(`${gone}/`)) continue
    assert.equal(after[k], v, `changed: ${k}`)
  }
})

test('a source that changes after its copy was checked is kept, and nothing old is removed', () => {
  const w = world()
  const ledger = oldOf(w, 'ledger')
  const log = (line) => { if (line.startsWith(`moved ${ledger}`)) appendFileSync(ledger, '{"slug":"late"}\n') }
  assert.throws(() => apply(plan(w), { log }), (e) => {
    assert.ok(e instanceof MigrateError)
    assert.match(e.message, /packaging-ledger\.jsonl changed after it was copied/)
    assert.match(e.message, /kept/)
    return true
  })
  assert.match(readFileSync(ledger, 'utf8'), /late/)
  for (const m of ['ideas', 'brand', 'ranks']) assert.ok(existsSync(oldOf(w, m)), `${m} was removed`)
  assert.ok(existsSync(join(w.data, 'scout.db')), 'the old db was removed')
  assert.equal(readFileSync(join(w.newBase, 'packaging-ledger.jsonl'), 'utf8'), '{"slug":"a"}\n')
})

test('a source that changes while the old copies are being removed is kept, and nothing more is removed', () => {
  const w = world()
  const ledger = oldOf(w, 'ledger')
  const remove = (p) => {
    if (p === join(w.base, '.brand.removing')) appendFileSync(ledger, '{"slug":"late"}\n')
    rmSync(p, { recursive: true })
  }
  assert.throws(() => apply(plan(w), { remove }), /packaging-ledger\.jsonl changed after it was copied.*kept/)
  assert.match(readFileSync(ledger, 'utf8'), /late/)
  assert.equal(existsSync(oldOf(w, 'brand')), false)
  assert.ok(existsSync(oldOf(w, 'ranks')), 'ranks was removed after a changed source')
  assert.equal(readFileSync(join(w.newBase, 'measure-ranks.jsonl'), 'utf8'), '{"slug":"a","rank":1}\n')
})

test('a scout that starts, or a -wal that appears, before the remove phase keeps every old copy', () => {
  const w = world()
  let calls = 0
  assert.throws(() => apply(plan(w), { scoutRunning: () => (++calls === 1 ? [] : ['7777']) }), /scout is running.*7777.*nothing old was removed/i)
  assert.equal(calls, 2)
  assert.ok(existsSync(join(w.data, 'scout.db')))
  assert.ok(existsSync(oldOf(w, 'ideas')))
  assert.ok(existsSync(join(w.newData, 'scout.db')))
  const w2 = world()
  const log = (line) => { if (line.startsWith(`moved ${w2.data}`)) writeFileSync(join(w2.newData, 'scout.db-wal'), 'x') }
  assert.throws(() => apply(plan(w2), { log }), /scout\.db-wal.*nothing old was removed/i)
  assert.ok(existsSync(join(w2.data, 'scout.db')))
  assert.match(readFileSync(join(w2.fr, 'scout', '.env'), 'utf8'), /^OWN_CHANNEL_ID=/m)
})

// Fix round 1, finding 4: a symlink would be copied as a link, not as what it points to.
test('a source holding a symlink, or one that is a symlink, refuses in the dry run and in apply', () => {
  const w = world()
  const target = mkdtempSync(join(tmpdir(), 'yt-migrate-t-'))
  symlinkSync(target, join(w.base, 'ideas', 'linked'))
  let p = plan(w)
  assert.ok(p.problems.some((x) => x.includes(join(w.base, 'ideas', 'linked')) && /symlink/.test(x)), p.problems.join('\n'))
  const out = []
  runChannel(['migrate'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: (s) => out.push(s) })
  assert.match(out.join('\n'), /refused: .*ideas\/linked.*symlink/)
  const before = snapshot(w.fr, w.home)
  assert.throws(() => apply(p), /symlink/)
  assert.deepEqual(snapshot(w.fr, w.home), before)

  const w2 = world({ skip: ['brand'] })
  symlinkSync(target, join(w2.base, 'brand'))
  p = plan(w2)
  assert.ok(p.problems.some((x) => x.includes(join(w2.base, 'brand')) && /symlink/.test(x)), p.problems.join('\n'))
})

// Fix: a scout that closed cleanly can leave a 0-byte -wal and a -shm. They hold no rows, so they must not block the move.
const emptySides = (w) => {
  writeFileSync(join(w.data, 'scout.db-wal'), '')
  writeFileSync(join(w.data, 'scout.db-shm'), 'shm'.repeat(100))
}

test('an empty -wal beside the db does not block the migration', () => {
  const w = world()
  emptySides(w)
  const bytes = readFileSync(join(w.data, 'scout.db'))
  const r = apply(plan(w))
  assert.deepEqual(readFileSync(join(w.newData, 'scout.db')), bytes)
  assert.deepEqual(r.sideFiles, [join(w.data, 'scout.db-wal'), join(w.data, 'scout.db-shm')])
  assert.ok(existsSync(join(w.data, 'scout.db-wal')))
  assert.ok(existsSync(join(w.data, 'scout.db-shm')))
  assert.equal(existsSync(join(w.newData, 'scout.db-wal')), false)
  assert.equal(existsSync(join(w.data, 'scout.db')), false)
  const out = []
  const w2 = world()
  emptySides(w2)
  const deps = { home: w2.home, foundationRoot: w2.fr, cwd: w2.home, env: {}, migrate: { now: NOW, scoutRunning: idle, openHandles: noHandles }, out: (s) => out.push(s), err: (s) => out.push(`ERR ${s}`) }
  assert.equal(runChannel(['migrate', 'agent-devlog', '--apply'], deps), 0, out.join('\n'))
  const line = out.find((l) => l.startsWith('left beside the old db'))
  assert.ok(line, out.join('\n'))
  assert.ok(line.includes(join(w2.data, 'scout.db-wal')) && line.includes(join(w2.data, 'scout.db-shm')) && /safe to remove/.test(line), line)
})

test('a non-empty -wal or -journal still refuses', () => {
  for (const side of ['-wal', '-journal']) {
    const w = world()
    writeFileSync(join(w.data, `scout.db${side}`), 'x')
    const b = snapshot(w.fr, w.home)
    assert.throws(() => apply(plan(w)), new RegExp(`scout\\.db${side} is there, so a scout may be writing the db`))
    assert.deepEqual(snapshot(w.fr, w.home), b)
  }
})

test('an open handle on the db refuses, whatever the process is called', () => {
  const w = world()
  const b = snapshot(w.fr, w.home)
  assert.throws(() => apply(plan(w), { openHandles: () => ['5151'] }), /open.*5151/)
  assert.deepEqual(snapshot(w.fr, w.home), b)
  const w2 = world()
  let calls = 0
  assert.throws(() => apply(plan(w2), { openHandles: () => (++calls === 1 ? [] : ['6262']) }), /open.*6262.*nothing old was removed/i)
  assert.equal(calls, 2)
  assert.ok(existsSync(join(w2.data, 'scout.db')))
})

test('a failing open-handle check refuses with could not check', () => {
  const w = world()
  const b = snapshot(w.fr, w.home)
  assert.throws(() => apply(plan(w), { openHandles: () => { throw new Error('lsof: command not found') } }), /could not check whether the db is open \(lsof: command not found\)/)
  assert.deepEqual(snapshot(w.fr, w.home), b)
})

test('the dry run names the empty side file', () => {
  const w = world()
  emptySides(w)
  const out = []
  assert.equal(runChannel(['migrate', 'agent-devlog'], { home: w.home, foundationRoot: w.fr, cwd: w.home, env: {}, out: (s) => out.push(s), err: () => {} }), 0)
  const line = out.find((l) => l.includes('scout.db-wal'))
  assert.ok(line, out.join('\n'))
  assert.ok(line.includes('scout.db-shm') && /not moved/.test(line), line)
})

test('a side file that vanishes between the look and the stat counts as not there', () => {
  const gone = () => { throw Object.assign(new Error('gone'), { code: 'ENOENT' }) }
  assert.equal(sizeIfThere('/x/scout.db-wal', gone), null)
  assert.deepEqual(emptySideFiles('/x', gone), [])
  const denied = () => { throw Object.assign(new Error('no'), { code: 'EACCES' }) }
  assert.throws(() => sizeIfThere('/x/scout.db-wal', denied), /no/)
})

test('migrate refuses, before anything moves, when scout.db is not in this checkout but other items would move', () => {
  const w = world()
  rmSync(join(w.data, 'scout.db'))
  rmSync(join(w.fr, 'scout', '.env'))
  const before = snapshot(w.fr, w.home)
  const p = plan(w)
  assert.equal(p.problems.length, 1)
  assert.match(p.problems[0], new RegExp(w.fr.replaceAll('/', '\\/')))
  assert.match(p.problems[0], /checkout that holds scout\/data/)
  assert.throws(() => apply(p), /refused: scout\.db is not at/)
  assert.deepEqual(snapshot(w.fr, w.home), before, 'a refused run moved something')
})

test('migrate does not refuse for a missing scout.db when it was already moved to the new place', () => {
  const w = world()
  apply(plan(w))
  const p = plan(w)
  assert.deepEqual(p.problems, [])
})
