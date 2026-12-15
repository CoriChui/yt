// yt voice bakeoff: the pieces that need no model and no disk (tests run them with the model calls mocked).
// A blind bakeoff of writer models. Each writer writes versions for the same beats; the versions are pooled, shuffled and given
// fresh ids, so the Codex judge panel (lib/auto.mjs) scores them without knowing who wrote what. It informs --writer-model; it never picks a line.
import { RUBRIC_ORDER, RUBRICS } from './auto.mjs'
import { mergeRuns } from './writing.mjs'
import { runtimeName } from '../../core/lib/foundation.mjs'

const RT = runtimeName()

/** The writers yt can run: name -> the backend of config models.scriptWriter. */
export const WRITERS = { codex: 'codex', runtime: 'default' }
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

/**
 * One writer spec: <runtime> | codex | <runtime>:<model>[@effort] | codex:<model>[@effort] (<runtime> is runtimeName()). Returns { name, kind, model, effort } or null.
 * The plain names keep the config's own model and effort.
 */
export function parseWriter(spec) {
  const text = String(spec).trim()
  if (text.startsWith('mix:')) return parseMix(text)
  const m = new RegExp(`^(${RT}|codex)(?::([A-Za-z0-9._-]+))?(?:@([a-z]+)(?:>([a-z]+))?)?$`).exec(text)
  if (!m || (m[3] && !EFFORTS.includes(m[3])) || (m[4] && (!EFFORTS.includes(m[4]) || m[1] === 'codex'))) return null
  // <runtime>:<model>@high>low: the critic runs at the first effort and flags weak lines, the writer and rewriter run at the second
  return { name: text, kind: m[1] === 'codex' ? 'codex' : 'runtime', model: m[2] ?? null, effort: m[4] ?? m[3] ?? null, ...(m[4] ? { criticEffort: m[3] } : {}) }
}

/**
 * A mixed writer: mix:<draft>/<critic>/<rewrite>, each part <runtime>|codex:<model>[@effort] with its own backend, model and effort
 * (mix:codex:gpt-6.3-astra@low/claude:claude-opus-5-5@high/codex:gpt-6.3-astra@low). The model is required in every part.
 * Returns { name, kind: 'mix', draft, critic, rewrite } where each part is { kind, model, effort }, or null.
 */
/** One backend part, <runtime>|codex:<model>[@effort]: { kind, model, effort } or null. */
export function parsePart(text, defaultEffort = null) {
  const m = new RegExp(`^(${RT}|codex):([A-Za-z0-9._-]+)(?:@([a-z]+))?$`).exec(String(text).trim())
  if (!m || (m[3] && !EFFORTS.includes(m[3]))) return null
  return { kind: m[1] === 'codex' ? 'codex' : 'runtime', model: m[2], effort: m[3] ?? defaultEffort }
}

function parseMix(text) {
  const parts = text.slice(4).split('/')
  if (parts.length !== 3) return null
  const [draft, critic, rewrite] = parts.map((p) => {
    const m = new RegExp(`^(${RT}|codex):([A-Za-z0-9._-]+)(?:@([a-z]+))?$`).exec(p.trim())
    if (!m || (m[3] && !EFFORTS.includes(m[3]))) return null
    return { kind: m[1] === 'codex' ? 'codex' : 'runtime', model: m[2], effort: m[3] ?? null }
  })
  if (!draft || !critic || !rewrite) return null
  return { name: text, kind: 'mix', draft, critic, rewrite }
}
export const DEFAULT_COUNT = 20

const LIMIT = /usage limit|limit reached|hit your limit|rate.limit|too many requests|\b429\b|overloaded|hit your [0-9-]*\s*(hour )?limit|out of its limit/i

/**
 * Runs run() -> { code, out }; while the output names a usage or rate limit, waits (30 s, doubling, at most 5 min) and runs it again, up to max retries.
 * Returns { ...result, waited }: waited is how many times it backed off. sleep is passed in for tests.
 */
