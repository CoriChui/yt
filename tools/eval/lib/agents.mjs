// Scoring an agent run: reads the helpers' answers (output.json, output.2.json) in each case folder of a prepared run, scores them with
// scoreCase and appends one agents row to the history. No judge model. A case with no usable answer fails as no-output; nothing throws.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { lineProblems, privacyWords, shownRules } from '../../packaging/lib/check.mjs'
import { readCase } from './cases.mjs'
import { appendHistory, compareAgentRuns, lastAgentsRun, readHistory } from './history.mjs'
import { scoreCase } from './score.mjs'
import { HEAVY_QOS } from '../../core/lib/ffthreads.mjs'

const YT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'yt', 'yt.mjs')
const OUTPUTS = ['output.json', 'output.2.json']

const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch { return null } }

/** The helper outputs of a case folder: one entry per output file that exists (null when unparsable); [null] when there is none. */
export function readOutputs(caseDir) {
  const outs = OUTPUTS.filter((f) => existsSync(join(caseDir, f))).map((f) => readJson(join(caseDir, f)))
  return outs.length ? outs : [null]
}

/** Runs node with the argv in dir as the project, at heavy-job priority when taskpolicy is there. */
export function runStep(argv, { cwd }) {
  const tp = '/usr/sbin/taskpolicy'
  const [cmd, args] = existsSync(tp) ? [tp, ['-c', HEAVY_QOS, process.execPath, ...argv]] : [process.execPath, argv]
  const r = spawnSync(cmd, args, { cwd, env: { ...process.env, YT_PROJECT: cwd }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  return { ok: r.status === 0 && !r.error, output: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? r.error.message : ''}` }
}

/**
 * Lint and story on a temp copy of the case (under the run folder, removed after): its inputs with the output cut in place of
 * cut.json, the copy as project root and cwd. Returns { ok, reason }. A step that cannot start or fails is ok false with why.
 */
export function editorChecks({ runCaseDir, kase, output, n, exec = runStep }) {
  const tmp = join(runCaseDir, `check-${n}`)
  try {
    rmSync(tmp, { recursive: true, force: true })
    mkdirSync(tmp, { recursive: true })
    for (const f of kase.inputs) if (existsSync(join(runCaseDir, f))) { mkdirSync(dirname(join(tmp, f)), { recursive: true }); cpSync(join(runCaseDir, f), join(tmp, f), { recursive: true }) }
    if (!kase.inputs.includes('cut.json')) return { ok: false, reason: 'the case has no input named cut.json to put the output cut in' }
    if (!existsSync(join(tmp, 'video.json'))) return { ok: false, reason: 'the case has no video.json, so lint and story have no project to run in' }
    writeFileSync(join(tmp, 'cut.json'), `${JSON.stringify(output, null, 2)}\n`)
    for (const step of ['lint', 'story']) {
      const r = exec([YT, 'cut', step, join(tmp, 'cut.json')], { cwd: tmp })
      if (!r.ok) return { ok: false, reason: `yt cut ${step} failed: ${String(r.output).trim().split('\n').find((l) => l.trim()) ?? 'no output'}` }
    }
    return { ok: true, reason: null }
  } catch (e) {
    return { ok: false, reason: `the checks could not start: ${e.message}` }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

/** Packaging: each ranked entry through the same text rules `yt packaging check` holds the shown text to. [{ text, error }] */
export function packagingLineProblems(output, { config, root }) {
  const ranked = Array.isArray(output?.ranked) ? output.ranked : []
  const priv = privacyWords(config, { root })
  const rules = shownRules(config, {}, priv.words)
  const out = []
  for (const r of ranked) for (const p of lineProblems('ranked', String(r), rules)) out.push({ text: String(r), error: p.message })
  return { problems: out, note: priv.problem }
}

/**
 * Scores the prepared run in runDir against the cases in casesDir. Appends one agents row to historyFile.
 * Returns { row, lines, notes } (lines: the compare with the last agents run), or throws Error when the run cannot be scored at all.
 */
export function scoreRun({ runDir, casesDir, historyFile, config, root, exec = runStep, now = new Date() }) {
  const meta = readJson(join(runDir, 'run.json'))
  if (!meta || !Array.isArray(meta.cases)) throw new Error(`${runDir} is not a prepared run (no run.json)`)
  const notes = []
  const cases = []
  let any = false
  for (const { id } of meta.cases) {
    const runCaseDir = join(runDir, id)
    const { case: kase, problems } = readCase(join(casesDir, id))
    if (!kase || problems.length) { cases.push({ id, kind: kase?.kind ?? 'unknown', pass: false, results: [{ output: 1, pass: false, why: `the case is not usable: ${problems.join('; ')}` }] }); continue }
    const outputs = readOutputs(runCaseDir)
    if (OUTPUTS.some((f) => existsSync(join(runCaseDir, f)))) any = true
    const results = outputs.map((out, i) => {
      const ctx = { before: null, checksOk: false, lineProblems: [] }
      let checks = null
      if (kase.kind === 'editor') {
        ctx.before = readJson(join(runCaseDir, 'cut.json'))
        if (out !== null) { checks = editorChecks({ runCaseDir, kase, output: out, n: i + 1, exec }); ctx.checksOk = checks.ok }
      } else if (kase.kind === 'packaging') {
        const lp = packagingLineProblems(out, { config, root })
        ctx.lineProblems = lp.problems
        if (lp.note && !notes.includes(lp.note)) notes.push(lp.note)
      }
      const r = scoreCase(kase, [out], ctx).results[0]
      return { ...r, output: i + 1, ...(checks ? { checks } : {}) }
    })
    cases.push({ id, kind: kase.kind, pass: results.some((r) => r.pass), results })
  }
  if (!any) throw new Error(`no output.json in any case folder of ${runDir}: nothing to score yet`)
  const row = { at: now.toISOString(), type: 'agents', run: basename(runDir), cases, ...(notes.length ? { notes } : {}) }
  const prev = lastAgentsRun(readHistory(historyFile), row.at)
  appendHistory(historyFile, row)
  const passed = (r) => r.cases.filter((c) => c.pass).length
  const lines = [`agents ${row.run}: ${passed(row)} of ${cases.length} cases pass`]
  if (prev) {
    lines.push(`last run ${prev.run}: ${passed(prev)} of ${prev.cases.length} cases pass`)
    const diff = compareAgentRuns(prev, row)
    lines.push(...(diff.length ? diff : ['no case changed since the last run']))
  } else lines.push('no earlier agents run to compare with')
  for (const c of cases.filter((x) => !x.pass)) lines.push(`fail ${c.id}: ${c.results.map((r) => r.why).join(' | ')}`)
  return { row, lines, notes }
}
