// yt channel migrate: moves agent-devlog's data from the old shared paths to its own (the other channels started on the new
// ones). The dry run lists the moves and writes nothing. The apply never loses a byte:
//   1. refuse on a conflict, a staging folder left by a killed run, a symlink in a source, a DATA_DIR in scout/.env that
//      points anywhere but the old data folder, a running scout, a -wal or -journal beside the db, or too little free space;
//   2. back up every source it will remove (and scout/.env, and channel.env when it exists) to <outputBase>/_backup/<stamp>/,
//      and check the backup;
//   3. copy each source to a staging path beside its destination and check it: the same files with the same byte sizes,
//      and PRAGMA integrity_check says ok for scout.db;
//   4. only then put the staged copies in place (a rename) and write channel.env;
//   5. check again that no scout runs, no -wal or -journal is there, and no source changed since it was copied (sizes and
//      mtimes, and the file list of a folder); on any of these nothing old is removed and scout/.env stays as it was;
//   6. comment the moved lines (and a DATA_DIR that points at the old data folder) out of scout/.env, then remove each old
//      copy: check it once more, rename it aside to .<name>.removing, then delete that. A source that changed is kept and
//      nothing more is removed.
// Any failure before step 4 removes nothing old and deletes only its own staged copies. A failure from step 5 on leaves a
// complete new copy in place and an old copy the next run reports as left over; the next run never copies over it.
// Env values are never printed: the plan holds key names only.
import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { DEFAULT_CHANNEL, channelPathSets } from '../../core/lib/channel.mjs'

/** A migration the plan or the checks refuse. The message is one line. */
export class MigrateError extends Error {
  constructor(message) {
    super(message)
    this.name = 'MigrateError'
  }
}

export const ENV_KEYS = ['OWN_CHANNEL_ID', 'TELEGRAM_THREAD_ID']
const SCOUT_ITEMS = ['scout.db', 'forecasts.jsonl', 'pack.md', 'finder']
const ENV_LINE = /^[ \t]*(?:export[ \t]+)?([A-Za-z_][A-Za-z0-9_]*)[ \t]*=(.*)$/
const MOVED_NOTE = `# moved to channels/${DEFAULT_CHANNEL}/channel.env: `
const DATA_NOTE = `# moved: the scout finds its data in scout/data/${DEFAULT_CHANNEL}/ on its own: `

const stageOf = (to) => join(dirname(to), `.${basename(to)}.migrating`)
const trashOf = (from) => join(dirname(from), `.${basename(from)}.removing`)

/** Every entry under `p` (or `p` itself for a file) as relative path to size; folders get -1, so empty folders count too. */
function manifest(p, stat = lstatSync, prefix = '') {
  const out = new Map()
  const walk = (abs, rel) => {
    const st = stat(abs)
    if (st.isDirectory()) {
      if (rel) out.set(rel, -1)
      for (const n of readdirSync(abs).sort()) walk(join(abs, n), rel ? `${rel}/${n}` : n)
    } else out.set(rel, st.size)
  }
  walk(p, prefix)
  return out
}

/** Every entry under `p` as relative path to "size:mtime" ("d:mtime" for a folder), to tell whether a source changed. */
function stamps(p, prefix = '') {
  const out = new Map()
  const walk = (abs, rel) => {
    const st = lstatSync(abs)
    out.set(rel, `${st.isDirectory() ? 'd' : st.size}:${st.mtimeMs}`)
    if (st.isDirectory()) for (const n of readdirSync(abs).sort()) walk(join(abs, n), rel ? `${rel}/${n}` : n)
  }
  walk(p, prefix)
  return out
}

/** Whether `p` still matches the stamps taken before it was copied; a source that is gone counts as changed. */
function unchanged(p, before) {
  try {
    return sameManifest(stamps(p), before)
  } catch {
    return false
  }
}

/** The first symlink at or under `p`, or null. */
function symlinkIn(p) {
  const st = lstatSync(p)
  if (st.isSymbolicLink()) return p
  if (st.isDirectory()) for (const n of readdirSync(p).sort()) { const l = symlinkIn(join(p, n)); if (l) return l }
  return null
}

