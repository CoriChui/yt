// yt voice rewrite --inputs <file.json> --out <file.json> [--rewriter <spec>] [--jobs N]
// Reruns only the rewrite step of the critic pass from saved inputs, so a new rewriter prompt or model can be tried on the exact payloads
// an earlier rewriter got (owner, 2026-12-15, C385). The inputs file is a list of { n, input: { picture, facts, line, reason, maxWords } }
// entries (other fields are carried through). The rewriter is --rewriter, else video.json voice.rewriter in the current folder.
// It writes <out> and <out>.md next to it. It never touches voice-draft.json or cut.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { parsePart } from './lib/bakeoff.mjs'
import { rewriteOne } from './lib/critic.mjs'
import { partAsk, CRITIC_USAGE } from './lib/critic-run.mjs'
import { modelCallFull } from './lib/model-call.mjs'

const USAGE = 'usage: yt voice rewrite --inputs <file.json> --out <file.json> [--rewriter <spec>] [--jobs N]'
const wordsOf = (t) => (String(t ?? '').trim() ? String(t).trim().split(/\s+/).length : 0)

export function parseRewriteArgs(args, fail) {
  const o = { inputs: null, out: null, rewriter: null, jobs: 4 }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--inputs') o.inputs = args[++i]
    else if (a === '--out') o.out = args[++i]
    else if (a === '--rewriter') o.rewriter = args[++i]
    else if (a === '--jobs') o.jobs = Math.max(1, Number(args[++i]) || 1)
    else return fail(`unknown argument ${a}. ${USAGE}`)
  }
  if (!o.inputs || !o.out) return fail(USAGE)
  return o
}

/** entries: [{ input, ... }]; ask: modelCallFull or a mock. Returns entries with `out`, `words` and `error` added, in order. */
export async function rewriteEntries({ entries, part, ask = modelCallFull, jobs = 4 }) {
  const call = partAsk(part, ask)
  const res = new Array(entries.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(jobs, entries.length) }, async () => {
    while (next < entries.length) {
      const i = next++
      const e = entries[i]
      try {
        const out = await rewriteOne({ input: e.input, effort: part.effort, call: ({ step: _s, ...o }) => call(o) })
        res[i] = { ...e, out, words: wordsOf(out) }
      } catch (err) {
        res[i] = { ...e, out: null, words: 0, error: String(err.message ?? err).slice(0, 300) }
      }
    }
  }))
  return res
}

const short = (s, n = 90) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 3)}...` : t }

export function rewriteMd(rows, { rewriter, inputs }) {
  const L = [`# Rewrite rerun with ${rewriter}`, '', `From ${inputs}. Word counts in brackets.`, '']
  for (const r of rows) {
    const old = Object.keys(r).find((k) => /_out$/.test(k))
    L.push(`## ${r.n ?? ''}`, '', `- draft (${wordsOf(r.input.line)}): ${r.input.line}`, `- critic: ${short(r.input.reason)}`)
    if (old) L.push(`- old ${old.replace(/_out$/, '')} (${wordsOf(r[old])}): ${r[old] || '(silence)'}`)
    L.push(`- new (${r.words}): ${r.error ? `failed: ${r.error}` : r.out || '(silence)'}`, '')
  }
  return L.join('\n')
}

export async function runRewrite(args, { fail, ask = modelCallFull, cwd = process.cwd() } = {}) {
  const o = parseRewriteArgs(args, fail)
  let spec = o.rewriter
  if (!spec && existsSync(join(cwd, 'video.json'))) spec = JSON.parse(readFileSync(join(cwd, 'video.json'), 'utf8')).voice?.rewriter
  if (!spec) return fail(`no rewriter: pass --rewriter or set video.json voice.rewriter. ${CRITIC_USAGE}`)
  const part = parsePart(spec, 'low')
  if (!part) return fail(`rewriter "${spec}": ${CRITIC_USAGE}`)
  const entries = JSON.parse(readFileSync(o.inputs, 'utf8'))
  if (!Array.isArray(entries) || entries.some((e) => !e?.input?.line)) return fail(`${o.inputs}: expected a list of { input: { line, reason, ... } }`)
  const rows = await rewriteEntries({ entries, part, ask, jobs: o.jobs })
  writeFileSync(o.out, `${JSON.stringify({ rewriter: spec, inputs: o.inputs, at: new Date().toISOString(), entries: rows }, null, 2)}\n`)
  const md = o.out.replace(/\.json$/, '') + '.md'
  writeFileSync(md, `${rewriteMd(rows, { rewriter: spec, inputs: o.inputs })}\n`)
  const failed = rows.filter((r) => r.error).length
  console.log(`rewrote ${rows.length - failed} of ${rows.length} with ${spec}${failed ? `, ${failed} failed` : ''}: ${o.out}, ${md}`)
  if (failed) process.exitCode = 1
}