export async function withLimitRetry(run, { max = 8, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), base = 30000 } = {}) {
  let waited = 0
  for (;;) {
    const r = await run()
    if (!r.code || !LIMIT.test(r.out ?? '') || waited >= max) return { ...r, waited }
    await sleep(Math.min(base * 2 ** waited, 300000))
    waited++
  }
}

const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null)
const lower = (s) => String(s ?? '').toLowerCase()

/** A small seeded random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function shuffle(list, seed) {
  const r = rng(seed)
  const a = [...list]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** N beats spread evenly over the eligible ones (all of them when there are fewer). */
export function spread(labels, n) {
  if (labels.length <= n) return [...labels]
  return Array.from({ length: n }, (_, i) => labels[Math.floor(((i + 0.5) * labels.length) / n)])
}

/**
 * The blind set. written: { writer: Map(label -> [version]) }, beats: [{ label, beat }].
 * Returns { draft, items, key }: draft has every pooled version under a fresh id (for the lint gate), items is
 * [{ label, cands: [{ id, text }] }] in shuffled order, key maps "label#id" to the writer (never shown to a judge).
 */
export function blindSet({ written, beats, seed = 11 }) {
  const draft = { version: 1, bankRead: [], beats: [] }
  const items = []
  const key = new Map()
  for (const b of beats) {
    const pool = []
    const by = new Map()
    for (const [writer, m] of Object.entries(written)) {
      for (const v of m.get(b.label) ?? []) {
        const k = lower(v.text)
        if (by.has(k)) {
          // the same line from two writers is judged once and counts for both
          if (!by.get(k).includes(writer)) by.get(k).push(writer)
          continue
        }
        by.set(k, [writer])
        pool.push({ writer, v })
      }
    }
    if (!pool.length) continue
    const mixed = shuffle(pool, seed + b.label.length * 31 + (b.beat ?? 0))
    const vs = mergeRuns(b.beat ?? 1, [], [mixed.map((x) => x.v)])
    for (const v of vs) key.set(`${b.label}#${v.id}`, by.get(lower(v.text)))
    draft.beats.push({ label: b.label, versions: vs })
    items.push({ label: b.label, cands: vs.map((v) => ({ id: v.id, text: v.text })) })
  }
  return { draft, items, key }
}

/**
 * The ranking. scores: Map(judge -> Map("label#id" -> { score, fails })). dropped: Map(label -> Map(id -> why)) from the lint gate.
 * A line counts as clean when every judge scored it and none gave a strict fail. Wins: the best clean line of a beat
 * (highest mean) gives its writer one win, split when writers tie; a beat where no clean line exists gives none.
 */
