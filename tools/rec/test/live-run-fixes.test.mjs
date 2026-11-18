// Fixes from the phase 4 live run on the owner's machine (2026-11-09), each pinned by a test.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { loadConfig } from '../../core/lib/project.mjs'
import { windowRegex } from '../../obs/lib/obs.mjs'
import { renderPlan } from '../../cast/lib/render.mjs'
import { transcriptMoments } from '../../moments/lib/find.mjs'
import { sessionTitle, windowLaunch } from '../../session/lib/session.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const { config: base } = loadConfig(null)

test('1: yt session start opens its own terminal window with a title the scene pattern finds', () => {
  const config = { ...base, slug: 'tiny-timer' }
  const title = sessionTitle(config)
  assert.equal(title, 'tiny-timer-rec | recording')
  const scene = config.recording.scenes[config.recording.liveScene]
  assert.ok(windowRegex(scene, config).test(`[Ghostty] ${title}`), 'OBS finds the window by its fixed title')
  const args = windowLaunch({ app: '/Applications/Ghostty.app', title, root: '/v/my video', node: '/n/node', yt: '/f/tools/yt/yt.mjs' })
  assert.deepEqual(args.slice(0, 3), ['-na', '/Applications/Ghostty.app', '--args'])
  assert.ok(args.includes('--window-save-state=never'), 'a new instance does not reopen the owner\'s tabs')
  assert.ok(args.includes('--title=tiny-timer-rec | recording'))
  assert.ok(args.includes('--working-directory=/v/my video'))
  assert.ok(args.includes("--command='/n/node' '/f/tools/yt/yt.mjs' session attach"), args.join('\n'))
})

test('1: yt session lists attach, the step the new window runs', () => {
  const yt = join(here, '..', '..', 'yt', 'yt.mjs')
  const r = spawnSync(process.execPath, [yt, 'session'], { encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /usage: yt session start \| attach \| pane <name>/)
})

test('2: a long cast is not rendered whole unless asked', () => {
  assert.deepEqual(renderPlan(300, {}, 600), { ok: true })
  const long = renderPlan(2418, {}, 600)
  assert.equal(long.ok, false)
  assert.match(long.error, /the cast is 40:18 long; render a stretch with --from and --to, or the whole cast with --all/)
  assert.deepEqual(renderPlan(2418, { from: '22:30' }, 600), { ok: true })
  assert.deepEqual(renderPlan(2418, { all: true }, 600), { ok: true })
  assert.ok(base.cast.maxRenderSec > 0)
})

test('2: yt cast video refuses a long cast before starting the render', () => {
  const dir = mkdtempSync(join(tmpdir(), 'yt-castlong-'))
  const cast = join(dir, 'a.cast')
  writeFileSync(cast, [JSON.stringify({ version: 3, term: { cols: 2, rows: 2 }, timestamp: 0 }), JSON.stringify([2418, 'o', 'x'])].join('\n') + '\n')
  const yt = join(here, '..', '..', 'yt', 'yt.mjs')
  const r = spawnSync(process.execPath, [yt, 'cast', 'video', cast], { cwd: dir, encoding: 'utf8', env: { ...process.env, YT_PROJECT: '' } })
  assert.equal(r.status, 2)
  assert.match(r.stderr, /40:18 long/)
})

const T = s => `2026-11-09T10:${s}.000Z`
const use = (ts, id, name, what) => ({ type: 'assistant', timestamp: T(ts), message: { content: [{ type: 'tool_use', id, name, input: { description: what } }] } })
const result = (ts, id, decision) => ({ type: 'user', timestamp: T(ts), permissionDecision: decision, message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const asked = { decision: 'accept', source: 'user_temporary', grantScope: 'once' }
const rule = { decision: 'accept', source: 'config', reasonType: 'mode' }

test('3: a tool call that waited for a person\'s permission answer is a permission wait, not a long run', () => {
  const entries = [
    use('00:00', 'w', 'Write', 'write the tests'), use('00:01', 'b', 'Bash', 'run the tests'),
    result('09:00', 'w', asked), result('09:01', 'b', rule),
    use('10:00', 'r', 'Bash', 'full test suite'), result('13:00', 'r', rule),
  ]
  const ms = transcriptMoments(entries, 'agent').map(m => `${m.kind}: ${m.text}`)
  assert.ok(ms.includes('permission-wait: Write waited 9 min for a permission answer: write the tests'), ms.join('\n'))
  assert.ok(ms.includes('permission-wait: Bash waited 9 min for a permission answer: run the tests'), 'a call in the same batch waited too')
  assert.ok(ms.includes('long-run: Bash ran 3 min: full test suite'), 'a real long run stays one')
  assert.ok(!ms.some(m => m.startsWith('long-run: Write')))
})

test('4: record-prep clears a fresh agent\'s first-run questions before the take, and opens the session window itself', () => {
  const text = readFileSync(join(here, '..', '..', '..', 'skills', 'record-prep', 'SKILL.md'), 'utf8')
  assert.match(text, /first-run questions/)
  assert.match(text, /folder trust/)
  assert.match(text, /permission mode/)
  assert.match(text, /`yt session start` opens its own terminal window/)
})
