// yt voice auto [--beats <list> | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges N | a,b,c]
//   [--margin X] [--jobs N] [--apply] [--dry-run]    |    yt voice auto --undo-auto <beat>
// Owner, 2026-12-15: "I want it to pick lines automatically without me". yt picks every voice line on its own, any time. Then, on
// the owner's words "Whatever fits better proved by subagents. Run at least 3 codex subagents that would judge by different
// rubric and decide.": a panel of Codex judges (yt codex ask, in parallel, one rubric each, blind to the others) scores every
// candidate, and the owner's own pick goes in as one more candidate. It is replaced only when another version is better by a clear
// margin (mean higher by 1.0, no judge lower) and the old pick is kept in the beat's history for --undo-auto. The owner's own
// words (an edited line, or "keep my words") are never touched. No helper agents: every role is one short model call.
// Steps: writer (yt voice live --redo in a scratch copy, batches of 10 in parallel), the lint gate, the panel, the pick.
// --apply puts the picks into cut.json and runs yt voice clone apply. It never runs the build. See docs/how-to/pick-lines-automatically.md.
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { applyToCut, autoRun, BATCH, inputHash, MARGIN, RUBRICS, RUBRIC_ORDER, tableOf, targetsOf } from './lib/auto.mjs'
import { draftProblems, saidIn } from './lib/draft.mjs'
import { pickedCutLines, withUndoAuto } from './lib/pick.mjs'
import { draftOffStyle } from './lib/provenance.mjs'
import { styleRuleOf } from './lib/provenance.mjs'

const USAGE = 'usage: yt voice auto [--beats <labels or numbers> | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges N|a,b,c] [--margin X] [--jobs N] [--apply] [--dry-run] | yt voice auto --undo-auto <beat>'
const YT = () => process.env.YT_AUTO_YT || join(FOUNDATION_ROOT, 'bin', 'yt')

/** Runs a command and resolves { code, out } (never rejects). */
export const spawnP = (cmd, args, { cwd, input } = {}) => new Promise((res) => {
  const c = execFile(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 }, (e, stdout, stderr) => res({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, out: `${stdout ?? ''}${stderr ?? ''}` }))
  if (input !== undefined) c.stdin.end(input)
})

/** Runs fn over items, `jobs` at a time. */
export async function pool(items, jobs, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.max(1, Math.min(jobs, items.length)) }, async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }))
  return out
}

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))

export function parseArgs(args, fail) {
  const o = { mode: 'unpicked', beats: null, writerModel: null, judgeModel: null, judges: 3, margin: MARGIN, jobs: 4, apply: false, dry: false, undo: null }
  for (let i = 0; i < args.length; i++) {
    const take = () => args[++i] ?? fail(USAGE)
    const a = args[i]
    if (a === '--beats') o.beats = take().split(',').map((x) => x.trim()).filter(Boolean)
    else if (a === '--all-unpicked') o.mode = 'unpicked'
    else if (a === '--restyle-off-style') o.mode = 'restyle'
    else if (a === '--writer-model') o.writerModel = take()
    else if (a === '--judge-model') o.judgeModel = take()
    else if (a === '--judges') {
      const v = take()
      o.judges = /^\d+$/.test(v) ? Number(v) : v.split(',').map((x) => x.trim()).filter(Boolean)
    } else if (a === '--margin') o.margin = Number(take())
    else if (a === '--jobs') o.jobs = Number(take())
    else if (a === '--apply') o.apply = true
    else if (a === '--dry-run') o.dry = true
    else if (a === '--undo-auto') o.undo = take()
    else fail(USAGE)
  }
  const names = Array.isArray(o.judges) ? o.judges : RUBRIC_ORDER.slice(0, o.judges)
  if (names.length < 3) fail('the panel is at least 3 judges: --judges 3 or more, or a list of three names')
  for (const n of names) if (!RUBRICS[n]) fail(`no rubric "${n}": ${RUBRIC_ORDER.join(', ')}`)
  if (new Set(names).size !== names.length) fail('a judge is named twice')
  if (!Number.isFinite(o.margin) || o.margin < 0) fail('--margin needs a number of 0 or more')
  if (!Number.isInteger(o.jobs) || o.jobs < 1) fail('--jobs needs a whole number of 1 or more')
  o.judges = names
  return o
}