export function rank({ writers, items, key, scores, dropped = new Map(), timing = {} }) {
  const judges = [...scores.keys()]
  const stat = Object.fromEntries(writers.map((w) => [w, { writer: w, written: 0, lintDropped: 0, failed: 0, clean: 0, means: [], judgedMeans: [], best: [], words: [], wins: 0, beatsWritten: 0 }]))
  const beatRows = []
  for (const { label, cands } of items) {
    const rows = []
    const had = new Set()
    for (const c of cands) {
      const ws = [].concat(key.get(`${label}#${c.id}`) ?? []).filter((w) => stat[w])
      if (!ws.length) continue
      const per = judges.map((j) => scores.get(j)?.get(`${label}#${c.id}`))
      const isDropped = dropped.get(label)?.has(c.id)
      const ok = !isDropped && judges.length > 0 && per.every((x) => x && Number.isFinite(x.score) && !(x.fails ?? []).length)
      const judgedAll = !isDropped && judges.length > 0 && per.every((x) => x && Number.isFinite(x.score))
      const m = ok ? mean(per.map((x) => x.score)) : null
      const mJudged = judgedAll ? mean(per.map((x) => x.score)) : null
      for (const w of ws) {
        stat[w].written++
        had.add(w)
        if (mJudged !== null) stat[w].judgedMeans.push(mJudged)
        if (isDropped) stat[w].lintDropped++
        else if (!ok) stat[w].failed++
        else {
          stat[w].clean++
          stat[w].means.push(m)
          stat[w].words.push(String(c.text).trim().split(/\s+/).length)
          rows.push({ writer: w, id: c.id, text: c.text, mean: m })
        }
      }
    }
    for (const w of had) stat[w].beatsWritten++
    for (const w of writers) {
      const mine = rows.filter((r) => r.writer === w)
      if (mine.length) stat[w].best.push(Math.max(...mine.map((r) => r.mean)))
    }
    const top = rows.length ? Math.max(...rows.map((r) => r.mean)) : null
    const winners = top === null ? [] : [...new Set(rows.filter((r) => Math.abs(r.mean - top) < 1e-9).map((r) => r.writer))]
    for (const w of winners) stat[w].wins += 1 / winners.length
    const bestOf = (w) => {
      const m = rows.filter((r) => r.writer === w)
      return m.length ? m.sort((a, b) => b.mean - a.mean)[0] : null
    }
    beatRows.push({ label, winners, per: Object.fromEntries(writers.map((w) => [w, bestOf(w)])) })
  }
  const table = writers.map((w) => {
    const s = stat[w]
    const t = timing[w]
    return { writer: w, written: s.written, lintDropped: s.lintDropped, failed: s.failed, clean: s.clean, mean: mean(s.means), meanJudged: mean(s.judgedMeans), minJudged: s.judgedMeans.length ? Math.min(...s.judgedMeans) : null, min: s.means.length ? Math.min(...s.means) : null, bestMean: mean(s.best), wins: s.wins, beats: s.beatsWritten, words: mean(s.words), secPerLine: t && t.lines ? t.ms / t.lines / 1000 : null }
  }).sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1) || (b.meanJudged ?? -1) - (a.meanJudged ?? -1) || b.wins - a.wins)
  return { table, beatRows, judges }
}

const f1 = (x) => (x === null || x === undefined ? 'n/a' : x.toFixed(2))

/** The report as markdown. info: { video, at, writers, skipped, beatCount, judges, versions, seed }. */
export function reportMd({ table, beatRows, judges }, info) {
  const L = []
  L.push(`# Writer bakeoff, ${info.at}`, '')
  L.push(`Blind: ${info.beatCount} beats, writers ${info.writers.join(', ')}, ${info.versions} takes per writer per beat.`)
  if (info.refused?.length) L.push(`Not run (model refused or no lines): ${info.refused.map((x) => `${x.writer} (${x.why})`).join('; ')}`)
  if (info.waits && Object.keys(info.waits).length) L.push(`Waited on a rate limit and retried: ${Object.entries(info.waits).map(([w, n]) => `${w} (${n}x)`).join(', ')}`)
  L.push(`Panel: ${judges.join(', ')} (Codex). Writer names were hidden from the judges and the order was shuffled (seed ${info.seed}).`)
  L.push('This informs the default --writer-model. It picks no line.', '')
  L.push('## Ranking (by mean score of clean lines; a strict fail makes a line not clean, so the judged-line mean beside it counts every line the panel scored)', '')
  table.forEach((r, i) => {
    L.push(`${i + 1}. ${r.writer}: mean ${f1(r.mean)}, min ${f1(r.min)}, mean of every judged line ${f1(r.meanJudged)} (min ${f1(r.minJudged)}), best-per-beat ${f1(r.bestMean)}, wins ${f1(r.wins)} of ${beatRows.length}, words ${f1(r.words)}, ${r.secPerLine === null ? 'n/a' : `${r.secPerLine.toFixed(0)} s`} per line, lines ${r.written} (clean ${r.clean}, lint-dropped ${r.lintDropped}, judge fail ${r.failed})`)
  })
  L.push('', '## Per beat (best clean line of each writer, mean score)', '')
  for (const b of beatRows) {
    L.push(`- ${b.label}${info.pictures?.[b.label] ? ` (on screen: ${info.pictures[b.label]})` : ''}: ${Object.entries(b.per).map(([w, r]) => `${w} ${r ? f1(r.mean) : 'none'}`).join(', ')}; ${b.winners.length ? `wins: ${b.winners.join(' + ')}` : 'no clean line'}`)
    for (const [w, r] of Object.entries(b.per)) if (r) L.push(`    ${w}: ${r.text}`)
  }
  return `${L.join('\n')}\n`
}

