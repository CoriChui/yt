// yt voice quotes [--top N] [--runs <dir|id,...>] [--all-runs] [--pool N] [--min X] [--judge-model <id>] [--jobs N] [--dry-run]
// Owner, 2026-12-15 (C367): routine orders are never quoted, but a real, short, surprising or funny sentence from a model's own
// reply may be quoted in the voice or shown on its reply card. This reads every real reply the video has on record
// (decisions.jsonl of each round), takes the sentences of the model's thinking and plan (never its orders), keeps the most
// promising ones, scores them with a panel of Codex judges (surprise, humour, clarity; routine orders score 0) and writes
// quotes.json and quotes.md in the video folder. An exact quote of a sentence in quotes.json (allowed: true) passes the
// direct-speech lint in yt voice lint. See docs/how-to/quote-the-models.md.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'

import { pool, spawnP } from './auto.mjs'
import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { BATCH, extractCandidates, MIN_SCORE, POOL, pickPool, QUOTES_REQUEST, QUOTES_WORDS, QUOTES_WORDS_DATE, quotesMd, rankQuotes, RUBRIC_ORDER, RUBRICS, runIdsIn } from './lib/quotes.mjs'

const USAGE = 'usage: yt voice quotes [--top N] [--runs <dir|id,...> | --all-runs] [--pool N] [--min X] [--judge-model <id>] [--jobs N] [--dry-run]'
const YT = () => process.env.YT_AUTO_YT || join(FOUNDATION_ROOT, 'bin', 'yt')

export function parseArgs(args, fail) {
  const o = { top: 15, runs: null, all: false, pool: POOL, min: MIN_SCORE, judgeModel: null, jobs: 4, dry: false }
  for (let i = 0; i < args.length; i++) {
    const take = () => args[++i] ?? fail(USAGE)
    const a = args[i]
    if (a === '--top') o.top = Number(take())
    else if (a === '--runs') o.runs = take().split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--all-runs') o.all = true
    else if (a === '--pool') o.pool = Number(take())
    else if (a === '--min') o.min = Number(take())
    else if (a === '--judge-model') o.judgeModel = take()
    else if (a === '--jobs') o.jobs = Number(take())
    else if (a === '--dry-run') o.dry = true
    else fail(USAGE)
  }
  for (const [k, v] of [['--top', o.top], ['--pool', o.pool], ['--jobs', o.jobs]]) if (!Number.isInteger(v) || v < 1) fail(`${k} needs a whole number of 1 or more`)
  if (!Number.isFinite(o.min) || o.min < 0 || o.min > 10) fail('--min needs a number from 0 to 10')
  return o
}

const safeReal = (f) => { try { return realpathSync(f) } catch { return f } }
const isDir = (f) => { try { return statSync(f).isDirectory() } catch { return false } }

/** The folders that may hold a run: the video's bot (the link is followed), its runs, and the worktrees next to the bot. */
export function runRoots(root) {
  const bot = safeReal(join(root, 'bot'))
  const project = dirname(bot)
  const roots = [join(bot, 'runs'), join(root, 'runs')]
  const wt = join(project, '.claude', 'worktrees')
  if (isDir(wt)) for (const e of readdirSync(wt)) roots.push(join(wt, e, 'bot', 'runs'))
  return roots.filter(isDir)
}

/** The run folders to read: --runs (a folder or an id), else the rounds the video's facts and cut name, else every run found. */
export function findRuns(root, { runs = null, all = false } = {}) {
  const roots = runRoots(root)
  const found = new Map()
  for (const r of roots) for (const e of readdirSync(r)) if (/^20\d\d-/.test(e) && existsSync(join(r, e, 'decisions.jsonl')) && !found.has(e)) found.set(e, join(r, e))
  const text = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '')
  let want
  if (runs) want = runs
  else if (all) want = [...found.keys()]
  else {
    want = runIdsIn([text('voice-facts.json'), text('cut.json')])
    if (!want.length) want = [...found.keys()]
  }
  const dirs = []
  const missing = []
  for (const w of want) {
    const dir = isAbsolute(w) ? w : resolve(root, w)
    if (existsSync(join(dir, 'decisions.jsonl'))) dirs.push({ id: basename(dir), dir })
    else if (found.has(basename(w))) dirs.push({ id: basename(w), dir: found.get(basename(w)) })
    else missing.push(w)
  }
  return { dirs: dirs.sort((a, b) => a.id.localeCompare(b.id)), missing }
}

/** Candidates of one run: every decisions.jsonl row with its line number. */
export function readRun({ id, dir }, shown) {
  const f = join(dir, 'decisions.jsonl')
  const rows = readFileSync(f, 'utf8').split('\n').map((l, i) => {
    if (!l.trim()) return null
    try { return { line: i + 1, row: JSON.parse(l) } } catch { return null }
  }).filter(Boolean)
  return { rows, cands: extractCandidates(rows, { round: id, file: shown(f) }) }
}

const SCORES_SCHEMA = { type: 'object', required: ['scores'], additionalProperties: false, properties: { scores: { type: 'array', items: { type: 'object', required: ['id', 'score', 'fails', 'why'], additionalProperties: false, properties: { id: { type: 'string' }, score: { type: 'number', minimum: 0, maximum: 10 }, fails: { type: 'array', items: { type: 'string' } }, why: { type: 'string' } } } } } }

const SYSTEM = (name) => `You are one judge on a panel that picks which real sentences from an AI's own game reasoning are worth quoting in a YouTube video about two AIs commanding armies in Red Alert 2. A viewer will hear or read the sentence exactly as the AI wrote it. Your rubric is "${name}". ${RUBRICS[name]}
Routine orders and status lines (build this, train that, keep power up, send the group, hold at base) are never quoted: they score 0 and get the fail "routine order". Score every sentence from 0 to 10 on your rubric alone. Do not compare with other judges. "fails" lists a strict failure in one short phrase each, or is empty. "why" is one short line. Answer one JSON object with a "scores" array: one item per sentence, with the id exactly as given.`