const SCORES_SCHEMA = { type: 'object', required: ['scores'], additionalProperties: false, properties: { scores: { type: 'array', items: { type: 'object', required: ['id', 'score', 'fails', 'why'], additionalProperties: false, properties: { id: { type: 'string' }, score: { type: 'number', minimum: 0, maximum: 10 }, fails: { type: 'array', items: { type: 'string' } }, why: { type: 'string' } } } } } }

const SYSTEM = (name) => `You are one judge on a panel of voice lines for a YouTube video. Your rubric is "${name}". ${RUBRICS[name]}
Score every candidate line from 0 to 10 on your rubric alone. Do not compare with other judges. "fails" lists a strict failure of your rubric in one short phrase each, or is empty. "why" is one short line. Answer one JSON object with a "scores" array: one item per candidate, with the candidate's id exactly as given.`

/** The text one judge reads for a group of beats. context: the shared text for its rubric (checklist, sample, ...). */
export function packetFor(items, beatsByLabel, context) {
  let t = ''
  if (context) t += `${context}\n\n`
  for (const { label, cands } of items) {
    const b = beatsByLabel.get(label) ?? {}
    t += `=== beat ${label} ===\nroom: ${(b.sec ?? 0).toFixed(1)} s, at most ${b.maxWords ?? '?'} words\npicture: ${b.picture || b.note || b.scene || '(none)'}\nfacts:\n${(b.facts ?? []).map((f) => `- ${f.id}: ${f.text}`).join('\n') || '- (none)'}\ncandidates:\n${cands.map((c) => `- id ${label}#${c.id}: ${c.text}`).join('\n')}\n\n`
  }
  return t
}

