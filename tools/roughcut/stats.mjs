// yt stats [--since 2026-11-09T14:00Z] [--json] [--file timings.jsonl] [--idle 10]
// Reads timings.jsonl (one line per build, motion render run or beat loop) and prints where the time went: builds and their failures,
// median and max per step, the slowest shots and how often they re-rendered, the rules that failed most, and idle gaps between runs.
import fs from 'node:fs'

import { pathToFileURL } from 'node:url'

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { detailLines } from './build.mjs'
import { timingsFile } from '../core/lib/timings.mjs'

const median = (a) => {
  if (!a.length) return 0
  const s = [...a].sort((x, y) => x - y)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const r1 = (x) => +x.toFixed(1)

export function readLines(file) {
  if (!fs.existsSync(file)) return []
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
}

/** The shots rendered in a line: a motion run's own, and the ones a build's focus step reported. */
function shotsOf(line) {
  if (line.kind === 'motion') return line.shots ?? []
  if ((line.kind ?? 'build') === 'build') return (line.steps ?? []).flatMap((s) => s.detail?.motion?.shots ?? [])
  return []
}

export function computeStats(lines, { since = null, idleMin = 10 } = {}) {
  const t0 = since ? Date.parse(since) : 0
  const rows = lines.filter((l) => Date.parse(l.at) >= t0).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const builds = rows.filter((l) => (l.kind ?? 'build') === 'build')
  const motion = rows.filter((l) => l.kind === 'motion')
  const beats = rows.filter((l) => l.kind === 'beat')

  // failures: by the step that stopped the build, and by QA rule
  const failSteps = {}
  const rules = {}
  for (const b of builds) {
    if (!b.ok) { const s = (b.steps ?? []).find((x) => !x.ok); if (s) failSteps[s.name] = (failSteps[s.name] ?? 0) + 1; }
    for (const s of b.steps ?? []) for (const [r, n] of Object.entries(s.detail?.qa?.rules ?? {})) rules[r] = (rules[r] ?? 0) + n
  }

  // seconds per step
  const per = {}
  for (const b of builds) for (const s of b.steps ?? []) (per[s.name] ??= []).push(s.sec)
  const steps = Object.fromEntries(Object.entries(per).map(([k, v]) => [k, { runs: v.length, median: r1(median(v)), max: r1(Math.max(...v)), total: r1(v.reduce((a, b) => a + b, 0)) }]))

  // shots
  const shots = {}
  for (const l of [...motion, ...builds]) for (const s of shotsOf(l)) {
    const e = (shots[s.name] ??= { renders: 0, cached: 0, sec: 0, max: 0, why: {} })
    if (s.cached) e.cached++
    else { e.renders++; e.sec += s.sec; e.max = Math.max(e.max, s.sec); for (const w of s.why ?? []) e.why[w] = (e.why[w] ?? 0) + 1; }
  }
  const slowest = Object.entries(shots).filter(([, e]) => e.renders).map(([name, e]) => ({ name, renders: e.renders, cached: e.cached, totalSec: r1(e.sec), maxSec: r1(e.max), why: e.why })).sort((a, b) => b.totalSec - a.totalSec).slice(0, 10)

  // idle gaps between runs
  const gaps = []
  for (let i = 1; i < rows.length; i++) {
    const prevEnd = Date.parse(rows[i - 1].at) + (rows[i - 1].total ?? rows[i - 1].sec ?? 0) * 1000
    const gap = (Date.parse(rows[i].at) - prevEnd) / 60000
    if (gap > idleMin) gaps.push({ from: new Date(prevEnd).toISOString(), to: rows[i].at, minutes: r1(gap) })
  }

  const why = {}
  for (const l of rows) { const w = l.why ?? '(none)'; why[w] = (why[w] ?? 0) + 1; }
  const beatStages = {}
  for (const b of beats) for (const [k, v] of Object.entries(b.stages ?? {})) (beatStages[k] ??= []).push(v)

  return {
    since,
    idleMin,
    runs: rows.length,
    builds: { count: builds.length, ok: builds.filter((b) => b.ok).length, failed: builds.filter((b) => !b.ok).length, failedAtStep: failSteps, totalMin: r1(builds.reduce((a, b) => a + (b.total ?? 0), 0) / 60) },
    steps,
    lastBuild: builds.length ? { at: builds[builds.length - 1].at, ok: builds[builds.length - 1].ok, total: builds[builds.length - 1].total, steps: (builds[builds.length - 1].steps ?? []).map((x) => ({ name: x.name, ok: x.ok, sec: x.sec, detail: detailLines(x) })) } : null,
    motion: { runs: motion.length, totalMin: r1(motion.reduce((a, m) => a + (m.sec ?? 0), 0) / 60), shotsRendered: motion.reduce((a, m) => a + (m.shots ?? []).filter((s) => !s.cached).length, 0) },
    beatLoops: { runs: beats.length, stages: Object.fromEntries(Object.entries(beatStages).map(([k, v]) => [k, { median: r1(median(v)), max: r1(Math.max(...v)) }])) },
    slowestShots: slowest,
    rules: Object.entries(rules).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([rule, errors]) => ({ rule, errors })),
    idleGaps: gaps,
    why: Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([text, runs]) => ({ why: text, runs })),
  }
}

