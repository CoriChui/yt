#!/usr/bin/env node
// Stands in for the codex CLI in tests. Logs each call ({ args, user, instructions, schema }) to $FAKE_DIR/calls.jsonl and
// prints JSONL events like `codex exec --json`. The Nth call answers with $FAKE_DIR/reply-N.txt, or the highest-numbered one,
// else "fake answer". FAKE_MODE: limit (a usage-limit turn.failed), tool (a command_execution item), crash (exit 1, no events),
// burst (the first $FAKE_BURST_COUNT calls, default 1, fail with a 429 turn.failed, then it answers). FAKE_HOLD_MS holds each call that long and logs
// its start and end to $FAKE_DIR/flight.log (the in-flight cap test).
// Unless FAKE_NO_ROLLOUT is set, it writes a session file under $CODEX_HOME/sessions with the model and the rate limits.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.FAKE_DIR
const args = process.argv.slice(2)
// codex --version: prints $FAKE_VERSION (default 0.177.4); FAKE_VERSION=none prints no version. Never counts as a call.
if (args[0] === '--version') {
  process.stdout.write(process.env.FAKE_VERSION === 'none' ? 'codex-cli dev\n' : `codex-cli ${process.env.FAKE_VERSION ?? '0.177.4'}\n`)
  process.exit(0)
}
const val = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null)
let user = ''
for await (const c of process.stdin) user += c
const conf = args.flatMap((a, i) => (args[i - 1] === '-c' ? [a] : []))
const instrFile = conf.find((c) => c.startsWith('model_instructions_file='))?.split('=')[1]
const schemaFile = val('--output-schema')
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ args, user, instructions: instrFile && existsSync(instrFile) ? readFileSync(instrFile, 'utf8') : null, schema: schemaFile ? JSON.parse(readFileSync(schemaFile, 'utf8')) : null })}\n`)
const n = readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).length
const files = readdirSync(dir).filter((f) => /^reply-\d+\.txt$/.test(f)).sort((a, b) => parseInt(a.slice(6), 10) - parseInt(b.slice(6), 10))
const f = files.find((x) => parseInt(x.slice(6), 10) === n) ?? files.at(-1)
const reply = f ? readFileSync(join(dir, f), 'utf8') : 'fake answer'
const id = `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const ev = (e) => process.stdout.write(`${JSON.stringify(e)}\n`)
const mode = process.env.FAKE_MODE
if (mode === 'crash') {
  process.stderr.write('boom\n')
  process.exit(1)
}
if (process.env.FAKE_HOLD_MS) {
  appendFileSync(join(dir, 'flight.log'), `start ${process.pid}\n`)
  await new Promise((r) => setTimeout(r, Number(process.env.FAKE_HOLD_MS)))
  appendFileSync(join(dir, 'flight.log'), `end ${process.pid}\n`)
}
ev({ type: 'thread.started', thread_id: id })
ev({ type: 'turn.started' })
const rollout = (rl) => {
  if (process.env.FAKE_NO_ROLLOUT) return
  const sd = join(process.env.CODEX_HOME, 'sessions', '2026', '12', '12')
  mkdirSync(sd, { recursive: true })
  writeFileSync(join(sd, `rollout-2026-12-12T10-00-${String(n).padStart(2, '0')}-${id}.jsonl`), [
    { timestamp: '2026-12-12T10:00:00Z', type: 'session_meta', payload: { id } },
    { timestamp: '2026-12-12T10:00:01Z', type: 'turn_context', payload: { model: process.env.FAKE_SERVED ?? 'gpt-fake-1' } },
    { timestamp: '2026-12-12T10:00:02Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: rl } },
  ].map((x) => JSON.stringify(x)).join('\n') + '\n')
}
if (mode === 'burst' && n <= Number(process.env.FAKE_BURST_COUNT ?? 1)) {
  ev({ type: 'turn.failed', error: { message: 'Reconnecting... 1/5 (exceeded retry limit, last status: 429 Too Many Requests)' } })
  process.exit(1)
}
if (mode === 'limit') {
  rollout({ limit_id: 'codex', primary: { used_percent: 100, window_minutes: 10080, resets_at: 1797697786 }, secondary: null, plan_type: 'prolite', rate_limit_reached_type: 'primary' })
  ev({ type: 'turn.failed', error: { message: process.env.FAKE_LIMIT_MSG ?? "You've hit your usage limit. Try again later." } })
  process.exit(1)
}
if (mode === 'tool') ev({ type: 'item.started', item: { id: 'item_0', type: 'command_execution', command: 'ls' } })
ev({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text: reply } })
ev({ type: 'turn.completed', usage: { input_tokens: 100, output_tokens: 10 } })
rollout({ limit_id: 'codex', primary: { used_percent: 12.4, window_minutes: 10080, resets_at: 1797697786 }, secondary: null, plan_type: 'prolite', rate_limit_reached_type: null })