/**
 * The side-by-side file for the owner to read: per beat its timeline time, what is on screen, and every writer's lines under the writer's
 * name, unblinded. A line the lint gate dropped carries its reason. written: { writer: Map(label -> [version]) }, info: { at, writers, skipped, beats: [{ label, time, picture }] }.
 */
export function linesMd({ written, lintText = new Map(), info }) {
  const L = [`# Writer lines side by side, ${info.at}`, '', 'Every writer wrote one version per beat from the same facts, frames and style. Names are shown here (the blind scores are in the other file). A line marked lint was dropped by the lint gate before scoring. This picks nothing.', '']
  if (info.skipped?.length) L.push(`Skipped: ${info.skipped.join('; ')}`, '')
  for (const b of info.beats) {
    L.push(`## ${b.time} ${b.label}`, '', `On screen: ${b.picture || 'n/a'}`, '')
    for (const w of info.writers) {
      for (const v of written[w]?.get(b.label) ?? []) {
        const why = lintText.get(`${b.label}#${lower(v.text)}`)
        L.push(`- ${w}: ${v.text}${why ? ` (lint: ${why})` : ''}`)
      }
    }
    L.push('')
  }
  return `${L.join('\n')}\n`
}

export const USAGE = `usage: yt voice bakeoff [--beats <count | labels or numbers>] [--writers codex,${RT} | --shared-critic ${RT}:<model>@high --rewriters <part>,<part>,...] [--versions N] [--judges N|a,b,c] [--judge-model <id>] [--jobs N] [--concurrency N] [--seed N] [--dry-run]`

export function parseArgs(args, fail) {
  const o = { count: DEFAULT_COUNT, list: null, writers: ['codex', RT], versions: 4, judges: 3, judgeModel: null, jobs: 4, writerJobs: 2, concurrency: 3, seed: 11, dry: false, sharedCritic: null, rewriters: [] }
  for (let i = 0; i < args.length; i++) {
    const take = () => args[++i] ?? fail(USAGE)
    const a = args[i]
    if (a === '--beats') {
      const v = take()
      if (/^\d+$/.test(v)) o.count = Number(v)
      else o.list = v.split(',').map((x) => x.trim()).filter(Boolean)
    } else if (a === '--writers') o.writers = take().split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--shared-critic') o.sharedCritic = take()
    else if (a === '--rewriters') o.rewriters = take().split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--versions') o.versions = Number(take())
    else if (a === '--judges') {
      const v = take()
      o.judges = /^\d+$/.test(v) ? Number(v) : v.split(',').map((x) => x.trim()).filter(Boolean)
    } else if (a === '--judge-model') o.judgeModel = take()
    else if (a === '--jobs') o.jobs = Number(take())
    else if (a === '--concurrency') o.concurrency = Number(take())
    else if (a === '--seed') o.seed = Number(take())
    else if (a === '--dry-run') o.dry = true
    else fail(USAGE)
  }
  const names = Array.isArray(o.judges) ? o.judges : RUBRIC_ORDER.slice(0, o.judges)
  if (names.length < 3) fail('the panel is at least 3 judges')
  for (const n of names) if (!RUBRICS[n]) fail(`no rubric "${n}": ${RUBRIC_ORDER.join(', ')}`)
  o.judges = names
  if (o.sharedCritic || o.rewriters.length) {
    // shared critic mode: one critic pass over the draft's newest lines, then each rewriter fixes the flagged ones; the unchanged draft is the baseline
    if (!o.sharedCritic || !o.rewriters.length) fail('--shared-critic and --rewriters go together')
    if (!parsePart(o.sharedCritic, 'high')) fail(`no critic "${o.sharedCritic}": ${RT}:<model>[@effort] or codex:<model>[@effort]`)
    for (const r of o.rewriters) if (!parsePart(r, 'low')) fail(`no rewriter "${r}": ${RT}:<model>[@effort] or codex:<model>[@effort]`)
    if (new Set(o.rewriters).size !== o.rewriters.length) fail('a rewriter is named twice')
    o.writers = ['draft', ...o.rewriters]
  } else
  for (const w of o.writers) if (!parseWriter(w)) fail(`no writer "${w}": codex, ${RT}, or ${RT}:<model>[@low|medium|high[>low]], codex:<model>[@effort], mix:<draft>/<critic>/<rewrite>`)
  if (!o.sharedCritic && new Set(o.writers).size !== o.writers.length) fail('a writer is named twice')
  if (!o.sharedCritic && o.writers.length < 2) fail(`a bakeoff needs at least two writers that yt can run (codex, ${RT})`)
  if (!Number.isInteger(o.count) || o.count < 1) fail('--beats needs a count of 1 or more, or a list of beats')
  if (!Number.isInteger(o.versions) || o.versions < 1 || o.versions > 12) fail('--versions needs a whole number from 1 to 12')
  if (!Number.isInteger(o.jobs) || o.jobs < 1) fail('--jobs needs a whole number of 1 or more')
  return o
}

