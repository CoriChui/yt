// What the flow remembers about a video folder. flow/state.json (not tracked): runs, pauses, what was printed. flow/baseline.json
// (tracked): what was already there when the flow was switched on, so it is never driven again.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { approvalStatus } from '../../storyboard/lib/approval.mjs'
import { unsourcedIn } from '../../roughcut/lib/voice-source.mjs'
import { flowDir } from './flow-dir.mjs'
import { readJson } from './inputs.mjs'
import { QUIET_MS } from './lease.mjs'
import { OPEN_MAX_MS } from './spend.mjs'
import { BOUNDARIES, nextStep, ORDER } from './stages.mjs'

const SESSIONS_KEPT = 20
const LOCK_STALE_MS = 5000
const LOCK_WAIT_MS = 8000
/** Who opened a run the Stop hook counts a sent-on turn with; nobody starts or ends these by hand. */
export const DRIVE = 'drive'
// the voice style is the owner's pick and the voice tools refuse a new video without it, so the baseline never skips it
const NEVER_SKIPPED = new Set(['start', 'style', 'storyboard', 'voice', 'build', 'readings'])

export const stateFile = (root) => join(root, 'flow', 'state.json')
export const baselineFile = (root) => join(root, 'flow', 'baseline.json')
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})

/** The state with every part there. Throws (BrokenFile) when the file does not parse. */
export function readState(root) {
  const s = obj(readJson(stateFile(root)))
  return {
    runs: Array.isArray(s.runs) ? s.runs : [], paused: s.paused ?? null, accepted: obj(s.accepted), mismatch: obj(s.mismatch),
    sessions: obj(s.sessions), ownerAt: Number.isFinite(s.ownerAt) ? s.ownerAt : null, saidCap: s.saidCap ?? null,
    baselineAt: s.baselineAt ?? null, baselineOpen: s.baselineOpen === true, baselineWords: s.baselineWords ?? null,
  }
}

export const readBaseline = (root) => readJson(baselineFile(root))