const sameManifest = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)
const total = (m) => ({ bytes: [...m.values()].reduce((s, v) => s + Math.max(v, 0), 0), files: [...m.values()].filter((v) => v >= 0).length })

/** The manifest of a move's sources (or of the same names under another root), keyed by item for an items move. */
function moveManifest(entries, side, stat) {
  const out = new Map()
  for (const e of entries) for (const [k, v] of manifest(e[side], stat, e.rel)) out.set(k, v)
  return out
}

/** A folder with entries or a file with bytes. */
function hasData(p, stat = lstatSync) {
  if (!existsSync(p)) return false
  const st = stat(p)
  return st.isDirectory() ? readdirSync(p).length > 0 : st.size > 0
}

/** KEY=value lines of an env file, in order: { key, raw, value, index, line }. Comments and other lines are skipped. */
function envLines(text) {
  const out = []
  text.split('\n').forEach((line, index) => {
    const m = ENV_LINE.exec(line)
    if (!m) return
    const raw = m[2].trim()
    const value = raw.length >= 2 && (raw[0] === '"' || raw[0] === "'") && raw.endsWith(raw[0]) ? raw.slice(1, -1) : raw
    out.push({ key: m[1], raw, value, index, line })
  })
  return out
}

/** The last value of each key in an env file. */
const envValues = (text) => new Map(envLines(text).map((l) => [l.key, l]))

/** Whether a DATA_DIR value (relative to the scout folder, where the scout runs) names the old shared data folder. */
function isOldData(value, foundationRoot) {
  const old = join(foundationRoot, 'scout', 'data')
  const abs = resolve(foundationRoot, 'scout', value)
  if (abs === old) return true
  try {
    return realpathSync(abs) === realpathSync(old)
  } catch {
    return false
  }
}

function planEnv(foundationRoot, problems) {
  const from = join(foundationRoot, 'scout', '.env')
  const to = join(foundationRoot, 'channels', DEFAULT_CHANNEL, 'channel.env')
  const text = existsSync(from) ? readFileSync(from, 'utf8') : ''
  // the scout prefers DATA_DIR over its own folder rule: left pointing at the old folder it would make a fresh db there
  const dataLines = envLines(text).filter((l) => l.key === 'DATA_DIR' && l.value !== '')
  const comment = dataLines.length && dataLines.every((l) => isOldData(l.value, foundationRoot)) ? ['DATA_DIR'] : []
  if (dataLines.length && !comment.length) problems.push(`${from} sets DATA_DIR to a folder other than the old data folder, so the scout would not use the moved data. Comment DATA_DIR out or point it at scout/data by hand, then run again`)
  const src = envValues(text)
  const dst = existsSync(to) ? envValues(readFileSync(to, 'utf8')) : new Map()
  const keys = ENV_KEYS.filter((k) => src.has(k))
  let status
  if (!keys.length) status = ENV_KEYS.some((k) => dst.has(k)) ? 'done' : 'skipped'
  else if (keys.some((k) => dst.has(k) && dst.get(k).value !== src.get(k).value)) status = 'conflict'
  else if (keys.every((k) => dst.has(k))) status = 'leftover'
  else status = 'move'
  return { from, to, keys, status, comment }
}

/** The concrete source and destination pairs of one move. */
const entriesOf = (m) => (m.items ? m.items.map((i) => ({ from: join(m.from, i), to: join(m.to, i), rel: i })) : [{ from: m.from, to: m.to, rel: '' }])

