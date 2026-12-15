// yt voice bakeoff [--beats <count | labels or numbers>] [--writers codex,<runtime>] [--versions N] [--judges N|a,b,c] [--judge-model <id>] [--jobs N] [--seed N] [--dry-run]
// Owner request (C360 item 5): which writer model writes the better lines? For N beats (default 20) every writer writes versions from the
// same facts, frames and style (yt voice live --redo in a scratch copy, so the real draft is never touched). The versions are pooled,
// shuffled and renamed, and the Codex panel of yt voice auto scores them blind. The ranked report goes to <video>/bakeoffs/.
// It informs the default --writer-model. It never picks a line and never writes voice-draft.json or cut.json.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { BATCH, targetsOf } from './lib/auto.mjs'
import { bakeoffRun, linesMd, withLimitRetry, parseArgs, parsePart, parseWriter, reportMd, spread, WRITERS } from './lib/bakeoff.mjs'
import { critique, criticRewrite, rewriteFlagged } from './lib/critic.mjs'
import { modelCallFull } from './lib/model-call.mjs'
import { draftProblems } from './lib/draft.mjs'
import { allVerdicts } from './lib/verdict-run.mjs'
import { goldFor } from './gold.mjs'
import { pool, realDeps, spawnP } from './auto.mjs'

const YT = () => process.env.YT_AUTO_YT || join(FOUNDATION_ROOT, 'bin', 'yt')
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

/** The real writer step: one writer's versions for the labels, { lines: Map(label -> [version]), ms, why }. Runs yt voice live in scratch copies. */
export function realWriter({ root, opts, say, work, beats = [], stats = new Map() }) {
  const base = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8'))
  const draft0 = JSON.parse(readFileSync(join(root, 'voice-draft.json'), 'utf8'))
  let n = 0
  return async (writer, labels) => {
    const w = parseWriter(writer)
    const dw = w.kind === 'mix' ? w.draft : w
    const video = { ...base, models: { ...(base.models ?? {}), scriptWriter: [WRITERS[dw.kind]] }, ...(dw.kind === 'codex' && (dw.model || dw.effort) ? { codex: { ...(base.codex ?? {}), ...(dw.model ? { model: dw.model } : {}), ...(dw.effort ? { effort: dw.effort } : {}) } } : {}) }
    const extra = dw.kind === 'runtime' ? [...(dw.model ? ['--model', dw.model] : []), ...(dw.effort ? ['--effort', dw.effort] : [])] : []
    const groups = chunks(labels, BATCH)
    const runs = groups.flatMap((g, k) => Array.from({ length: opts.versions }, (_, t) => ({ g, k, t })))
    const id = n++
    const out = new Map(labels.map((l) => [l, []]))
    const fails = []
    let ms = 0
    let waited = 0
    await pool(runs, opts.writerJobs, async ({ g, k, t }) => {
      const dir = join(work, `${id}-${k}-${t}`)
      mkdirSync(dir)
      for (const e of readdirSync(root)) if (e !== 'voice-draft.json' && e !== 'video.json') { try { symlinkSync(join(root, e), join(dir, e)) } catch { /* a name that cannot link is not needed */ } }
      copyFileSync(join(root, 'voice-draft.json'), join(dir, 'voice-draft.json'))
      writeFileSync(join(dir, 'video.json'), `${JSON.stringify(video, null, 2)}\n`)
      const t0 = Date.now()
      const r = await withLimitRetry(() => spawnP(YT(), ['voice', 'live', '--redo', '--beats', g.map((l) => beats.findIndex((b) => b.label === l) + 1).join(','), '--take', `${t + 1}/${opts.versions}`, '--monologue', '--no-critic', ...extra], { cwd: dir }))
      waited += r.waited
      ms += Date.now() - t0
      // a must-say line the run could not keep (any beat of the cut) exits non-zero after the draft is written; only that is let through
      const draftKept = /missing from the live draft; the draft and the report are written/.test(r.out) && !/^yt voice: (?!must-say missing|\d+ must-say line)/m.test(r.out)
      if (r.code && !draftKept) {
        if (process.env.YT_BAKEOFF_DEBUG) writeFileSync(join(process.env.YT_BAKEOFF_DEBUG, `fail-${id}-${k}-${t}.txt`), r.out)
        fails.push(r.out.trim().split('\n').slice(-2).join(' '))
        return say(`writer ${writer} batch ${k + 1} take ${t + 1} failed: ${fails.at(-1).slice(0, 160)}`)
      }
      const got = JSON.parse(readFileSync(join(dir, 'voice-draft.json'), 'utf8'))
      for (const label of g) {
        const had = new Set((draft0.beats.find((d) => d.label === label)?.versions ?? []).map((v) => v.id))
        for (const v of got.beats.find((d) => d.label === label)?.versions ?? []) if (!had.has(v.id)) out.get(label).push(v)
      }
    })
    const parts = w.kind === 'mix' ? { critic: w.critic, rewrite: w.rewrite } : w.criticEffort && w.model ? { critic: { kind: w.kind, model: w.model, effort: w.criticEffort }, rewrite: { kind: w.kind, model: w.model, effort: w.effort } } : null
    if (parts) {
      const t0 = Date.now()
      const calls = { critic: { claude: 0, codex: 0 }, rewrite: { claude: 0, codex: 0 } }
      const call = ({ step, system, user }) => {
        const part = parts[step]
        calls[step][part.kind === 'codex' ? 'codex' : 'claude']++
        return modelCallFull(part.kind === 'codex' ? { backend: 'codex', codexModel: part.model, codexEffort: part.effort, effort: part.effort, system, user } : { backend: 'default', model: part.model, effort: part.effort, system, user }).then((x) => x.text)
      }
      const c = await criticRewrite({ lines: out, beats, criticEffort: parts.critic.effort, rewriteEffort: parts.rewrite.effort, call })
      ms += Date.now() - t0
      const sum = (k) => calls.critic[k] + calls.rewrite[k]
      stats.set(writer, { draftRuns: runs.length, draftBackend: dw.kind === 'codex' ? 'codex' : 'claude', claudeCalls: sum('claude'), codexCalls: sum('codex') })
      say(`writer ${writer}: critic flagged ${c.flagged}, rewrote ${c.rewritten}; critic+rewrite calls claude ${sum('claude')}, codex ${sum('codex')}`)
      return { lines: c.lines, ms, waited, why: fails[0] ?? 'no lines written' }
    }
    stats.set(writer, { draftRuns: runs.length, draftBackend: dw.kind === 'codex' ? 'codex' : 'claude', claudeCalls: 0, codexCalls: 0 })
    return { lines: out, ms, waited, why: fails[0] ?? 'no lines written' }
  }
}