const fmt = (s) => (s >= 90 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s` : `${s} s`)

export function formatStats(st) {
  const out = []
  out.push(`yt stats${st.since ? ` since ${st.since}` : ''}: ${st.runs} runs`)
  out.push('')
  out.push(`builds: ${st.builds.count} (${st.builds.ok} ok, ${st.builds.failed} stopped), ${st.builds.totalMin} min in all`)
  const fa = Object.entries(st.builds.failedAtStep)
  if (fa.length) out.push(`  stopped at: ${fa.map(([k, v]) => `${k} ${v}`).join(', ')}`)
  out.push('')
  out.push('step         runs   median      max     total')
  for (const [k, v] of Object.entries(st.steps)) out.push(`  ${k.padEnd(10)} ${String(v.runs).padStart(4)} ${fmt(v.median).padStart(8)} ${fmt(v.max).padStart(8)} ${fmt(v.total).padStart(9)}`)
  if (st.lastBuild) {
    out.push('')
    out.push(`last build (${String(st.lastBuild.at).slice(0, 16)}, ${st.lastBuild.ok ? 'ok' : 'stopped'}, ${fmt(st.lastBuild.total)}):`)
    for (const x of st.lastBuild.steps) {
      out.push(`  ${x.name.padEnd(10)} ${x.ok ? 'ok' : 'FAILED'} ${fmt(x.sec).padStart(8)}`)
      for (const l of x.detail) out.push(`      ${l}`)
    }
  }
  out.push('')
  out.push(`motion render runs: ${st.motion.runs} (${st.motion.totalMin} min outside builds, ${st.motion.shotsRendered} shots rendered)`)
  if (st.beatLoops.runs) out.push(`beat loops: ${st.beatLoops.runs}; ${Object.entries(st.beatLoops.stages).map(([k, v]) => `${k} ${fmt(v.median)} median`).join(', ')}`)
  out.push('')
  out.push('slowest shots (total render seconds, renders, cached runs, why it re-rendered):')
  for (const s of st.slowestShots) out.push(`  ${s.name.padEnd(24)} ${fmt(s.totalSec).padStart(8)}  ${String(s.renders).padStart(3)}x  max ${fmt(s.maxSec)}  cached ${s.cached}  ${Object.entries(s.why).map(([k, v]) => `${k} ${v}`).join(', ')}`)
  if (!st.slowestShots.length) out.push('  (no shot detail in this range)')
  out.push('')
  out.push('rules that failed most (error flags in qa runs with detail):')
  for (const r of st.rules) out.push(`  ${r.rule.padEnd(26)} ${r.errors}`)
  if (!st.rules.length) out.push('  (none recorded in this range)')
  out.push('')
  out.push(`idle gaps between runs over ${st.idleMin} min:`)
  for (const g of st.idleGaps) out.push(`  ${g.from.slice(0, 16)} to ${g.to.slice(0, 16)}  ${fmt(g.minutes * 60)}`)
  if (!st.idleGaps.length) out.push('  (none)')
  out.push('')
  out.push('what the runs were for:')
  for (const w of st.why) out.push(`  ${String(w.runs).padStart(3)}  ${w.why}`)
  return out.join('\n')
}

export function main(args, { cwd = process.cwd(), env = process.env, log = console.log } = {}) {
  const val = (name) => { const k = args.indexOf(name); return k >= 0 ? args[k + 1] : null }
  let file = val('--file')
  if (!file) {
    const root = resolveProjectRoot({ cwd, env })
    if (!root) throw new Error(`run yt stats in a video folder (no video.json in ${cwd} or above), or give --file timings.jsonl`)
    file = timingsFile(loadConfig(root).config, env)
  }
  if (!fs.existsSync(file)) throw new Error(`no timings yet at ${file}; run yt build or yt motion render first`)
  const idle = val('--idle')
  const st = computeStats(readLines(file), { since: val('--since'), ...(idle ? { idleMin: Number(idle) } : {}) })
  log(args.includes('--json') ? JSON.stringify(st, null, 2) : formatStats(st))
  return true
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)) } catch (e) { console.error(`yt stats: ${e.message}`); process.exit(1) }
}
