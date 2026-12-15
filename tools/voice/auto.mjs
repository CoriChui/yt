// yt voice auto [--beats <list> | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges N | a,b,c]
//   [--versions N] [--no-monologue] [--margin X] [--jobs N] [--apply] [--read-aloud] [--dry-run]    |    yt voice auto --undo-auto <beat>
// Owner, 2026-12-15: "I want it to pick lines automatically without me". yt picks every voice line on its own, any time. Then, on
// the owner's words "Whatever fits better proved by subagents. Run at least 3 codex subagents that would judge by different
// rubric and decide.": a panel of Codex judges (yt codex ask, in parallel, one rubric each, blind to the others) scores every
// candidate, and the owner's own pick goes in as one more candidate. It is replaced only when another version is better by a clear
// margin (mean higher by 1.0, no judge lower) and the old pick is kept in the beat's history for --undo-auto. The owner's own
// words (an edited line, or "keep my words") are never touched. No helper agents: every role is one short model call.
// Steps: writer (--versions N takes of yt voice live --redo in scratch copies, each a stretch monologue, batches of 10 in parallel), the lint gate, the panel, the pick.
// --apply puts the picks into cut.json and runs yt voice clone apply. It never runs the build. See docs/how-to/pick-lines-automatically.md.
import { execFile } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { applyToCut, autoRun, blindRound, BATCH, inputHash, MARGIN, RUBRICS, RUBRIC_ORDER, tableOf, targetsOf } from './lib/auto.mjs'
import { goldFor } from './gold.mjs'
import { cloneConfig, checkOwnVoice, vendorClient } from './lib/clone-vendor.mjs'
import { whisperTranscriber } from './lib/free-transcribe.mjs'
import { readChecker } from './lib/readaloud.mjs'
import { draftProblems, saidIn } from './lib/draft.mjs'
import { allVerdicts } from './lib/verdict-run.mjs'
import { panelText, votesFor } from './lib/verdicts.mjs'
import { BLIND_SYSTEM, blindPacket, blindScore, blindText, mergeRuns } from './lib/writing.mjs'
import { mustSayOf } from './lib/sheet.mjs'
import { normalizeTalk } from './lib/passages.mjs'
import { pickedCutLines, withUndoAuto } from './lib/pick.mjs'
import { draftOffStyle } from './lib/provenance.mjs'
import { styleRuleOf } from './lib/provenance.mjs'

const USAGE = 'usage: yt voice auto [--beats <labels or numbers> | --all-unpicked | --restyle-off-style] [--writer-model <id>] [--judge-model <id>] [--judges N|a,b,c] [--versions N] [--no-monologue] [--margin X] [--jobs N] [--apply] [--read-aloud] [--dry-run] | yt voice auto --undo-auto <beat>'
/** The read-aloud checker for --read-aloud: the channel's clone speaks, whisper transcribes. The key comes from the Keychain path the clone code uses. */
async function readAloudOf(p, say) {
  const cfg = cloneConfig(p.config)
  const client = vendorClient({ keychain: cfg.keychain })
  try {
    await checkOwnVoice(client, cfg.voiceId, cfg.read.model)
  } catch (e) {
    fail(`--read-aloud: ${e.message}`)
  }
  const tag = cfg.read.deliveryTag
  const tmp = mkdtempSync(join(tmpdir(), 'yt-readaloud-'))
  say('read-aloud check on: the top 2 versions of each beat are read by the clone and transcribed back')
  return readChecker({
    speak: (text) => client.speak(cfg.voiceId, { text: tag ? `${tag} ${text}` : text, model_id: cfg.read.model, voice_settings: cfg.read.settings }, cfg.format),
    transcribe: whisperTranscriber({ config: p.config, root: p.root }),
    dir: join(cfg.cache, 'readaloud'),
    key: { voiceId: cfg.voiceId, model: cfg.read.model, tag },
    tmp,
  })
}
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
  const o = { mode: 'unpicked', beats: null, writerModel: null, judgeModel: null, judges: 3, margin: MARGIN, versions: 8, monologue: true, jobs: 4, apply: false, dry: false, undo: null }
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
    } else if (a === '--versions') o.versions = Number(take())
    else if (a === '--monologue') o.monologue = true
    else if (a === '--no-monologue') o.monologue = false
    else if (a === '--margin') o.margin = Number(take())
    else if (a === '--jobs') o.jobs = Number(take())
    else if (a === '--apply') o.apply = true
    else if (a === '--read-aloud') o.readAloud = true
    else if (a === '--dry-run') o.dry = true
    else if (a === '--undo-auto') o.undo = take()
    else fail(USAGE)
  }
  const names = Array.isArray(o.judges) ? o.judges : RUBRIC_ORDER.slice(0, o.judges)
  if (names.length < 3) fail('the panel is at least 3 judges: --judges 3 or more, or a list of three names')
  for (const n of names) if (!RUBRICS[n]) fail(`no rubric "${n}": ${RUBRIC_ORDER.join(', ')}`)
  if (new Set(names).size !== names.length) fail('a judge is named twice')
  if (!Number.isFinite(o.margin) || o.margin < 0) fail('--margin needs a number of 0 or more')
  if (!Number.isInteger(o.versions) || o.versions < 1 || o.versions > 26) fail('--versions needs a whole number from 1 to 26')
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
    t += `=== beat ${label} ===\nroom: ${(b.sec ?? 0).toFixed(1)} s, at most ${b.maxWords ?? '?'} words\npicture: ${b.picture || b.note || b.scene || '(none)'}\nfacts (what the line may say, none required):\n${(b.facts ?? []).map((f) => `- ${f.id}: ${f.text}`).join('\n') || '- (none)'}\nmust say (required, only these):\n${(b.mustSay ?? []).map((m) => `- ${m.say}`).join('\n') || '- (none)'}\ncandidates:\n${cands.map((c) => `- id ${label}#${c.id}: ${c.text}`).join('\n')}\n\n`
  }
  return t
}

