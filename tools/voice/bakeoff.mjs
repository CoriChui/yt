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
import { bakeoffRun, linesMd, withLimitRetry, parseArgs, parseWriter, reportMd, spread, WRITERS } from './lib/bakeoff.mjs'
import { criticRewrite } from './lib/critic.mjs'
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
      const r = await withLimitRetry(() => spawnP(YT(), ['voice', 'live', '--redo', '--beats', g.map((l) => beats.findIndex((b) => b.label === l) + 1).join(','), '--take', `${t + 1}/${opts.versions}`, '--monologue', ...extra], { cwd: dir }))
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
  const labels = opts.list ? need : spread(need.filter((l) => beats.find((b) => b.label === l)?.facts?.length), opts.count)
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
  const real = deps ?? (() => {
    const d = realDeps({ root: p.root, style: { rulesText: rulesTextOf?.(p, s) }, opts: autoOpts, say, lintOf, beatsByLabel, verdictList, real: [], gold: goldFor(p.config), judgeName: 'voice-bakeoff' })
    return { write: realWriter({ root: p.root, opts, say, work, beats, stats }), judge: d.judge, done: () => { d.done?.(); rmSync(work, { recursive: true, force: true }) } }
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
  for (const x of r.refused) console.log(`not run: ${x.writer}: ${x.why}`)
  for (const x of r.ranked.table) console.log(`${x.writer}: mean ${x.mean?.toFixed(2) ?? 'n/a'}, min ${x.min?.toFixed(1) ?? 'n/a'}, words ${x.words?.toFixed(1) ?? 'n/a'}, ${x.secPerLine?.toFixed(0) ?? 'n/a'} s/line, best-per-beat ${x.bestMean?.toFixed(2) ?? 'n/a'}, wins ${x.wins.toFixed(1)}/${r.ranked.beatRows.length}, clean ${x.clean}/${x.written}`)
  for (const [w, x] of stats) console.log(`${w}: draft runs ${x.draftRuns} (${x.draftBackend}), critic+rewrite calls claude ${x.claudeCalls}, codex ${x.codexCalls}`)
  console.log(`report: ${out}\nit informs --writer-model; no line was picked and voice-draft.json is unchanged`)
}