function planMove(spec, stat, problems, leftovers) {
  const all = entriesOf(spec)
  for (const e of all) if (existsSync(trashOf(e.from))) leftovers.push(trashOf(e.from))
  const stage = stageOf(spec.to)
  if (existsSync(stage)) problems.push(`an earlier run left ${stage}: look at it and remove it by hand`)
  const present = all.filter((e) => existsSync(e.from))
  for (const e of present) {
    const link = symlinkIn(e.from)
    if (link) problems.push(`${link} is a symlink; the migration copies plain files and folders only. Put what it points to there instead, or move it out, then run again`)
  }
  const move = { key: spec.key, from: spec.from, to: spec.to, items: spec.items ? present.map((e) => e.rel) : null }
  const { bytes, files } = present.length ? total(moveManifest(present, 'from', stat)) : { bytes: 0, files: 0 }
  Object.assign(move, { bytes, files })
  if (!present.length) {
    move.status = all.some((e) => hasData(e.to, stat)) ? 'done' : 'skipped'
    if (spec.items) move.items = [...spec.items]
    return move
  }
  const full = present.filter((e) => hasData(e.to, stat))
  if (!full.length) move.status = 'move'
  else if (full.length === present.length && sameManifest(moveManifest(present, 'from', stat), moveManifest(present, 'to', stat))) move.status = 'leftover'
  else move.status = 'conflict'
  return move
}

/**
 * What `yt channel migrate` would do for one channel. Only agent-devlog can be migrated. Each move:
 * { key, from, to, items, bytes, files, status } where status is move, skipped (no source), done (moved earlier),
 * leftover (moved earlier, the old copy is still there and matches) or conflict (the destination holds other files).
 * `items` names the entries of a folder that move one by one (scout/data keeps everything else), null for a whole path.
 * `env` is { from, to, keys, status } with key names only. `leftovers` lists old copies a failed remove left behind,
 * `problems` the reasons an apply must refuse.
 */
export function planMigration(id, { config, foundationRoot, stat = lstatSync } = {}) {
  if (id !== DEFAULT_CHANNEL) throw new MigrateError(`only ${DEFAULT_CHANNEL} can be migrated; ${JSON.stringify(id)} started on its own paths`)
  const { news, olds } = channelPathSets(config, { foundationRoot })
  const specs = [
    { key: 'scout-data', from: olds.scoutData, to: news.scoutData, items: SCOUT_ITEMS, label: 'scout-data' },
    { key: 'ideas', from: olds.ideas, to: news.ideas, items: null },
    { key: 'brand', from: olds.brand, to: news.brand, items: null },
    { key: 'ledger', from: olds.ledger, to: news.ledger, items: null },
    { key: 'ranks', from: olds.ranks, to: news.ranks, items: null },
  ]
  const problems = []
  const leftovers = []
  const moves = specs.map((s) => planMove(s, stat, problems, leftovers))
  const env = planEnv(foundationRoot, problems)
  if (existsSync(join(dirname(env.to), '.channel.env.migrating'))) problems.push(`an earlier run left ${join(dirname(env.to), '.channel.env.migrating')}: look at it and remove it by hand`)
  const sd = moves.find((m) => m.key === 'scout-data')
  // run from a checkout that has no scout data (a worktree), the other moves would take ideas, brand, ledger and ranks out
  // from under the checkout that does have it: refuse before anything moves
  const dbThere = existsSync(join(olds.scoutData, 'scout.db')) || existsSync(join(news.scoutData, 'scout.db'))
  if (!dbThere && (moves.some((m) => m.status === 'move') || env.status === 'move' || env.comment.length)) {
    problems.push(`scout.db is not at ${olds.scoutData} or ${news.scoutData}, so this is not the checkout that holds scout/data (looked in the foundation at ${foundationRoot}). Run it from the checkout that holds scout/data, after the merge to main`)
  }
  const sideFiles = sd && sd.status === 'move' ? emptySideFiles(sd.from) : []
  return { id, base: config.paths.outputBase, foundationRoot, moves, env, leftovers, problems, sideFiles }
}