/** The model-calling steps for a video folder; tests pass their own instead. */
export function realDeps({ root, style, opts, say, lintOf, beatsByLabel }) {
  const work = mkdtempSync(join(tmpdir(), 'yt-auto-'))
  const write = async (labels, draft) => {
    const merged = structuredClone(draft)
    const groups = chunks(labels, BATCH)
    say(`writer: ${labels.length} beat${labels.length === 1 ? '' : 's'} in ${groups.length} batch${groups.length === 1 ? '' : 'es'}, ${Math.min(opts.jobs, groups.length)} at a time`)
    const results = await pool(groups, opts.jobs, async (g, k) => {
      const dir = join(work, `w${k}`)
      mkdirSync(dir)
      for (const e of readdirSync(root)) if (e !== 'voice-draft.json') { try { symlinkSync(join(root, e), join(dir, e)) } catch { /* a name that cannot link is not needed */ } }
      copyFileSync(join(root, 'voice-draft.json'), join(dir, 'voice-draft.json'))
      const r = await spawnP(YT(), ['voice', 'live', '--redo', '--beats', g.join(','), ...(opts.writerModel ? ['--model', opts.writerModel] : [])], { cwd: dir })
      if (r.code) say(`writer batch ${k + 1} failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      return r.code ? null : JSON.parse(readFileSync(join(dir, 'voice-draft.json'), 'utf8'))
    })
    for (const out of results) {
      if (!out) continue
      for (const d of out.beats) {
        const m = merged.beats.find((x) => x.label === d.label)
        if (m && d.versions.length && labels.includes(d.label) && !m.versions.length) m.versions = d.versions
      }
    }
    return merged
  }
  const judge = async (draft, items) => {
    const rulesText = (await spawnP(YT(), ['rules', 'checklist', 'script', '--all'], { cwd: root })).out
    const rulesHelper = (await spawnP(YT(), ['rules', 'helper', '--voice'], { cwd: root })).out
    const ctx = { rules: `Rules for this video and the voice-lines checklist:\n${rulesHelper}\n${rulesText}`, spoken: style?.rulesText ? `The voice style's rules and the owner's sample:\n${style.rulesText}` : '' }
    const schema = join(work, 'scores.schema.json')
    writeFileSync(schema, JSON.stringify(SCORES_SCHEMA))
    const groups = chunks(items, BATCH)
    const calls = opts.judges.flatMap((name) => groups.map((g, k) => ({ name, g, k })))
    say(`panel: ${opts.judges.join(', ')} (${calls.length} Codex call${calls.length === 1 ? '' : 's'}, ${Math.min(opts.jobs, calls.length)} at a time)`)
    const scores = new Map(opts.judges.map((n) => [n, new Map()]))
    const raw = []
    await pool(calls, opts.jobs, async ({ name, g, k }) => {
      const inFile = join(work, `j-${name}-${k}.txt`)
      const outFile = join(work, `j-${name}-${k}.json`)
      writeFileSync(inFile, packetFor(g, beatsByLabel, ctx[name] ?? ''))
      const r = await spawnP(YT(), ['codex', 'ask', '--system', SYSTEM(name), '--in', inFile, '--schema', schema, '--out', outFile, ...(opts.judgeModel ? ['--model', opts.judgeModel] : [])], { cwd: root })
      if (r.code || !existsSync(outFile)) return say(`judge ${name} batch ${k + 1} failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      const got = JSON.parse(readFileSync(outFile, 'utf8'))
      raw.push({ judge: name, batch: k, scores: got.scores })
      for (const s of got.scores) scores.get(name).set(s.id, s)
    })
    // a judge that answered nothing is not on the panel
    for (const [n, m] of [...scores]) if (!m.size) scores.delete(n)
    const file = join(root, 'judge', 'voice-auto.json')
    mkdirSync(join(root, 'judge'), { recursive: true })
    const models = `codex panel: ${[...scores.keys()].join(', ')}${opts.judgeModel ? ` (${opts.judgeModel})` : ''}`
    writeFileSync(file, `${JSON.stringify({ step: 'voice-auto', at: new Date().toISOString(), judges: [...scores.keys()], model: opts.judgeModel ?? 'codex default', raw }, null, 2)}\n`)
    return { scores, file: 'judge/voice-auto.json', models }
  }
  return { write, judge, done: () => rmSync(work, { recursive: true, force: true }) }
}

export async function runAuto(args, { fail, project, loadBeats, styleFor, roomOf, lintOf, rulesTextOf, deps = null }) {
  const opts = parseArgs(args, fail)
  const p = project()
  const file = join(p.root, 'voice-draft.json')
  if (!existsSync(file)) return fail(`no voice draft at ${file}`)
  const draft = JSON.parse(readFileSync(file, 'utf8'))
  const bad = validate('voice-draft', draft)
  if (bad.length) return fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) return fail(wrong.join('\n'))
  const save = (obj, f) => {
    const part = `${f}.part-${process.pid}`
    writeFileSync(part, `${JSON.stringify(obj, null, 2)}\n`)
    renameSync(part, f)
  }
  if (opts.undo) {
    let out
    try {
      out = withUndoAuto(draft, opts.undo)
    } catch (e) {
      return fail(e.message)
    }
    save(out, file)
    return console.log(`undo: "${opts.undo}" has the owner's pick back. cut.json still holds the auto line until you put the owner's line in it (yt voice picks, then the editor)`)
  }
  const s = styleFor(p, { need: true })
  const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'auto', { wordsPerSec: roomOf(s) })
  const wps = roomOf(s) ?? 0
  const at = new Map(beats.map((b) => [b.label, `${fmtTimeline(b.start)} ${b.label}`]))
  const cacheFile = join(p.root, 'voice-auto.json')
  const cache = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')).beats ?? {} : {}
  const byLabel = new Map(draft.beats.map((d) => [d.label, d]))
  const hashes = new Map(beats.map((b, i) => {
    const span = []
    for (let k = i + 1; beats[k]?.covered; k++) span.push(beats[k])
    return [b.label, inputHash(b, { style: s.id, wps, span, owner: saidIn(byLabel.get(b.label) ?? {}) ?? '', judges: [...opts.judges, opts.judgeModel ?? ''] })]
  }))
  let only = null
  if (opts.beats) {
    only = opts.beats.map((x) => (/^\d+$/.test(x) ? beats[Number(x) - 1]?.label : beats.find((b) => b.label === x)?.label) ?? fail(`no beat "${x}" in the cut`))
  } else if (opts.mode === 'restyle') {
    const rule = { ...styleRuleOf(JSON.parse(readFileSync(join(p.root, 'video.json'), 'utf8'))), style: s.id }
    only = [...new Set(draftOffStyle(draft, rule).map((x) => x.label))]
    if (!only.length) return console.log(`nothing to restyle: no version is off the style "${s.id}"`)
  }
  const say = (m) => console.log(m)
  if (opts.dry) {
    const { need, skip } = targetsOf({ draft, beats, only, cache, hashes })
    for (const l of need) {
      const d = byLabel.get(l)
      console.log(`${at.get(l)}  would work: ${d?.picked !== undefined ? 'owner pick goes into the panel' : d?.versions?.length ? `${d.versions.length} versions to judge` : 'no versions, the writer comes first'}`)
    }
    for (const x of skip) console.log(`${at.get(x.label) ?? x.label}  skipped: ${x.why}`)
    return console.log(`dry run: ${need.length} beat${need.length === 1 ? '' : 's'} to work, ${skip.length} skipped; panel ${opts.judges.join(', ')}, writer ${opts.writerModel ?? 'default'}, judge ${opts.judgeModel ?? 'codex default'}, margin ${opts.margin}; nothing was called or written`)
  }
  const useDeps = deps ?? realDeps({ root: p.root, style: { rulesText: rulesTextOf?.(p, s) }, opts, say, lintOf, beatsByLabel: new Map(beats.map((b) => [b.label, b])) })
  const lint = (d) => lintOf(p, s, d, beats)
  let r
  try {
    r = await autoRun({ draft, beats, only, cache, hashes, write: useDeps.write, lint, judge: useDeps.judge, writer: opts.writerModel ?? 'default', margin: opts.margin })
  } finally {
    useDeps.done?.()
  }
  const after = validate('voice-draft', r.draft)
  if (after.length) return fail(`the auto draft is not a valid voice draft: ${after[0]}`)
  save(r.draft, file)
  save({ version: 1, beats: r.cache }, cacheFile)
  console.log(tableOf(r.rows, r.timing, { at: (l) => at.get(l) ?? l }))
  const picked = r.rows.filter((x) => x.picked).map((x) => x.label)
  console.log(`${picked.length} auto pick${picked.length === 1 ? '' : 's'}; swap one back with yt voice pick, or an owner pick with yt voice auto --undo-auto <beat>`)
  if (!opts.apply) return console.log('not in cut.json yet: yt voice auto --apply, or yt voice picks --night and the editor')
  if (!picked.length) return console.log('apply: nothing to put in the cut')
  const cutFile = join(p.root, 'cut.json')
  const cut = JSON.parse(readFileSync(cutFile, 'utf8'))
  const { lines, problems } = pickedCutLines(r.draft, beats, { night: true })
  for (const w of problems) console.log(`warning: ${w}`)
  const { cut: next, changed } = applyToCut(cut, lines.filter((l) => picked.includes(l.label)))
  if (!changed.length) return console.log('apply: cut.json already has these lines')
  copyFileSync(cutFile, join(p.root, `cut.before-auto-${new Date().toISOString().replace(/\D/g, '').slice(0, 12)}.json`))
  save(next, cutFile)
  console.log(`apply: ${changed.length} line${changed.length === 1 ? '' : 's'} in cut.json (${changed.join(', ')}); the old cut is kept as cut.before-auto-*.json`)
  const c = await spawnP(YT(), ['voice', 'clone', 'apply'], { cwd: p.root })
  console.log(c.out.trim().split('\n').slice(-6).join('\n'))
  if (c.code) process.exitCode = 1
  console.log('the build was not run')
}
