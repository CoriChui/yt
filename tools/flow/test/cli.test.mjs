import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { writeStamp } from '../../roughcut/lib/stamp.mjs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

import { runtimeName } from '../../core/lib/foundation.mjs'
import { RULES_DIR, loadBank } from '../../rules/lib/bank.mjs'
import { checklist } from '../../rules/lib/checklist.mjs'
import { videoContext } from '../../rules/lib/context.mjs'
import { stepOptions } from '../../rules/lib/options.mjs'
import { readState, writeState } from '../lib/state.mjs'
import { folder } from './lib/folder.mjs'

const CLI = fileURLToPath(new URL('../flow.mjs', import.meta.url))
const RULES = fileURLToPath(new URL('../../rules/rules.mjs', import.meta.url))

/** A rules/<step>.json with every checklist id passing, from the real bank; returns the ids. */
function passRules(f, step) {
  const bank = loadBank(RULES_DIR)
  const ids = checklist(bank, step, videoContext(bank, [], { root: f.root })).lines.map((l) => l.split(' ')[0])
  f.put(`rules/${step}.json`, ids.map((id) => ({ id, verdict: 'pass', why: 'x' })))
  return ids
}
const video = (t, flow = {}, files = {}) => {
  const f = folder(t, { files })
  f.put('video.json', { slug: 'x', title: 'X', pitch: { id: '5a3c9e21' }, paths: { output: f.output }, ...(flow === null ? {} : { flow }) })
  f.yt = (...args) => spawnSync(process.execPath, [CLI, ...args], { cwd: f.root, encoding: 'utf8', env: { ...process.env, HOME: f.base, YT_SESSIONS: join(f.base, 'ties'), [`${runtimeName().toUpperCase()}_CODE_SESSION_ID`]: 's1' } })
  f.state = (id) => JSON.parse(f.yt('--json').stdout).stages.find((s) => s.id === id)
  return f
}

test('off folder: says off, exit 0, writes nothing', (t) => {
  const f = video(t, null)
  for (const args of [[], ['--json'], ['start', 'brief'], ['pause', 'stop']]) assert.equal(f.yt(...args).status, 0)
  assert.match(f.yt().stdout, /off for this video/)
  assert.equal(existsSync(join(f.root, 'flow')), false)
})

test('outside a video folder it refuses', (t) => {
  const f = folder(t)
  const r = spawnSync(process.execPath, [CLI], { cwd: f.base, encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /video folder/)
})

test('the list names the next step, and --json carries every stage', (t) => {
  const f = video(t)
  const r = f.yt()
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /^Flow: next is /)
  const j = JSON.parse(f.yt('--json').stdout)
  assert.equal(j.stages.length, 17)
  assert.deepEqual(j.stages.slice(0, 4).map((x) => x.id), ['start', 'thumbnail', 'title', 'hook'])
  // the start is done by its files, but no idea rules check stands: it is reopened for the judge
  assert.equal(j.next.id, 'start')
  assert.equal(j.next.state, 'stale')
  assert.match(j.next.why, /rules check missing for idea/)
  assert.match(j.next.how, /the yt:judge agent for the idea step writes rules\/idea\.json/)
  passRules(f, 'idea')
  // the thumbnail comes second, right after the idea (owner, 2026-12-09)
  assert.equal(JSON.parse(f.yt('--json').stdout).next.id, 'thumbnail')
})

test('start and end keep the inputs, the session and what it spent; an end on a missing stage is a failed run', (t) => {
  const f = video(t)
  assert.equal(f.yt('start', 'brief').status, 0)
  const r = f.yt('end', 'brief')
  assert.equal(r.status, 1)
  assert.match(r.stdout, /not done/)
  const [run] = readState(f.root).runs
  assert.deepEqual([run.stage, run.ok, run.session, run.spent], ['brief', false, 's1', 0])
  assert.match(run.hash, /^[0-9a-f]+$/)
})

