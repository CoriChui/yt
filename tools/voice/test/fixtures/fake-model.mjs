#!/usr/bin/env node
// Stands in for the runtime's CLI in tests. Logs each call (args and stdin) to $FAKE_DIR/calls.jsonl. A check call (system prompt starts
// "You check") answers with $FAKE_DIR/check-N.json for the Nth check, or the highest-numbered one; a fix call answers with
// $FAKE_DIR/fix-N.txt for the Nth fix call (or the highest-numbered one), else fix.txt, else "fixed line". The live method (lib/live.mjs): a writer call (system starts "You are the narrator") answers with
// live-N.txt for the Nth writer call, or "live line N"; a rewrite call ("You turn a planned") with rewrite.txt, or the talk it was
// given unchanged; a cold reader call ("You are a first-time viewer") with cold-N.json for the Nth, or the highest, or no issues.
// The holds: a must-say yes-or-no ("You answer yes or no") with yesno-N.txt, or "yes"; a put-back ("You put lines") with restore-N.txt,
// or "restored line"; a trim ("You shorten") with trim-N.txt, or "trimmed line". N counts calls of that kind, else the highest file.
// FAKE_ERROR=1 answers with is_error true ("the model failed"); any other FAKE_ERROR text is the error reply as given (a usage limit, say).
import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const dir = process.env.FAKE_DIR
const args = process.argv.slice(2)
const system = args[args.indexOf('--system-prompt') + 1] ?? ''
let user = ''
for await (const c of process.stdin) user += c
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ args, user })}\n`)
const nth = (start) => readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter((l) => l && JSON.parse(l).args[JSON.parse(l).args.indexOf('--system-prompt') + 1].startsWith(start)).length
const numbered = (re, n) => {
  const files = readdirSync(dir).filter((f) => re.test(f)).sort((a, b) => parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10))
  const f = files.find((x) => parseInt(x.replace(/\D/g, ''), 10) === n) ?? files.at(-1)
  return f ? readFileSync(join(dir, f), 'utf8') : null
}
const out = (result, is_error = false) => process.stdout.write(JSON.stringify({ result, is_error, usage: {} }))
if (process.env.FAKE_ERROR) out(process.env.FAKE_ERROR === '1' ? 'the model failed' : process.env.FAKE_ERROR, true)
else if (system.startsWith('You are the narrator')) {
  const n = nth('You are the narrator')
  const f = join(dir, `live-${n}.txt`)
  out(existsSync(f) ? readFileSync(f, 'utf8') : `live line ${n}`)
} else if (system.startsWith('You turn a planned')) out(existsSync(join(dir, 'rewrite.txt')) ? readFileSync(join(dir, 'rewrite.txt'), 'utf8') : user.replace(/^Rewrite this:\n\n/, ''))
else if (system.startsWith('You answer yes or no')) out(numbered(/^yesno-\d+\.txt$/, nth('You answer yes or no')) ?? 'yes')
else if (system.startsWith('You put lines')) out(numbered(/^restore-\d+\.txt$/, nth('You put lines')) ?? 'restored line')
else if (system.startsWith('You shorten')) out(numbered(/^trim-\d+\.txt$/, nth('You shorten')) ?? 'trimmed line')
else if (system.startsWith('You are a first-time viewer')) out(numbered(/^cold-\d+\.json$/, nth('You are a first-time viewer')) ?? '{"issues":[]}')
else if (system.startsWith('You check')) {
  const n = readFileSync(join(dir, 'calls.jsonl'), 'utf8').split('\n').filter((l) => l && JSON.parse(l).args[JSON.parse(l).args.indexOf('--system-prompt') + 1].startsWith('You check')).length
  const files = readdirSync(dir).filter((f) => /^check-\d+\.json$/.test(f)).sort()
  const f = existsSync(join(dir, `check-${n}.json`)) ? `check-${n}.json` : files.at(-1)
  out(f ? `Here it is:\n${readFileSync(join(dir, f), 'utf8')}` : '{"problems":[]}')
} else out(numbered(/^fix-\d+\.txt$/, nth('You fix')) ?? (existsSync(join(dir, 'fix.txt')) ? readFileSync(join(dir, 'fix.txt'), 'utf8') : 'fixed line'))
