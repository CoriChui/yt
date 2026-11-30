// Whether a session that stops is sent on to the next step. decide() is pure; the rest reads the machine's locks without
// touching them (a waiting render takes a dead lock over, a hook never does).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { heavyDir } from '../../core/lib/heavy-lock.mjs'
import { lockDir, pidAlive } from '../../core/lib/render-lock.mjs'

export const BLOCKS_MAX = 20 // sends between two of the owner's messages, whatever the stages say
const ORPHAN_MS = 2 * 3600 * 1000 // a lock with no owner.json is a shell's, until it is this old

/** The key of one try: a stage with these inputs. */
export const sendKey = (stage) => `${stage.id}:${stage.hash ?? ''}`

function held(dir, now, alive) {
  let age
  try { age = now - statSync(dir).mtimeMs } catch { return false }
  let owner = null
  try { owner = JSON.parse(readFileSync(join(dir, 'owner.json'), 'utf8')) } catch { /* a shell's lock */ }
  return Number.isInteger(owner?.pid) ? alive(owner.pid) : age < ORPHAN_MS
}

/** 'render', 'heavy job' or null: what holds a lock on this machine now. */
export function busy({ env = process.env, home, now = Date.now(), alive = pidAlive } = {}) {
  if (held(lockDir(env, home), now, alive)) return 'render'
  let slots = []
  try { slots = readdirSync(heavyDir(env, home)).filter((n) => /^slot-\d+$/.test(n)) } catch { /* no slot was ever taken */ }
  return slots.some((n) => held(join(heavyDir(env, home), n), now, alive)) ? 'heavy job' : null
}

/** Background work that has not ended. A list that is not there counts as one: nobody knows. */
export const openTasks = (list) => (Array.isArray(list) ? list : [{}]).filter((t) => !/^(?:completed|failed|killed|stopped|cancelled|canceled|done)$/i.test(String(t?.status ?? '')))

/**
 * facts: { drive, paused, word (the owner's last message in this session: hold, ask or null), over, boundary, lease, stage, turn, asks, planMode, tasks, recording, busy, sent, blocks }.
 * lease is what takeLease says, asked last (it writes). Returns { block: stage } or { stop: reason }.
 */
export function decide(f) {
  const stop = (reason) => ({ stop: reason })
  if (!f.drive) return stop('off')
  if (f.paused) return stop('paused')
  if (f.word === 'hold') return stop('the owner said to hold')
  if (f.word === 'ask' && f.turn.startedBy === 'owner') return stop('the owner asked something')
  if (!f.stage) return stop('nothing left')
  if (f.stage.by !== 'agent' || f.stage.broken) return stop('the owner\'s')
  if (f.boundary) return stop('phase boundary')
  if (f.turn.startedBy === 'peer') return stop('another session\'s message')
  if (f.turn.startedBy === 'unknown') return stop('unknown turn')
  if (!f.turn.touched) return stop('no work in the folder')
  if (f.asks || f.turn.asked) return stop('a question is open')
  if (f.turn.denied) return stop('a call was denied')
  if (f.turn.plan || f.planMode) return stop('a plan is open')
  if (f.tasks) return stop('background task')
  if (f.recording) return stop('recording')
  if (f.busy) return stop(f.busy)
  if (f.sent.includes(sendKey(f.stage))) return stop('sent before')
  if (f.blocks >= BLOCKS_MAX) return stop('sent on too often')
  if (f.over?.()) return stop('over cap')
  if (!f.lease()) return stop('another session drives')
  return { block: f.stage }
}