export const packetOf = (items) => `Sentences, copied exactly from the AIs' own replies (side, game time, then the sentence):\n\n${items.map((c) => `- id ${c.id} [${c.side}, game time ${Math.floor((c.gameSeconds ?? 0) / 60)}:${String(Math.round((c.gameSeconds ?? 0) % 60)).padStart(2, '0')}]: ${c.text}`).join('\n')}\n`

/** The panel: one Codex call per judge per batch, in parallel. Returns Map(judge -> Map(id -> { score, fails, why })). */
export function realJudge({ root, opts, say }) {
  const work = mkdtempSync(join(tmpdir(), 'yt-quotes-'))
  const judge = async (items) => {
    const schema = join(work, 'scores.schema.json')
    writeFileSync(schema, JSON.stringify(SCORES_SCHEMA))
    const groups = Array.from({ length: Math.ceil(items.length / BATCH) }, (_, i) => items.slice(i * BATCH, i * BATCH + BATCH))
    const calls = RUBRIC_ORDER.flatMap((name) => groups.map((g, k) => ({ name, g, k })))
    say(`panel: ${RUBRIC_ORDER.join(', ')} (${calls.length} Codex calls, ${Math.min(opts.jobs, calls.length)} at a time)`)
    const scores = new Map(RUBRIC_ORDER.map((n) => [n, new Map()]))
    await pool(calls, opts.jobs, async ({ name, g, k }) => {
      const inFile = join(work, `j-${name}-${k}.txt`)
      const outFile = join(work, `j-${name}-${k}.json`)
      writeFileSync(inFile, packetOf(g))
      const r = await spawnP(YT(), ['codex', 'ask', '--system', SYSTEM(name), '--in', inFile, '--schema', schema, '--out', outFile, ...(opts.judgeModel ? ['--model', opts.judgeModel] : [])], { cwd: root })
      if (r.code || !existsSync(outFile)) return say(`judge ${name} batch ${k + 1} failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      for (const s of JSON.parse(readFileSync(outFile, 'utf8')).scores) scores.get(name).set(s.id, s)
    })
    for (const [n, m] of [...scores]) if (!m.size) scores.delete(n)
    return scores
  }
  return { judge, done: () => rmSync(work, { recursive: true, force: true }) }
}

/** The whole run with the judge passed in. Returns the quotes.json document and the runs it read. */
export async function mineQuotes({ root, runs, judge, opts, now = () => new Date().toISOString(), shown = (f) => f, say = () => {} }) {
  const all = []
  for (const r of runs) {
    const got = readRun(r, shown)
    say(`${r.id}: ${got.rows.length} replies, ${got.cands.length} distinct sentences`)
    all.push(...got.cands)
  }
  const picked = pickPool(all, opts.pool)
  const scores = picked.length ? await judge(picked) : new Map()
  if (picked.length && !scores.size) throw new Error('no judge answered, so nothing was scored')
  const ranked = rankQuotes(picked, scores, { min: opts.min })
  return {
    version: 1,
    at: now(),
    words: { text: QUOTES_WORDS, date: QUOTES_WORDS_DATE, request: QUOTES_REQUEST },
    runs: runs.map((r) => r.id),
    candidates: all.length,
    scored: picked.length,
    judges: [...scores.keys()],
    min: opts.min,
    quotes: ranked.map((q) => ({ rank: q.rank, id: q.id, score: q.score, allowed: q.allowed, round: q.round, side: q.side, model: q.model, gameSeconds: q.gameSeconds, text: q.text, field: q.field, file: q.file, line: q.line, repeats: q.repeats, panel: q.panel })),
  }
}

export async function runQuotes(args, { fail, project, deps = null }) {
  const opts = parseArgs(args, fail)
  const p = project()
  const say = (m) => console.log(m)
  const { dirs, missing } = findRuns(p.root, { runs: opts.runs, all: opts.all })
  for (const m of missing) say(`warning: no decisions.jsonl for run ${m}`)
  if (!dirs.length) return fail('no runs with a decisions.jsonl found: pass --runs <folder or id,...>')
  if (opts.dry) {
    for (const r of dirs) say(`would read ${r.dir}/decisions.jsonl`)
    return say(`dry run: ${dirs.length} run${dirs.length === 1 ? '' : 's'}, a panel of ${RUBRIC_ORDER.length} Codex judges, nothing called or written`)
  }
  const j = deps?.judge ? { judge: deps.judge, done: () => {} } : realJudge({ root: p.root, opts, say })
  let doc
  try {
    doc = await mineQuotes({ root: p.root, runs: dirs, judge: j.judge, opts, say, shown: (f) => f })
  } catch (e) {
    return fail(e.message)
  } finally {
    j.done()
  }
  writeFileSync(join(p.root, 'quotes.json'), `${JSON.stringify(doc, null, 2)}\n`)
  writeFileSync(join(p.root, 'quotes.md'), quotesMd(doc, { top: opts.top }))
  say(`wrote quotes.json (${doc.quotes.length} scored, ${doc.quotes.filter((q) => q.allowed).length} allowed at ${opts.min}+) and quotes.md (top ${Math.min(opts.top, doc.quotes.length)})`)
  for (const q of doc.quotes.slice(0, Math.min(opts.top, 10))) say(`${q.rank}. [${q.score.toFixed(1)}] ${q.side} round ${q.round} ${q.file}:${q.line}  "${q.text}"`)
}