function write(file, value) {
  flowDir(dirname(dirname(file)))
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  renameSync(tmp, file)
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

// One writer at a time, so a pause is never lost under another session's write. A lock left by a dead process is taken over.
function locked(root, fn) {
  const dir = join(flowDir(root), 'lock')
  for (let waited = 0; ; waited += 10) {
    try {
      mkdirSync(dir)
      break
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
    }
    const age = Date.now() - (statSync(dir, { throwIfNoEntry: false })?.mtimeMs ?? Date.now())
    if (age > LOCK_STALE_MS) rmSync(dir, { recursive: true, force: true })
    else if (waited > LOCK_WAIT_MS) throw new Error(`${dir} is held by another session; try again`)
    else pause(10)
  }
  try {
    return fn()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** Reads the state, lets fn change it, writes it when it changed. Returns the state. fn is short: nothing slow runs under the lock. */
export const writeState = (root, fn) => locked(root, () => change(root, fn))

function change(root, fn) {
  const state = readState(root)
  const before = JSON.stringify(state)
  fn(state)
  const ids = Object.keys(state.sessions)
  if (ids.length > SESSIONS_KEPT) {
    ids.sort((a, b) => (state.sessions[b].at ?? 0) - (state.sessions[a].at ?? 0)).slice(SESSIONS_KEPT).forEach((id) => delete state.sessions[id])
  }
  if (JSON.stringify(state) !== before) write(stateFile(root), state)
  return state
}

/** This session's part of the state, made when it is not there. fresh: a session seen for the first time starts now; a resumed or compacted one does not. */
export function sessionOf(state, id, now = Date.now(), { fresh = true } = {}) {
  const s = (state.sessions[id] ??= { startedAt: fresh ? now : null, printed: null, sent: [] })
  s.at = now
  if (!Array.isArray(s.sent)) s.sent = []
  return s
}

/**
 * Writes flow/baseline.json the first time, and pauses the flow when it says anything the owner should see first. Skipped:
 * a stage with no evidence before the furthest stage that has some. The story brief and the data check are skipped only when
 * a storyboard was approved, and the storyboard, the voice and the build never are, and are never taken as they are. One
 * exception: a video already exported or uploaded is past everything before its build, so all of it is taken as it is (settled).
 * Returns the baseline. Once it was written it is never written again: a missing file then throws.
 */
export function ensureBaseline({ root, config, stages, rawCut = null, now = Date.now() }) {
  const have = readBaseline(root)
  if (have) return have
  if (safe(() => readState(root))?.baselineAt) throw new Error(`${baselineFile(root)} is gone; restore it (git restore flow/baseline.json)`)
  const approved = rawCut ? Boolean(safe(() => approvalStatus(root, rawCut, { config }).approval)) : false
  const at = new Map(stages.map((s, i) => [s.id, i]))
  const furthest = Math.max(-1, ...stages.filter((s) => s.evidence).map((s) => at.get(s.id)))
  const skipped = stages
    .filter((s) => !s.evidence && s.state !== 'done' && at.get(s.id) < furthest && !NEVER_SKIPPED.has(s.id))
    .filter((s) => approved || !['brief', 'data'].includes(s.id))
    .map((s) => s.id)
  const accepted = Object.fromEntries(stages.filter((s) => s.evidence && ['stale', 'missing'].includes(s.state) && !NEVER_SKIPPED.has(s.id)).map((s) => [s.id, s.hash]))
  const lines = rawCut ? (safe(() => unsourcedIn({ root, config, raw: rawCut })) ?? []).map(({ label, line }) => ({ label, line })) : []
  const built = at.get('build') ?? -1
  const settled = stages[built]?.state === 'done'
    ? Object.fromEntries(stages.slice(0, built).filter((s) => s.id !== 'start' && !['done', 'skipped'].includes(s.state) && !s.broken && !skipped.includes(s.id) && !(s.id in accepted)).map((s) => [s.id, s.hash]))
    : {}
  const when = new Date(now).toISOString()
  const baseline = { at: when, skipped, accepted, ...(Object.keys(settled).length ? { settled } : {}), lines }
  write(baselineFile(root), baseline)
  const tell = skipped.length > 0 || lines.length > 0 || Object.keys({ ...accepted, ...settled }).length > 0
  writeState(root, (s) => {
    s.baselineAt = when
    if (!tell) return
    s.baselineOpen = true
    s.paused ??= { words: null, why: 'baseline', at: when }
  })
  return baseline
}

function safe(fn) {
  try {
    return fn()
  } catch {
    return null
  }
}

/** The folder's name and, for a video inside a bigger repo, its parents' names up to the repo's own. */
function handoffNames(root) {
  const names = [basename(root)]
  for (let dir = root; !existsSync(join(dir, '.git')); names.push(basename(dir))) {
    const up = dirname(dir)
    if (up === dir) return names.slice(0, 1) // no repo above it
    dir = up
  }
  return names
}

/** The newest handoff of a video folder, in ms, or 0. Handoffs live outside the repo, in the runtime's user folder. */
export function newestHandoff(root, home = homedir()) {
  return Math.max(0, ...handoffNames(root).map((name) => {
    const dir = join(home, `.${runtimeName()}`, 'handoffs', name)
    return Math.max(0, ...(safe(() => readdirSync(dir).map((n) => statSync(join(dir, n)).mtimeMs)) ?? []))
  }))
}

/**
 * The phase boundary this session stands at, or null: the furthest boundary stage that is done, unless this session started
 * (fresh or cleared) after it was done, or the next step is before it, or a handoff was written after it and the owner has spoken since that handoff.
 */
export function boundaryAt({ stages, state, session, handoff = 0 }) {
  const started = state.sessions?.[session]?.startedAt ?? 0
  const next = nextStep(stages)
  const hit = BOUNDARIES.map((id) => stages.find((s) => s.id === id)).filter((s) => s && next && stages.indexOf(next) > stages.indexOf(s)).filter((s) => s.state === 'done' && Number.isFinite(s.doneAt) && s.doneAt > started)
  const open = hit.filter((s) => !(handoff > s.doneAt && (state.ownerAt ?? 0) > handoff))
  return open.at(-1) ?? null
}

const close = (r, now, why) => Object.assign(r, { end: new Date(Math.min(now, Date.parse(r.start) + OPEN_MAX_MS)).toISOString(), ok: null, why })

/** Opens the run a sent-on turn is counted with, until that session's next stop or start. */
export function openDriveRun(state, stage, { session, now = Date.now() }) {
  state.runs.push({ stage: stage.id, hash: stage.hash, start: new Date(now).toISOString(), end: null, ok: null, why: '', session, spent: 0, by: DRIVE })
}

/** Ends this session's drive runs. Returns them. */
export function closeDriveRuns(state, session, now = Date.now()) {
  const open = state.runs.filter((r) => r.by === DRIVE && r.session === session && !r.end)
  for (const r of open) close(r, now, '')
  return open
}

/** Notes what ended runs cost, counted outside the lock. costs: [[run, units]] */
export function noteSpent(root, costs) {
  if (!costs.length) return
  writeState(root, (s) => {
    for (const [run, units] of costs) {
      const r = s.runs.find((x) => x.stage === run.stage && x.start === run.start && x.session === run.session && x.by === run.by)
      if (r) r.spent = units
    }
  })
}

/**
 * Starts a run. Returns { error } for a stage nobody may run now, else { closed }: the open runs it ended (an older one of
 * the stage, and this session's drive runs). A run of another session that is still about is not ended; holder is the
 * session with the folder's lease.
 */
export function startRun(state, stage, { session = null, now = Date.now(), holder = null } = {}) {
  if (stage.state === 'failed') return { error: `${stage.title} failed: ${stage.why}. It waits for the owner: yt flow accept ${stage.id} "<their words>" takes it as it is, or its inputs change first.` }
  const open = state.runs.filter((r) => r.stage === stage.id && !r.end && r.by !== DRIVE)
  const about = (id) => id === holder || now - (state.sessions?.[id]?.at ?? 0) < QUIET_MS
  if (session && open.some((r) => r.session && r.session !== session && about(r.session))) return { error: `another session is on ${stage.title} now; it ends its own run, or it is free after 30 quiet minutes` }
  // a run nobody ended: it counts until now, or until it was forgotten
  for (const r of open) close(r, now, 'started again')
  if (session) open.push(...closeDriveRuns(state, session, now))
  state.runs.push({ stage: stage.id, hash: stage.hash, start: new Date(now).toISOString(), end: null, ok: null, why: '', session, spent: 0 })
  return { closed: open }
}

/** Ends this session's open run of a stage: ok when the stage reads done or is the owner's now. Returns { error } or { run }. */
export function endRun(state, stage, { failed = null, session = null, now = Date.now() } = {}) {
  const open = state.runs.filter((r) => r.stage === stage.id && !r.end && r.by !== DRIVE)
  const run = open.findLast((r) => !session || !r.session || r.session === session)
  if (!run) return { error: open.length ? `the open run of ${stage.id} is another session's; it ends it itself` : `no run of ${stage.id} is open: yt flow start ${stage.id} first` }
  const good = !failed && !stage.broken && ['done', 'owner', 'skipped'].includes(stage.state)
  Object.assign(run, { end: new Date(now).toISOString(), ok: good, why: good ? '' : failed || stage.why })
  if (good) run.hash = stage.hash
  return { run }
}

export const isStage = (id) => ORDER.includes(id)
export const hasBaseline = (root) => existsSync(baselineFile(root))