/** YYYY-MM-DD-HHMM in local time. */
function stamp(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

/** "12 B", "4.2 KB", "17.0 MB". */
export function humanSize(n) {
  if (n < 1024) return `${n} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let v = n / 1024
  let i = 0
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024
    i++
  }
  return `${v.toFixed(1)} ${units[i]}`
}

const dbOf = (move) => (move.key === 'scout-data' && move.items.includes('scout.db') ? 'scout.db' : null)

/** The plan as lines for the dry run: what moves with sizes, what is skipped, done, left over or in conflict. No env values. */
export function describePlan(plan) {
  const lines = []
  for (const m of plan.moves) {
    const what = m.items ? `${m.from}/{${m.items.map((i) => (i === 'finder' ? 'finder/' : i)).join(', ')}}` : m.from
    if (m.status === 'move') lines.push(`would move ${what} (${humanSize(m.bytes)}, ${m.files} ${m.files === 1 ? 'file' : 'files'}) to ${m.to}`)
    else if (m.status === 'skipped') lines.push(`skipped ${what}: not there`)
    else if (m.status === 'done') lines.push(`already moved: ${m.to}`)
    else if (m.status === 'leftover') lines.push(`left over: ${what} (the new copy at ${m.to} matches it; remove the old one by hand after a look)`)
    else lines.push(`conflict: ${m.to} already holds files that differ from ${what}`)
  }
  const e = plan.env
  const keys = e.keys.join(', ')
  if (e.comment.length) lines.push(`would comment out ${e.comment.join(', ')} in ${e.from} (it points at the old data folder; the scout finds its own folder without it)`)
  if (e.status === 'move') lines.push(`would move ${keys} from ${e.from} to ${e.to}`)
  else if (e.status === 'skipped') lines.push(`skipped ${ENV_KEYS.join(', ')} in ${e.from}: not there`)
  else if (e.status === 'done') lines.push(`already moved: ${ENV_KEYS.join(', ')} to ${e.to}`)
  else if (e.status === 'leftover') lines.push(`left over: ${keys} in ${e.from} (${e.to} has the same values; comment the lines out by hand)`)
  else lines.push(`conflict: ${e.to} already sets ${keys} to a different value`)
  if (plan.sideFiles?.length) lines.push(`SQLite side files beside the old db, not moved: ${plan.sideFiles.join(', ')} (no rows in them, safe to remove by hand after the move)`)
  for (const l of plan.leftovers) lines.push(`left over: ${l} (an old copy a remove could not finish; remove it by hand after a look)`)
  for (const p of plan.problems) lines.push(`refused: ${p}`)
  return lines
}

/** The integrity_check of an SQLite file, opened read-only so nothing is written to it: 'ok' or the problems. */
export function sqliteIntegrity(file) {
  const script = `import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
try {
  const file = process.argv[1]
  // a read-only open of a WAL db leaves -wal and -shm behind, and Node 22.14 cannot open it immutable: drop the ones this run made
  const made = ['-wal', '-shm'].map((x) => file + x).filter((f) => !fs.existsSync(f))
  const db = new DatabaseSync(file, { readOnly: true })
  const rows = db.prepare('PRAGMA integrity_check').all()
  db.close()
  for (const f of made) fs.rmSync(f, { force: true })
  process.stdout.write(rows.map((r) => r.integrity_check).join('; '))
} catch (e) {
  process.stdout.write(String(e.message))
}`
  // a plain path: Node 22.12 to 22.14 treat a file: URL string (with ?immutable=1) as a path and fail to open it
  // the warning flag is for this child only: node:sqlite still prints an experimental notice on load in Node 22
  return execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', script, file], { encoding: 'utf8' }).trim()
}

const runQuiet = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })

/**
 * Process ids that hold one of `dbs` open, plus scout runs (`src/index.ts`) whose working folder is `scoutRoot`. lsof and
 * pgrep exit 1 when they find nothing; any other failure throws, so the caller refuses rather than guessing.
 */
export function scoutProcesses({ dbs, scoutRoot, run = runQuiet, exists = existsSync }) {
  const quiet = (cmd, args) => {
    try {
      return run(cmd, args)
    } catch (e) {
      if (e.status === 1) return e.stdout ?? ''
      throw e
    }
  }
  const pids = new Set()
  const open = dbs.filter((d) => exists(d))
  if (open.length) for (const pid of quiet('lsof', ['-t', '--', ...open]).split('\n').filter(Boolean)) pids.add(pid.trim())
  for (const pid of quiet('pgrep', ['-f', 'src/index\\.ts']).split('\n').filter(Boolean)) {
    const cwd = quiet('lsof', ['-a', '-p', pid.trim(), '-d', 'cwd', '-Fn']).split('\n').find((l) => l.startsWith('n'))?.slice(1)
    if (cwd === scoutRoot) pids.add(pid.trim())
  }
  return [...pids]
}

/**
 * Process ids that have scout.db, its -wal or its -journal open at any of `dirs`, whatever the process is called. lsof
 * exits 1 with nothing printed when no one does; any other failure throws, so the caller refuses rather than guessing.
 */
export function dbOpenHandles({ dirs, run = runQuiet, exists = existsSync }) {
  const files = dirs.flatMap((d) => ['scout.db', 'scout.db-wal', 'scout.db-journal'].map((n) => join(d, n))).filter((f) => exists(f))
  if (!files.length) return []
  let text
  try {
    text = run('lsof', ['-t', '--', ...files])
  } catch (e) {
    if (e.status !== 1) throw e
    text = e.stdout ?? ''
  }
  return [...new Set(String(text).split('\n').map((l) => l.trim()).filter(Boolean))]
}

/** SQLite side files beside the old db that hold no rows and are not moved: every -shm, and a -wal or -journal of 0 bytes. */
export function emptySideFiles(dir, stat = statSync) {
  const out = []
  for (const side of ['-wal', '-shm', '-journal']) {
    const f = join(dir, `scout.db${side}`)
    const size = sizeIfThere(f, stat)
    if (size !== null && (side === '-shm' || size === 0)) out.push(f)
  }
  return out
}

/** A file's size, or null when it is not there (or vanished since it was looked for). Other errors throw. */
export function sizeIfThere(f, stat = statSync) {
  try {
    return stat(f).size
  } catch (e) {
    if (e.code === 'ENOENT') return null
    throw e
  }
}

function nearestDir(p) {
  let d = p
  while (!existsSync(d) && dirname(d) !== d) d = dirname(d)
  return d
}

const defaultCopy = (from, to) => cpSync(from, to, { recursive: true, preserveTimestamps: true, verbatimSymlinks: true, errorOnExist: true, force: false })
const defaultRemove = (p) => rmSync(p, { recursive: true })
const defaultFree = (p) => {
  const s = statfsSync(nearestDir(p))
  return s.bavail * s.bsize
}

/**
 * Runs a plan from planMigration: backup, copy, check, put in place, remove the old copies (see the top of this file).
 * Returns { backup, moved, leftovers }. Throws a MigrateError saying what failed and where the backup is. Everything that
 * touches the outside is injected for tests: copy(from, to), integrity(file), remove(path), rename(from, to),
 * scoutRunning() (process ids), openHandles() (process ids holding the db files open, whatever they are called),
 * freeBytes(path), log(line).
 */
export function applyMigration(plan, {
  now = new Date(), copy = defaultCopy, integrity = sqliteIntegrity, remove = defaultRemove, rename = renameSync, freeBytes = defaultFree, log = console.log,
  openHandles = () => dbOpenHandles({ dirs: [join(plan.foundationRoot, 'scout', 'data'), join(plan.foundationRoot, 'scout', 'data', DEFAULT_CHANNEL)] }),
  scoutRunning = () => {
    const root = join(plan.foundationRoot, 'scout')
    return scoutProcesses({ dbs: [join(root, 'data', 'scout.db'), join(root, 'data', DEFAULT_CHANNEL, 'scout.db')], scoutRoot: existsSync(root) ? realpathSync(root) : root })
  },
} = {}) {
  if (plan.problems.length) throw new MigrateError(`refused: ${plan.problems.join('; ')}`)
  const conflicts = plan.moves.filter((m) => m.status === 'conflict')
  if (conflicts.length) throw new MigrateError(`refused: ${conflicts.map((m) => `${m.to} already holds files that differ from ${m.from}`).join('; ')}. Nothing was moved`)
  if (plan.env.status === 'conflict') throw new MigrateError(`refused: ${plan.env.to} already sets ${plan.env.keys.join(', ')} to a different value. Nothing was moved`)
  const todo = plan.moves.filter((m) => m.status === 'move')
  const envMove = plan.env.status === 'move'
  const envComment = plan.env.comment
  const envTodo = envMove || envComment.length > 0
  if (!todo.length && !envTodo) {
    const left = plan.moves.filter((m) => m.status === 'leftover').map((m) => m.from).concat(plan.leftovers)
    throw new MigrateError(`nothing to migrate: every move is done${left.length ? `; old copies left over: ${left.join(', ')} (remove them by hand after a look)` : ''}`)
  }

  // Why the db may be in use right now, or null. A db with a non-empty write-ahead log or rollback journal beside it may be
  // mid-write: copying it, or removing the old one, could lose rows. A 0-byte one holds no rows (a closed scout leaves
  // them), so it passes; a process holding any db file open does not, whatever it is called. Run before the copies and
  // again before the removes.
  const scoutData = plan.moves.find((m) => m.key === 'scout-data')
  const busy = () => {
    for (const dir of [scoutData.from, scoutData.to]) {
      for (const side of ['-wal', '-journal']) {
        const f = join(dir, `scout.db${side}`)
        if ((sizeIfThere(f) ?? 0) > 0) return `${f} is there, so a scout may be writing the db`
      }
    }
    let holders
    try {
      holders = openHandles()
    } catch (e) {
      return `could not check whether the db is open (${e.message.split('\n')[0]})`
    }
    if (holders.length) return `a process has the db open (process ${holders.join(', ')})`
    let pids
    try {
      pids = scoutRunning()
    } catch (e) {
      return `could not check for a running scout (${e.message.split('\n')[0]})`
    }
    return pids.length ? `a scout is running (process ${pids.join(', ')})` : null
  }
  const first = busy()
  if (first) throw new MigrateError(`refused: ${first}. Stop the scout, let it close the db, and run again`)

  const need = 2 * todo.reduce((s, m) => s + m.bytes, 0) + 64 * 1024 * 1024
  for (const where of new Set([plan.base, scoutData.to])) {
    const free = freeBytes(where)
    if (free < need) throw new MigrateError(`refused: ${humanSize(free)} free at ${nearestDir(where)}, the backup and the copy need about ${humanSize(need)}`)
  }

  // 1. backup
  let backup = join(plan.base, '_backup', stamp(now))
  for (let n = 2; existsSync(backup); n++) backup = join(plan.base, '_backup', `${stamp(now)}-${n}`)
  const failBefore = (what, staged = []) => {
    for (const s of staged) rmSync(s, { recursive: true, force: true })
    return new MigrateError(`${what}. Nothing old was removed. The backup is at ${backup}`)
  }
  mkdirSync(backup, { recursive: true })
  log(`backup: ${backup}`)
  const backupOf = (m) => join(backup, m.key === 'scout-data' ? 'scout-data' : basename(m.from))
  for (const m of todo) {
    const entries = entriesOf(m)
    const target = backupOf(m)
    try {
      if (m.items) mkdirSync(target)
      for (const e of entries) copy(e.from, m.items ? join(target, e.rel) : target)
    } catch (e) {
      throw failBefore(`backup of ${m.from} failed: ${e.message}`)
    }
    const copied = moveManifest(entries.map((e) => ({ ...e, to: m.items ? join(target, e.rel) : target })), 'to')
    if (!sameManifest(moveManifest(entries, 'from'), copied)) throw failBefore(`backup of ${m.from} does not match it (files or byte sizes differ)`)
    if (dbOf(m)) {
      const r = integrity(join(target, 'scout.db'))
      if (r !== 'ok') throw failBefore(`the backup of scout.db fails the integrity check: ${r}`)
    }
  }
  if (envTodo) {
    try {
      for (const [src, name] of [[plan.env.from, 'scout.env'], [plan.env.to, 'channel.env']]) {
        if (!existsSync(src)) continue
        // only the lines migrate moves or comments out: the rest of the file holds API keys and bot tokens
        const kept = envLines(readFileSync(src, 'utf8')).filter((l) => ENV_KEYS.includes(l.key) || l.key === 'DATA_DIR').map((l) => l.line)
        writeFileSync(join(backup, name), kept.length ? `${kept.join('\n')}\n` : '', { mode: 0o600 })
        chmodSync(join(backup, name), 0o600)
      }
    } catch (e) {
      throw failBefore(`backup of the env files failed: ${e.message}`)
    }
  }

  // 2. stage and check the copies
  const staged = []
  const before = new Map() // source path -> its stamps right before it was copied
  for (const m of todo) {
    const stage = stageOf(m.to)
    const entries = entriesOf(m)
    for (const e of entries) {
      try {
        before.set(e.from, stamps(e.from))
      } catch (err) {
        throw failBefore(`${e.from} could not be read (${err.code === 'ENOENT' ? 'it vanished' : err.message}) before it was copied`, staged)
      }
    }
    try {
      mkdirSync(dirname(stage), { recursive: true })
      if (m.items) mkdirSync(stage)
      staged.push(stage)
      for (const e of entries) copy(e.from, m.items ? join(stage, e.rel) : stage)
    } catch (e) {
      throw failBefore(`copying ${m.from} failed: ${e.message}`, staged)
    }
    const copied = moveManifest(entries.map((e) => ({ ...e, to: m.items ? join(stage, e.rel) : stage })), 'to')
    const source = moveManifest(entries, 'from')
    if (!sameManifest(source, copied)) {
      const bad = [...source.keys(), ...copied.keys()].find((k) => source.get(k) !== copied.get(k))
      throw failBefore(`the copy of ${m.from} does not match it at ${bad || 'its top'} (files or byte sizes differ)`, staged)
    }
    if (dbOf(m)) {
      const r = integrity(join(stage, 'scout.db'))
      if (r !== 'ok') throw failBefore(`the copy of scout.db fails the integrity check: ${r}`, staged)
    }
    const moving = entries.find((e) => !unchanged(e.from, before.get(e.from)))
    if (moving) throw failBefore(`${moving.from} changed while it was copied`, staged)
  }
  let envText = null
  let envStage = null
  const scoutEnvText = envTodo ? readFileSync(plan.env.from, 'utf8') : null
  if (envMove) {
    const src = envValues(scoutEnvText)
    const had = existsSync(plan.env.to) ? readFileSync(plan.env.to, 'utf8') : ''
    const dst = envValues(had)
    const add = ENV_KEYS.filter((k) => src.has(k) && !dst.has(k))
    envText = had + (had && !had.endsWith('\n') ? '\n' : '') + add.map((k) => `${k}=${src.get(k).raw}\n`).join('')
    envStage = join(dirname(plan.env.to), '.channel.env.migrating')
    try {
      writeFileSync(envStage, envText, { mode: 0o600 })
      chmodSync(envStage, 0o600)
      staged.push(envStage)
    } catch (e) {
      throw failBefore(`writing ${envStage} failed: ${e.message}`, staged)
    }
    const back = envValues(readFileSync(envStage, 'utf8'))
    if (!ENV_KEYS.every((k) => !src.has(k) || back.get(k)?.value === src.get(k).value)) throw failBefore(`${envStage} does not read back the moved keys`, staged)
  }

  // 3. put the copies in place, unless something landed at a destination since the plan (a rename would replace it)
  for (const m of todo) {
    const landed = entriesOf(m).find((e) => hasData(e.to))
    if (landed) throw failBefore(`${landed.to} appeared since the plan`, staged)
  }
  const committed = []
  for (const m of todo) {
    const stage = stageOf(m.to)
    try {
      if (m.items) {
        mkdirSync(m.to, { recursive: true })
        // scout.db last, so the scout only switches folder once the rest is there
        for (const i of [...m.items].sort((a, b) => (a === 'scout.db') - (b === 'scout.db'))) rename(join(stage, i), join(m.to, i))
        rmdirSync(stage) // empty now; a stray file in it makes this throw, and the stage stays for a look
      } else {
        if (existsSync(m.to)) rmSync(m.to, { recursive: lstatSync(m.to).isDirectory() }) // empty: the plan said so
        rename(stage, m.to)
      }
      committed.push(m)
      log(`moved ${m.from}${m.items ? `/{${m.items.join(', ')}}` : ''} to ${m.to}`)
    } catch (e) {
      throw failBefore(`putting ${m.to} in place failed: ${e.message}${committed.length ? ` (already in place: ${committed.map((c) => c.to).join(', ')})` : ''}`, staged.filter((s) => existsSync(s)))
    }
  }
  if (envMove) {
    try {
      rename(envStage, plan.env.to)
      chmodSync(plan.env.to, 0o600)
    } catch (e) {
      throw failBefore(`putting ${plan.env.to} in place failed: ${e.message}`, [envStage].filter((s) => existsSync(s)))
    }
    log(`moved ${plan.env.keys.join(', ')} to ${plan.env.to}`)
  }

  // 4. check again before removing anything old: a scout that started, a db in use, or a source written to since its copy
  // (a ledger row appended now would be lost with the old file). Any of these keeps every old copy and scout/.env as it is.
  const keptAll = `Nothing old was removed and ${plan.env.from} is unchanged; the new copies are in place. The backup is at ${backup}`
  const late = busy()
  if (late) throw new MigrateError(`moved, but before removing the old copies: ${late}. ${keptAll}`)
  const entriesDone = committed.flatMap((m) => entriesOf(m))
  const changed = entriesDone.find((e) => !unchanged(e.from, before.get(e.from)))
  if (changed) throw new MigrateError(`moved, but ${changed.from} changed after it was copied, so it was kept; the new copy at ${changed.to} does not have the change, compare them by hand. ${keptAll}`)

  // 5. comment the moved lines out of scout/.env, then remove the old copies; from here a failure leaves complete new
  // copies and reports what is left over
  const failures = []
  if (envTodo) {
    const names = [...(envMove ? plan.env.keys : []), ...envComment]
    const lines = scoutEnvText.split('\n')
    for (const l of envLines(scoutEnvText)) {
      if (envMove && ENV_KEYS.includes(l.key)) lines[l.index] = MOVED_NOTE + l.line
      else if (envComment.includes(l.key) && l.value !== '') lines[l.index] = DATA_NOTE + l.line
    }
    const tmp = join(dirname(plan.env.from), '.env.migrating')
    try {
      const mode = lstatSync(plan.env.from).mode & 0o777
      writeFileSync(tmp, lines.join('\n'), { mode })
      chmodSync(tmp, mode)
      rename(tmp, plan.env.from)
      log(`commented ${names.join(', ')} out of ${plan.env.from}`)
    } catch (e) {
      rmSync(tmp, { force: true })
      failures.push(`could not comment ${names.join(', ')} out of ${plan.env.from} (${e.message}); comment them out by hand${envMove ? ` (${plan.env.to} has the moved values)` : ''}`)
    }
  }
  removing: for (const m of committed) {
    for (const e of entriesOf(m)) {
      if (!unchanged(e.from, before.get(e.from))) {
        failures.push(`${e.from} changed after it was copied, so it was kept and nothing more was removed; the new copy at ${e.to} does not have the change, compare them by hand`)
        break removing
      }
      const trash = trashOf(e.from)
      try {
        rename(e.from, trash)
      } catch (err) {
        failures.push(`could not remove the old ${e.from} (${err.message}); the new copy at ${e.to} is complete, remove the old one by hand after a look`)
        continue
      }
      try {
        remove(trash)
        log(`removed the old ${e.from}`)
      } catch (err) {
        failures.push(`could not remove ${trash} (${err.message}); the new copy at ${e.to} is complete, remove it by hand after a look`)
      }
    }
  }
  if (failures.length) throw new MigrateError(`moved, but ${failures.join('; ')}. The backup is at ${backup}`)
  const sideFiles = committed.some((m) => m.key === 'scout-data') ? emptySideFiles(scoutData.from) : []
  return { backup, moved: todo.length + (envTodo ? 1 : 0), leftovers: plan.leftovers, sideFiles }
}
