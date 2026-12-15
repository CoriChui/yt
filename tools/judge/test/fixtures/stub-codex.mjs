#!/usr/bin/env node
// A codex stand-in that writes judge.json and rules.json into its -C folder, as the judge run asks. Logs args and prompt.
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const args = process.argv.slice(2)
if (args[0] === '--version') {
  process.stdout.write('codex-cli 0.177.4\n')
  process.exit(0)
}
const dir = args[args.indexOf('-C') + 1]
let user = ''
for await (const c of process.stdin) user += c
appendFileSync(join(process.env.FAKE_DIR, 'calls.jsonl'), `${JSON.stringify({ args, user })}\n`)
const ev = (e) => process.stdout.write(`${JSON.stringify(e)}\n`)
ev({ type: 'thread.started', thread_id: 't1' })
if (process.env.FAKE_MODE === 'limit') {
  ev({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again later." } })
  process.exit(1)
}
writeFileSync(join(dir, 'judge.json'), JSON.stringify({ step: 'hook', judge: { model: 'stub', at: '2026-12-12T12:00:00Z' }, options: [{ id: 'h1', score: 7, verdict: 'keep', fails: [], notes: [], why: 'ok' }] }))
writeFileSync(join(dir, 'rules.json'), JSON.stringify([{ id: 'HK1', verdict: 'pass', why: 'ok' }]))
ev({ type: 'item.completed', item: { id: 'i', type: 'agent_message', text: 'done' } })
ev({ type: 'turn.completed', usage: {} })