test('the third start on the same inputs after two failures refuses, and the owner can accept it', (t) => {
  const f = video(t)
  for (let i = 0; i < 2; i++) { f.yt('start', 'brief'); f.yt('end', 'brief', '--failed', 'no record') }
  const r = f.yt('start', 'brief')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /no record.*waits for the owner/s)
  assert.equal(f.yt('accept', 'brief').status, 2)
  assert.equal(f.yt('accept', 'storyboard', 'yes').status, 1)
  assert.equal(f.yt('accept', 'brief', 'leave it').status, 0)
  // the word lets it run again; the brief still has to be written
  assert.equal(f.state('brief').state, 'missing')
  assert.equal(f.yt('start', 'brief').status, 0)
  f.yt('end', 'brief', '--failed', 'again')
  assert.equal(f.state('brief').state, 'missing')
})

test('the owner can take another failed stage as it is', (t) => {
  const f = video(t)
  for (let i = 0; i < 2; i++) { f.yt('start', 'hook'); f.yt('end', 'hook', '--failed', 'no data') }
  assert.equal(f.state('hook').state, 'failed')
  // accepting a stage needs its rules check first
  const refused = f.yt('accept', 'hook', 'leave it')
  assert.equal(refused.status, 1)
  assert.match(refused.stderr, /hook is not accepted: rules check missing for hook/)
  passRules(f, 'hook')
  assert.equal(f.yt('accept', 'hook', 'leave it').status, 0)
  assert.equal(f.state('hook').state, 'done')
})

test('end of a done stage needs its rules check current, every YouTuber fail waived in the owner\'s words, and the options judged', (t) => {
  const f = video(t, {}, { 'hook/candidates.json': { candidates: [{ id: 'a', sentence: 's', facts: [] }] }, 'hook/candidates.md': 'x' })
  f.yt('resume', 'go')
  f.put('hook/pick.json', { id: 'a', family: 'f', sentence: 's', words: 'that one', at: '2026-12-09T10:00:00Z' })
  f.yt('start', 'hook')
  let r = f.yt('end', 'hook')
  assert.equal(r.status, 1)
  assert.match(r.stderr, /hook is not ended: rules check missing for hook.*the hook options are not judged/)
  const ids = passRules(f, 'hook')
  f.put('rules/hook.json', ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'waived', why: 'owner said fine' })))
  assert.match(f.yt('end', 'hook').stderr, /waived for hook without the owner's words in quotes/)
  f.put('rules/hook.json', ids.map((id, k) => ({ id, verdict: k ? 'pass' : 'waived', why: 'owner, 2026-12-09: "fine for this one"' })))
  f.put('judge/hook.json', { step: 'hook', judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options: [{ id: 'a', score: 7, verdict: 'keep', fails: [], notes: [], why: 'clear' }] })
  assert.match(f.yt('end', 'hook').stderr, /not stamped/)
  assert.equal(spawnSync(process.execPath, [RULES, 'judgment', 'hook', '--stamp'], { cwd: f.root, encoding: 'utf8', env: { ...process.env, HOME: f.base } }).status, 0)
  r = f.yt('end', 'hook')
  assert.equal(r.status, 0, r.stderr)
  // --failed is never held back: a failed run is on the record either way
  assert.equal(f.yt('end', 'brief', '--failed', 'no record').status, 1)
  assert.doesNotMatch(f.yt('end', 'brief', '--failed', 'no record').stderr, /rules check/)
})