/** The model-calling steps for a video folder; tests pass their own instead. */
export function realDeps({ root, style, opts, say, lintOf, beatsByLabel, verdictList = [], real = [], gold = '', judgeName = 'voice-auto' }) {
  const work = mkdtempSync(join(tmpdir(), 'yt-auto-'))
  const write = async (labels, draft) => {
    const merged = structuredClone(draft)
    const groups = chunks(labels, BATCH)
    const n = opts.versions
    const runs = groups.flatMap((g, k) => Array.from({ length: n }, (_, t) => ({ g, k, t })))
    say(`writer: ${labels.length} beat${labels.length === 1 ? '' : 's'} in ${groups.length} batch${groups.length === 1 ? '' : 'es'}, ${n} version${n === 1 ? '' : 's'} each${opts.monologue ? ' as stretch monologues' : ''}, ${runs.length} run${runs.length === 1 ? '' : 's'}, ${Math.min(opts.jobs, runs.length)} at a time`)
    const results = await pool(runs, opts.jobs, async ({ g, k, t }) => {
      const dir = join(work, `w${k}-${t}`)
      mkdirSync(dir)
      for (const e of readdirSync(root)) if (e !== 'voice-draft.json') { try { symlinkSync(join(root, e), join(dir, e)) } catch { /* a name that cannot link is not needed */ } }
      copyFileSync(join(root, 'voice-draft.json'), join(dir, 'voice-draft.json'))
      const r = await spawnP(YT(), ['voice', 'live', '--redo', '--beats', g.join(','), '--take', `${t + 1}/${n}`, '--no-critic', ...(opts.monologue ? ['--monologue'] : []), ...(opts.writerModel ? ['--model', opts.writerModel] : [])], { cwd: dir })
      if (r.code) say(`writer batch ${k + 1} take ${t + 1} failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      return r.code ? null : { k, out: JSON.parse(readFileSync(join(dir, 'voice-draft.json'), 'utf8')) }
    })
    for (const label of labels) {
      const m = merged.beats.find((x) => x.label === label)
      if (!m || m.versions.length >= n) continue
      // versions already in the draft (the owner's pick, earlier takes) stay; new takes are appended up to --versions
      const had = m.versions.map((v) => v.id)
      const per = results.filter(Boolean).map((r) => (r.out.beats.find((x) => x.label === label)?.versions ?? []).filter((v) => !had.includes(v.id))).filter((v) => v.length)
      const no = [...m.versions, ...per.flat()].map((v) => /^\d+/.exec(v.id)?.[0]).find(Boolean)
      if (no) m.versions = [...m.versions, ...mergeRuns(no, m.versions, per)]
    }
    return merged
  }
  const judge = async (draft, items) => {
    const rulesText = (await spawnP(YT(), ['rules', 'checklist', 'script', '--all'], { cwd: root })).out
    const rulesHelper = (await spawnP(YT(), ['rules', 'helper', '--voice'], { cwd: root })).out
    const verdicts = panelText(verdictList)
    const ctx = { rules: `Rules for this video and the voice-lines checklist:\n${rulesHelper}\n${rulesText}`, spoken: style?.rulesText ? `The voice style's rules and the owner's sample:\n${style.rulesText}` : '' }
    const goldNote = gold ? `${gold}The words alone must carry the moment: a line that only works because of the picture is not gold.` : ''
    const ctxOf = (name) => [ctx[name], verdicts, goldNote].filter(Boolean).join('\n\n')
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
      writeFileSync(inFile, packetFor(g, beatsByLabel, ctxOf(name)))
      const r = await spawnP(YT(), ['codex', 'ask', '--system', SYSTEM(name), '--in', inFile, '--schema', schema, '--out', outFile, ...(opts.judgeModel ? ['--model', opts.judgeModel] : [])], { cwd: root })
      if (r.code || !existsSync(outFile)) return say(`judge ${name} batch ${k + 1} failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      const got = JSON.parse(readFileSync(outFile, 'utf8'))
      raw.push({ judge: name, batch: k, scores: got.scores })
      for (const s of got.scores) scores.get(name).set(s.id, s)
    })
    // a judge that answered nothing is not on the panel
    for (const [n, m] of [...scores]) if (!m.size) scores.delete(n)
    const file = join(root, 'judge', `${judgeName}.json`)
    mkdirSync(join(root, 'judge'), { recursive: true })
    const models = `codex panel: ${[...scores.keys()].join(', ')}${opts.judgeModel ? ` (${opts.judgeModel})` : ''}`
    writeFileSync(file, `${JSON.stringify({ step: judgeName, at: new Date().toISOString(), judges: [...scores.keys()], model: opts.judgeModel ?? 'codex default', raw }, null, 2)}\n`)
    return { scores, file: `judge/${judgeName}.json`, models }
  }
  const ANSWERS = { type: 'object', required: ['answers'], additionalProperties: false, properties: { answers: { type: 'array', items: { type: 'object', required: ['id', 'verdict'], additionalProperties: false, properties: { id: { type: 'string' }, verdict: { type: 'string', enum: ['real', 'model'] } } } } } }
  let round = 0
  const blind = async (lines, { all = false } = {}) => {
    if (!real.length) return null
    const { items, key } = blindPacket({ ours: lines.map((l) => ({ ...l, text: normalizeTalk(l.text) })), real: real.map((x) => ({ text: normalizeTalk(x.text) })), sample: all ? lines.length : 8, seed: 7 + round })
    const inFile = join(work, `blind-${round}.txt`)
    const outFile = join(work, `blind-${round}.json`)
    const schema = join(work, 'blind.schema.json')
    round++
    writeFileSync(inFile, blindText(items))
    writeFileSync(schema, JSON.stringify(ANSWERS))
    const r = await spawnP(YT(), ['codex', 'ask', '--system', BLIND_SYSTEM, '--in', inFile, '--schema', schema, '--out', outFile, ...(opts.judgeModel ? ['--model', opts.judgeModel] : [])], { cwd: root })
    if (r.code || !existsSync(outFile)) {
      say(`blind check failed: ${r.out.trim().split('\n').slice(-2).join(' ')}`)
      return null
    }
    return blindScore(JSON.parse(readFileSync(outFile, 'utf8')), key)
  }
  return { write, judge, blind, done: () => rmSync(work, { recursive: true, force: true }) }
}

export async function runAuto(args, { fail, project, loadBeats, styleFor, roomOf, lintOf, rulesTextOf, passagesFor = () => [], deps = null }) {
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
  const verdictList = allVerdicts(p.root, p.config)
  const votes = (t) => votesFor(t, verdictList)
  const factsFile = join(p.root, 'voice-facts.json')
  const must = existsSync(factsFile) ? mustSayOf(JSON.parse(readFileSync(factsFile, 'utf8'))) : []
  const useDeps = deps ?? realDeps({ root: p.root, style: { rulesText: rulesTextOf?.(p, s) }, opts, say, lintOf, beatsByLabel: new Map(beats.map((b) => [b.label, { ...b, mustSay: must.filter((m) => m.beat === b.label) }])), verdictList, real: (passagesFor(p, s) ?? []).filter((x) => !x.owner), gold: goldFor(p.config) })
  const lint = (d) => lintOf(p, s, d, beats)
  let r
  try {
    const readAloud = opts.readAloud ? await readAloudOf(p, say) : null
    const common = { beats, hashes, readAloud, topUp: opts.beats ? opts.versions : 1, write: useDeps.write, lint, judge: useDeps.judge, writer: opts.writerModel ?? 'default', margin: opts.margin, votes }
    r = await autoRun({ draft, only, cache, ...common })
    if (opts.apply && useDeps.blind) {
      const b = await blindRound({ draft: r.draft, rows: r.rows, blind: useDeps.blind, ...common })
      if (b.blind) say(`blind check: ${b.blind.model.length} of the sampled lines read as model-written, real talk read as real ${b.blind.realRight} of ${b.blind.realN}`)
      if (b.rewritten.length) {
        say(`rewrote once: ${b.rewritten.join(', ')}${b.still.length ? `; still read as model-written: ${b.still.join(', ')}` : ''}`)
        r = { ...r, draft: b.draft, rows: b.rows, cache: { ...r.cache, ...b.cache } }
      }
    }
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