/** API prices in USD per 1M tokens, in / out, by model name part (owner, 2026-12-15). */
export const PRICES = [['opus', 4, 20], ['sonnet', 2, 10], ['astra', 8, 40], ['terra', 1, 5]]
export const priceOf = (model) => PRICES.find(([k]) => String(model).includes(k)) ?? null
const tok = (s) => Math.ceil(String(s).length / 4)

/** One call of a part ({ kind, model, effort }), with the counts of calls and of estimated tokens (characters / 4) added to tally. */
export function partCall(part, tally, ask = modelCallFull) {
  return async ({ system, user }) => {
    const r = await ask(part.kind === 'codex' ? { backend: 'codex', codexModel: part.model, codexEffort: part.effort, effort: part.effort, system, user } : { backend: 'default', model: part.model, effort: part.effort, system, user })
    tally.calls[part.kind === 'codex' ? 'codex' : 'claude']++
    tally.tokIn += tok(system) + tok(user)
    tally.tokOut += tok(r.text)
    return r.text
  }
}
const newTally = () => ({ calls: { claude: 0, codex: 0 }, tokIn: 0, tokOut: 0 })
export const costOf = (model, t) => { const p = priceOf(model); return p ? (t.tokIn * p[1] + t.tokOut * p[2]) / 1e6 : null }

/**
 * Shared critic mode: write(writer, labels) -> lines. 'draft' is the draft's newest line per beat, unchanged. A rewriter fixes only the lines
 * the one shared critic pass flagged, at its own model and effort. Returns { write, flags(), tallies } (tallies: Map name -> tally, 'critic' too).
 */