/**
 * The whole run with the model steps passed in (mocked in tests):
 *   write(writer, labels) -> Map(label -> [version]);  lint(draft) -> Map(label -> Map(id -> why));  judge(draft, items) -> { scores, models }
 */
export async function bakeoffRun({ writers, labels, beats, write, lint, judge, seed = 11, concurrency = 3, say = () => {} }) {
  const written = {}
  const timing = {}
  const refused = []
  const waits = {}
  let next = 0
  await Promise.all(Array.from({ length: Math.min(concurrency, writers.length) }, async () => {
    while (next < writers.length) {
      const w = writers[next++]
      const t0 = Date.now()
      let r
      try {
        r = await write(w, labels)
      } catch (e) {
        refused.push({ writer: w, why: String(e.message).slice(0, 120) })
        continue
      }
      const lines = r instanceof Map ? r : r.lines
      const count = [...lines.values()].reduce((n, x) => n + x.length, 0)
      if (!count) {
        refused.push({ writer: w, why: (r.why ?? 'no lines written').slice(0, 120) })
        continue
      }
      written[w] = lines
      if (r.waited) waits[w] = r.waited
      timing[w] = { ms: r.ms ?? Date.now() - t0, lines: count }
      say(`writer ${w} done: ${count} lines`)
    }
  }))
  const ran = writers.filter((w) => written[w])
  if (ran.length < 2) throw new Error(`fewer than two writers wrote lines (${refused.map((x) => `${x.writer}: ${x.why}`).join('; ')})`)
  const byLabel = new Map(beats.map((b) => [b.label, b]))
  const set = blindSet({ written, beats: labels.map((l) => byLabel.get(l)).filter(Boolean), seed })
  if (!set.items.length) throw new Error('no writer wrote a line for any beat')
  const dropped = lint(set.draft)
  const keep = set.items.map((i) => ({ label: i.label, cands: i.cands.filter((c) => !dropped.get(i.label)?.has(c.id)) })).filter((i) => i.cands.length)
  const scored = keep.length ? await judge(set.draft, keep) : { scores: new Map(), models: null }
  const ranked = rank({ writers: ran, items: set.items, key: set.key, scores: scored.scores, dropped, timing })
  const lintText = new Map()
  for (const d of set.draft.beats) for (const x of d.versions) { const why = dropped.get(d.label)?.get(x.id); if (why) lintText.set(`${d.label}#${lower(x.text)}`, String(why).slice(0, 160)) }
  return { ranked, set, models: scored.models, refused, timing, written, dropped, lintText, waits }
}

