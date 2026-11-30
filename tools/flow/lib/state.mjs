// What the flow remembers about a video folder. flow/state.json (not tracked): runs, pauses, what was printed. flow/baseline.json
// (tracked): what was already there when the flow was switched on, so it is never driven again.
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { approvalStatus } from '../../storyboard/lib/approval.mjs'
import { unsourcedIn } from '../../roughcut/lib/voice-source.mjs'
import { readJson } from './inputs.mjs'
import { OPEN_MAX_MS } from './spend.mjs'
import { BOUNDARIES, nextStep, ORDER } from './stages.mjs'

const SESSIONS_KEPT = 20
const NEVER_SKIPPED = new Set(['start', 'storyboard', 'voice', 'build', 'readings'])

export const stateFile = (root) => join(root, 'flow', 'state.json')
export const baselineFile = (root) => join(root, 'flow', 'baseline.json')
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {})

/** The state with every part there. Throws (BrokenFile) when the file does not parse. */
export function readState(root) {
  const s = obj(readJson(stateFile(root)))
  return {
    runs: Array.isArray(s.runs) ? s.runs : [], paused: s.paused ?? null, accepted: obj(s.accepted), mismatch: obj(s.mismatch),
    sessions: obj(s.sessions), ownerAt: Number.isFinite(s.ownerAt) ? s.ownerAt : null, saidCap: s.saidCap ?? null,
  }
}

export const readBaseline = (root) => readJson(baselineFile(root))

function write(file, value) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  renameSync(tmp, file)
}

/** Reads the state, lets fn change it, writes it when it changed. Returns the state. */
export function writeState(root, fn) {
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

/** This session's part of the state, made when it is not there. */
export function sessionOf(state, id, now = Date.now()) {
  const s = (state.sessions[id] ??= { startedAt: null, printed: null, sent: [] })
  s.at = now
  if (!Array.isArray(s.sent)) s.sent = []
  return s
}

/**
 * Writes flow/baseline.json the first time, and pauses the flow when it says anything the owner should see first. Skipped:
 * a stage with no evidence before the furthest stage that has some. The story brief and the data check are skipped only when
 * a storyboard was approved, and the storyboard, the voice and the build never are, and are never taken as they are.
 * Returns the baseline.
 */
export function ensureBaseline({ root, config, stages, rawCut = null, now = Date.now() }) {
  const have = readBaseline(root)
  if (have) return have
  const approved = rawCut ? Boolean(safe(() => approvalStatus(root, rawCut, { config }).approval)) : false
  const at = new Map(stages.map((s, i) => [s.id, i]))
  const furthest = Math.max(-1, ...stages.filter((s) => s.evidence).map((s) => at.get(s.id)))
  const skipped = stages
    .filter((s) => !s.evidence && s.state !== 'done' && at.get(s.id) < furthest && !NEVER_SKIPPED.has(s.id))
    .filter((s) => approved || !['brief', 'data'].includes(s.id))
    .map((s) => s.id)
  const accepted = Object.fromEntries(stages.filter((s) => s.evidence && ['stale', 'missing'].includes(s.state) && !NEVER_SKIPPED.has(s.id)).map((s) => [s.id, s.hash]))
  const lines = rawCut ? (safe(() => unsourcedIn({ root, config, raw: rawCut })) ?? []).map(({ label, line }) => ({ label, line })) : []
  const baseline = { at: new Date(now).toISOString(), skipped, accepted, lines }
  write(baselineFile(root), baseline)
  if (skipped.length || lines.length || Object.keys(accepted).length) {
    writeState(root, (s) => { s.paused ??= { words: null, why: 'baseline', at: new Date(now).toISOString() } })
  }
  return baseline
}

function safe(fn) {
  try {
    return fn()
  } catch {
    return null
  }
}

/** The newest handoff of a video folder, in ms, or 0. Handoffs live outside the repo, in the runtime's user folder. */
export function newestHandoff(root, home = homedir()) {
  const dir = join(home, `.${runtimeName()}`, 'handoffs', basename(root))
  try {
    return Math.max(0, ...readdirSync(dir).map((n) => statSync(join(dir, n)).mtimeMs))
  } catch {
    return 0
  }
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

/** Starts a run. Returns { error } for a stage nobody may run now, else { closed }: the open runs of the stage it ended. */
export function startRun(state, stage, { session = null, now = Date.now() } = {}) {
  if (stage.state === 'failed') return { error: `${stage.title} failed: ${stage.why}. It waits for the owner: yt flow accept ${stage.id} "<their words>" takes it as it is, or its inputs change first.` }
  const open = state.runs.filter((r) => r.stage === stage.id && !r.end)
  // a run nobody ended: it counts until now, or until it was forgotten
  for (const r of open) Object.assign(r, { end: new Date(Math.min(now, Date.parse(r.start) + OPEN_MAX_MS)).toISOString(), ok: null, why: 'started again' })
  state.runs.push({ stage: stage.id, hash: stage.hash, start: new Date(now).toISOString(), end: null, ok: null, why: '', session, spent: 0 })
  return { closed: open }
}

/** Ends the open run of a stage: ok when the stage reads done or is the owner's now. Returns { error } or { run }. */
export function endRun(state, stage, { failed = null, now = Date.now() } = {}) {
  const run = state.runs.findLast((r) => r.stage === stage.id && !r.end)
  if (!run) return { error: `no run of ${stage.id} is open: yt flow start ${stage.id} first` }
  const good = !failed && !stage.broken && ['done', 'owner', 'skipped'].includes(stage.state)
  Object.assign(run, { end: new Date(now).toISOString(), ok: good, why: good ? '' : failed || stage.why })
  if (good) run.hash = stage.hash
  return { run }
}

export const isStage = (id) => ORDER.includes(id)
export const hasBaseline = (root) => existsSync(baselineFile(root))