export function sharedWriter({ draft, beats, critic, rewriters, ask }) {
  const tallies = new Map([['critic', newTally()], ...rewriters.map((r) => [r.name, newTally()])])
  const newest = (labels) => new Map(labels.map((l) => { const vs = draft.beats.find((d) => d.label === l)?.versions ?? []; return [l, vs.length ? [vs.at(-1)] : []] }))
  let shared = null
  const flagsOf = (labels) => (shared ??= critique({ lines: newest(labels), beats, effort: critic.effort, call: ({ step: _s, ...o }) => partCall(critic, tallies.get('critic'), ask)(o) }))
  const write = async (writer, labels) => {
    const lines = newest(labels)
    if (writer === 'draft') return { lines, ms: 0 }
    const r = rewriters.find((x) => x.name === writer)
    const flags = await flagsOf(labels)
    const t0 = Date.now()
    const c = await rewriteFlagged({ lines, beats, flags, effort: r.effort, call: ({ step: _s, ...o }) => partCall(r, tallies.get(r.name), ask)(o) })
    return { lines: c.lines, ms: Date.now() - t0 }
  }
  return { write, flags: flagsOf, tallies }
}

export async function runBakeoff(args, { fail, project, loadBeats, styleFor, roomOf, lintOf, rulesTextOf, passagesFor = () => [], deps = null }) {
  const opts = parseArgs(args, fail)
  const p = project()
  const file = join(p.root, 'voice-draft.json')
  if (!existsSync(file)) return fail(`no voice draft at ${file}`)
  const draft = JSON.parse(readFileSync(file, 'utf8'))
  const bad = validate('voice-draft', draft)
  if (bad.length) return fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) return fail(wrong.join('\n'))
  const s = styleFor(p, { need: true })
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'auto', { wordsPerSec: roomOf(s) })
  const at = new Map(beats.map((b) => [b.label, `${fmtTimeline(b.start)} ${b.label}`]))
  const { need } = targetsOf({ draft, beats, only: opts.list ? opts.list.map((x) => (/^\d+$/.test(x) ? beats[Number(x) - 1]?.label : beats.find((b) => b.label === x)?.label) ?? fail(`no beat "${x}" in the cut`)) : null })
  const listed = opts.list?.map((x) => (/^\d+$/.test(x) ? beats[Number(x) - 1]?.label : beats.find((b) => b.label === x)?.label)).filter((l) => draft.beats.find((d) => d.label === l)?.versions?.length)
  const labels = opts.sharedCritic && listed ? listed : opts.list ? need : spread(need.filter((l) => beats.find((b) => b.label === l)?.facts?.length), opts.count)
  if (!labels.length) return fail('no beat to try: every beat is silent, covered, or the owner\'s own words')
  const say = (m) => console.log(m)
  if (opts.dry) {
    for (const l of labels) console.log(at.get(l))
    return console.log(`dry run: ${labels.length} beats, writers ${opts.writers.join(', ')}, ${opts.versions} takes each, panel ${opts.judges.join(', ')}; nothing called or written`)
  }
  const work = mkdtempSync(join(tmpdir(), 'yt-bakeoff-'))
  const beatsByLabel = new Map(beats.map((b) => [b.label, b]))
  const stats = new Map()
  const verdictList = allVerdicts(p.root, p.config)
  const autoOpts = { judges: opts.judges, judgeModel: opts.judgeModel, jobs: opts.jobs, versions: opts.versions, monologue: true, writerModel: null }
  const criticPart = opts.sharedCritic ? parsePart(opts.sharedCritic, 'high') : null
  const rewritePart = (n) => ({ name: n, ...parsePart(n, 'low') })
  const shared = criticPart ? sharedWriter({ draft, beats, critic: criticPart, rewriters: opts.rewriters.map(rewritePart) }) : null
  const real = deps ?? (() => {
    const d = realDeps({ root: p.root, style: { rulesText: rulesTextOf?.(p, s) }, opts: autoOpts, say, lintOf, beatsByLabel, verdictList, real: [], gold: goldFor(p.config), judgeName: 'voice-bakeoff' })
    return { write: shared ? shared.write : realWriter({ root: p.root, opts, say, work, beats, stats }), judge: d.judge, done: () => { d.done?.(); rmSync(work, { recursive: true, force: true }) } }
  })()
  let r
  try {
    r = await bakeoffRun({ writers: opts.writers, labels, beats, write: real.write, lint: (d) => lintOf(p, s, d, beats), judge: real.judge, seed: opts.seed, concurrency: opts.concurrency, say })
  } finally {
    real.done?.()
  }
  const at0 = new Date().toISOString()
  const md = reportMd(r.ranked, { at: at0, writers: r.ranked.table.map((x) => x.writer), refused: r.refused, waits: r.waits, pictures: Object.fromEntries(labels.map((l) => [l, beatsByLabel.get(l)?.picture || beatsByLabel.get(l)?.note || ''])), beatCount: r.set.items.length, versions: opts.versions, seed: opts.seed })
  const dir = join(p.root, 'bakeoffs')
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `${at0.slice(0, 10)}-writer-bakeoff.md`)
  writeFileSync(out, md)
  const sbs = join(dir, `${at0.slice(0, 10)}-writer-lines.md`)
  writeFileSync(sbs, linesMd({ written: r.written, lintText: r.lintText, info: { at: at0, writers: opts.writers, skipped: r.refused.map((x) => `${x.writer} (refused or no lines)`), beats: labels.filter((l) => r.set.items.some((i) => i.label === l)).map((l) => ({ label: l, time: fmtTimeline(beatsByLabel.get(l).start), picture: beatsByLabel.get(l)?.picture || beatsByLabel.get(l)?.note || '' })) } }))
  console.log(`side by side: ${sbs}`)
  if (shared) {
    const flags = await shared.flags(labels)
    const rows = [['draft', null, null], ...opts.rewriters.map((n) => [n, n.replace(/^[^:]+:/, '').replace(/@.*/, ''), shared.tallies.get(n)])]
    const lineCount = (w) => [...(r.written[w]?.values() ?? [])].reduce((n, x) => n + x.length, 0)
    const crit = shared.tallies.get('critic')
    const critCost = costOf(criticPart.model, crit)
    const L = [`# Shared critic pass, ${at0}`, '', `One ${opts.sharedCritic} pass over the newest line of each beat, then each rewriter (low) fixed only the flagged lines. The unchanged draft is the baseline.`, '', '## Critique (flags per beat)', '']
    for (const l of labels) { const m = flags.get(l); L.push(`- ${at.get(l)}: ${m?.size ? [...m].map(([id, why]) => `${id}: ${why}`).join('; ') : 'no flag'}`) }
    L.push('', `Critic: ${crit.calls.claude} Claude calls, ${crit.calls.codex} Codex calls, about ${crit.tokIn} tokens in and ${crit.tokOut} out (estimated, characters / 4), about $${critCost?.toFixed(4) ?? 'n/a'}.`, '', '## Calls and cost (estimated from prompt and reply length, characters / 4; no real token counts are kept)', '')
    for (const [n, m, t] of rows.slice(1)) {
      const c = costOf(m, t)
      const nl = lineCount(n)
      L.push(`- ${n}: ${t.calls.claude} Claude calls, ${t.calls.codex} Codex calls, about ${t.tokIn} in / ${t.tokOut} out, rewrite $${c?.toFixed(4) ?? 'n/a'}, per line $${c != null && nl ? (c / nl).toFixed(5) : 'n/a'}, per line with the critic's share $${c != null && nl ? ((c + (critCost ?? 0)) / nl).toFixed(5) : 'n/a'}`)
    }
    writeFileSync(join(dir, `${at0.slice(0, 10)}-shared-critic.md`), `${L.join('\n')}\n`)
    for (const x of L.slice(L.indexOf('## Calls and cost (estimated from prompt and reply length, characters / 4; no real token counts are kept)') + 2)) console.log(x)
    console.log(`critic: ${crit.calls.claude} Claude calls, $${critCost?.toFixed(4)}`)
  }
  for (const x of r.refused) console.log(`not run: ${x.writer}: ${x.why}`)
  for (const x of r.ranked.table) console.log(`${x.writer}: mean ${x.mean?.toFixed(2) ?? 'n/a'}, min ${x.min?.toFixed(1) ?? 'n/a'}, words ${x.words?.toFixed(1) ?? 'n/a'}, ${x.secPerLine?.toFixed(0) ?? 'n/a'} s/line, best-per-beat ${x.bestMean?.toFixed(2) ?? 'n/a'}, wins ${x.wins.toFixed(1)}/${r.ranked.beatRows.length}, clean ${x.clean}/${x.written}`)
  for (const [w, x] of shared ? [] : stats) console.log(`${w}: draft runs ${x.draftRuns} (${x.draftBackend}), critic+rewrite calls claude ${x.claudeCalls}, codex ${x.codexCalls}`)
  console.log(`report: ${out}\nit informs --writer-model; no line was picked and voice-draft.json is unchanged`)
}