test('a run of another session: not started again while it is about, and never ended here', (t) => {
  const f = video(t)
  f.yt('start', 'brief')
  const as = (id) => writeState(f.root, (s) => { s.runs[0].session = id; s.sessions[id] = { startedAt: null, printed: null, sent: [], at: Date.now() } })
  as('s2')
  assert.match(f.yt('start', 'brief').stderr, /another session is on/)
  assert.match(f.yt('end', 'brief').stderr, /another session's/)
  writeState(f.root, (s) => { s.sessions.s2.at = Date.now() - 31 * 60e3 })
  assert.equal(f.yt('start', 'brief').status, 0)
  assert.deepEqual(readState(f.root).runs.map((r) => r.why), ['started again', ''])
})

test('after the first look at what was there, resume needs the owner\'s words', (t) => {
  const f = video(t, {}, { 'cut.json': JSON.stringify({ name: 'v', sources: {}, beats: [{ label: 'a', placeholder: 5, voice: 'A line.' }] }) })
  f.yt()
  assert.equal(readState(f.root).baselineOpen, true)
  assert.match(f.yt().stdout, /yt flow resume "<their words>"/)
  assert.equal(f.yt('resume').status, 2)
  assert.equal(f.yt('resume', ' ').status, 2)
  assert.equal(readState(f.root).paused.why, 'baseline')
  // a pause of the owner's own does not stand in for it
  f.yt('pause', 'stop'); assert.equal(f.yt('resume').status, 2)
  assert.equal(f.yt('resume', 'fine as it is').status, 0)
  const s = readState(f.root)
  assert.deepEqual([s.paused, s.baselineOpen, s.baselineWords], [null, false, 'fine as it is'])
  f.yt('pause', 'stop'); assert.equal(f.yt('resume').status, 0)
})

test('a baseline that is gone is named, never written again', (t) => {
  const f = video(t)
  f.yt()
  rmSync(join(f.root, 'flow', 'baseline.json'))
  const r = f.yt()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /baseline\.json is gone; restore it/)
  assert.equal(existsSync(join(f.root, 'flow', 'baseline.json')), false)
})

test('pause needs the words; resume clears it', (t) => {
  const f = video(t)
  assert.equal(f.yt('pause').status, 2)
  assert.equal(f.yt('pause', ' ').status, 2)
  assert.equal(f.yt('pause', 'stop the flow').status, 0)
  assert.match(f.yt().stdout, /stop the flow/)
  assert.equal(f.yt('resume').status, 0)
  assert.equal(readState(f.root).paused, null)
})

test('an unknown stage and a broken state file are named', (t) => {
  const f = video(t)
  assert.match(f.yt('start', 'bref').stderr, /no stage "bref"/)
  f.put('flow/state.json', '{')
  const r = f.yt()
  assert.equal(r.status, 1)
  assert.match(r.stderr, /state\.json/)
})

test('the voice draft can\'t start before a voice style is picked', (t) => {
  const f = video(t, {}, { 'cut.json': { beats: [{ scene: 'A', label: 'one', placeholder: 4 }] } })
  f.yt('resume', 'go')
  const r = f.yt('start', 'draft')
  assert.equal(r.status, 1)
  // the judge scores the styles before the owner sees them
  assert.match(r.stderr, /pick a voice style first: the style options are not judged\. the yt:judge agent for the style step/)
  f.put('video.json', { ...f.read('video.json'), voice: { style: 'building-games' } })
  // picked, but a style picked with no rules check or scores is reopened, and the draft still waits
  assert.match(f.yt('start', 'draft').stderr, /pick a voice style first: rules check missing for style/)
  passRules(f, 'style')
  const options = stepOptions('style', { root: f.root, config: f.read('video.json') }).map((o) => ({ id: o.id, score: 7, verdict: 'keep', fails: [], notes: [], why: 'fine' }))
  f.put('judge/style.json', { step: 'style', judge: { model: 'm', at: '2026-12-09T10:00:00Z' }, options })
  assert.equal(spawnSync(process.execPath, [RULES, 'judgment', 'style', '--stamp'], { cwd: f.root, encoding: 'utf8', env: { ...process.env, HOME: f.base } }).status, 0)
  const r2 = f.yt('start', 'draft')
  assert.equal(r2.status, 0, r2.stderr)
})

test('a preview older than the cut is a warning with its build time, in the text and the json', (t) => {
  const f = video(t)
  const raw = { fps: 30, beats: [{ label: 'One', src: 'A', in: 0, dur: 3 }], media: { A: '/x/a.mp4' } }
  f.put('cut.json', raw)
  const preview = join(f.output, 'preview', 'cut-focus.mp4')
  mkdirSync(join(f.output, 'preview'), { recursive: true })
  writeFileSync(preview, 'x')
  writeStamp(preview, 'deadbeef', { clock: 'frames', now: new Date(2026, 11, 14, 9, 5) })
  assert.match(f.yt().stdout, /warning: preview is stale: cut-focus\.mp4 was built 09:05 from an older cut; run yt cut preview --focus --for-review/)
  assert.equal(JSON.parse(f.yt('--json').stdout).preview.state, 'stale')
})
