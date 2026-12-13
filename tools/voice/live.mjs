// yt voice live [--style <id>] [--model <id>] [--effort <e>] [--about "<one line>"] [--replace <id>[,<id>] | live] [--plan]
// The default way to draft the voice in lines mode (docs/how-to/draft-the-voice.md, "Lines mode: the live method"; lib/live.mjs).
// Every call follows the order of the scriptWriter step, Codex first and the runtime login second (lib/model-call.mjs). Writes one version per moment into voice-draft.json, on the
// moment's first beat, with the labels of the beats it covers in `span`; keeps the bank versions already there; never touches a
// pick. A beat silent on purpose (voice-facts.json "silent", or a beat the draft leaves with no version that no span runs over)
// ends the moment before it, gets no words and is in no span. Writes <draft>.live.md (the report, with the story questions for the owner) and <draft>.live-talk.txt (the talk, for the
// fair test). --plan prints the moments and the lines they would take, and calls nothing. A warning, not a gate, except that it
// exits 1 (after writing the draft and the report) when a must-say line of voice-facts.json is still missing at the end.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { validate } from '../core/lib/validate.mjs'
import { draftProblems, silentLabels } from './lib/draft.mjs'
import { LIVE_EFFORT, LIVE_MODEL, MIN_MOMENT_SEC, capFor, liveReport, liveRun, momentList, momentsOf, placeMustSay, planSlots, silentList, silentProblems, talkFile, withLive, wordsFor, wordsPerSec } from './lib/live.mjs'
import { mustSayOf, silentErrors } from './lib/sheet.mjs'
import { AllOutError, LIMIT_EXIT } from '../codex/lib/route.mjs'
import { modelCall, modelCallStep } from './lib/model-call.mjs'
import { readStyle, styleFiles } from './lib/styles.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { localDate } from '../core/lib/local-date.mjs'

const USAGE = 'usage: yt voice live [--style <id>] [--model <id>] [--effort <e>] [--about "<one line>"] [--replace <id>[,<id>] | live] [--plan]'

export async function runLive(args, { fail, project, loadBeats, styleFor, roomOf, sampleOf, passagesFor, call = modelCall }) {
  let model = LIVE_MODEL
  let effort = LIVE_EFFORT
  let about = null
  let styleId = null
  let replace = new Set()
  let plan = false
  for (let i = 0; i < args.length; i++) {
    const take = () => args[++i] ?? fail(USAGE)
    if (args[i] === '--model') model = take()
    else if (args[i] === '--effort') effort = take()
    else if (args[i] === '--about') about = take()
    else if (args[i] === '--style') styleId = take()
    else if (args[i] === '--replace') {
      const v = take()
      replace = v === 'live' ? 'live' : new Set(v.split(',').map((x) => x.trim()).filter(Boolean))
    } else if (args[i] === '--plan') plan = true
    else fail(USAGE)
  }
  const p = project()
  let s = styleFor(p, { need: true })
  if (styleId) {
    try {
      s = { id: styleId, style: readStyle(styleId), source: 'picked' }
    } catch (e) {
      return fail(e.message)
    }
  }
  if (!s.style) return fail(`${s.note ?? 'no voice style'}: the live method needs a style`)
  const read = (f, what) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'))
    } catch (e) {
      return fail(`could not read ${what} ${f}: ${e.message}`)
    }
  }
  const file = join(p.root, 'voice-draft.json')
  const draft = existsSync(file) ? read(file, 'the voice draft') : { version: 1, bankRead: [], beats: [] }
  const bad = validate('voice-draft', draft)
  if (bad.length) return fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) return fail(wrong.join('\n'))
  const { beats, problems } = loadBeats(p, join(p.root, 'cut.json'), 'live', { wordsPerSec: roomOf(s) })
  for (const w of problems) console.log(`warning: ${w}`)
  const factsFile = join(p.root, 'voice-facts.json')
  if (!existsSync(factsFile)) return fail(`no facts at ${factsFile}: the live method says only what they give`)
  const facts = read(factsFile, 'the facts')
  const refused = silentErrors(facts)
  if (refused.length) return fail(refused.join('\n'))

  const picked = new Map(draft.beats.filter((d) => d.picked !== undefined).map((d) => [d.label, (d.edited ?? d.versions.find((v) => v.id === d.picked)?.text) ?? '']))
  const silent = silentLabels({ draft, facts })
  const items = momentsOf(beats, { picked, silent })
  const moments = momentList(items)
  if (!moments.length) return fail('nothing to write: every beat has a line, plays its own sound, is silent on purpose or is covered by a line that runs on')
  const quiet = silentList(items)
  const { slots, clear, problems: slotProblems } = planSlots(draft, moments, { replace, silent: quiet })
  const blocked = [...silentProblems({ beats, silent, picked, must: mustSayOf(facts) }), ...slotProblems]
  const wps = wordsPerSec(s.style)
  const at = new Map(beats.map((b) => [b.label, b]))
  const placed = placeMustSay(mustSayOf(facts), items)
  if (plan) {
    for (const m of items) {
      if (m.kind === 'fixed') continue
      if (m.kind === 'silent') {
        console.log(`${fmtTimeline(at.get(m.label).start)} ${m.label}: silent (${m.source}), ${m.secs.toFixed(1)} s, no words${clear.includes(m.label) ? ', its live versions go' : ''}`)
        continue
      }
      const slot = slots.find((x) => x.label === m.label)
      const must = placed.at.get(m.label)?.length ?? 0
      console.log(`${fmtTimeline(at.get(m.label).start)} ${m.label}: ${m.span.length} beat${m.span.length === 1 ? '' : 's'}, ${m.secs.toFixed(1)} s, about ${wordsFor(m.secs, wps)} words (cap ${capFor(m.secs, s.style)}), ${m.facts.length} fact${m.facts.length === 1 ? '' : 's'}${must ? `, ${must} must-say` : ''}${slot ? `, takes ${slot.id}${slot.replaces ? ' (replaces)' : ''}` : ''}${m.merged ? ', a short moment after it joined' : ''}${m.short ? `, short: under ${MIN_MOMENT_SEC} s between silent beats, nothing to join it to` : ''}`)
    }
    for (const l of placed.fixed) console.log(`must-say on "${l.beat}", which has a line already: the run checks that line says it`)
    for (const l of placed.lost) console.log(`must-say lost: "${l.beat}": ${l.why}`)
    for (const b of blocked) console.log(`blocked: ${b}`)
    return console.log(`${moments.length} moments over ${moments.reduce((a, m) => a + m.span.length, 0)} beats${quiet.length ? `, ${quiet.length} silent` : ''}; nothing was called`)
  }
  if (blocked.length) return fail(blocked.join('\n'))

  const files = styleFiles(s.style, { outputBase: p.config.paths.outputBase })
  const sample = sampleOf(p, s)
  const passages = passagesFor(p, s) ?? []
  if (!passages.length) console.log('warning: no passage bank for this style: the writer has the owner sample only')
  const rules = existsSync(files.rules) ? readFileSync(files.rules, 'utf8') : ''
  const lexicon = existsSync(files.lexicon) ? read(files.lexicon, 'the lexicon') : null
  const title = read(join(p.root, 'video.json'), 'video.json').title
  const today = localDate()
  // config models.scriptWriter gives the backends in order (codex, then default); a usage limit moves the run to the next
  if (call === modelCall) {
    call = (o) => modelCallStep({ ...o, config: p.config, step: 'scriptWriter', root: p.root }).then((x) => x.text)
  }
  let r
  try {
    r = await liveRun({ beats, facts, style: s.style, call, today, about: about ?? `"${title}"`, sample, passages, rules, lexicon, picked, silent, model, effort, root: p.root, terms: p.config.voice?.terms ?? [], log: (m) => console.log(m) })
  } catch (e) {
    if (e instanceof AllOutError) {
      console.error(`yt voice live: ${e.message}`)
      process.exit(LIMIT_EXIT)
    }
    return fail(e.message)
  }
  const { draft: out, put } = withLive(draft, r, slots, { clear })
  const bad2 = validate('voice-draft', out)
  if (bad2.length) return fail(`the live draft is not a valid voice draft: ${bad2[0]}`)
  const part = `${file}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(out, null, 2)}\n`)
  renameSync(part, file)
  const base = file.replace(/\.json$/, '')
  const replaced = slots.filter((x) => x.replaces).map((x) => `${x.label} / ${x.id}`)
  writeFileSync(`${base}.live.md`, liveReport(r, { file: basename(file), today, model, style: s.id, slots, replaced }))
  writeFileSync(`${base}.live-talk.txt`, talkFile(r.pieces))
  const left = r.check2.last.length
  console.log(`live draft: ${put.length} moments written to ${basename(file)} (${r.calls} model calls)${quiet.length ? `, ${quiet.length} beat${quiet.length === 1 ? '' : 's'} left silent` : ''}`)
  console.log(`rewrite ${r.rewrite.applied ? 'done' : `skipped: ${r.rewrite.why}`}; fact check: ${r.check.first.length} problem${r.check.first.length === 1 ? '' : 's'} at the start, ${left} left; viewer: ${r.cold.issues.length} issue${r.cold.issues.length === 1 ? '' : 's'}, ${r.coldFixed.length} piece${r.coldFixed.length === 1 ? '' : 's'} fixed`)
  console.log(`story questions for the owner: ${r.story.length}`)
  for (const i of r.story) console.log(`  ${i.label} (${i.kind}): ${i.why}`)
  console.log(`word caps: ${r.caps.trimmed.length} piece${r.caps.trimmed.length === 1 ? '' : 's'} trimmed, ${r.caps.over.length} still over${r.caps.over.length ? `: ${r.caps.over.map((o) => `${o.label} (${o.words} of ${o.cap})`).join(', ')}` : ''}`)
  for (const m of r.caps.mustLong) console.log(`must-say line longer than its piece: "${m.label}", ${m.words} words, cap ${m.cap}: lengthen the shot or shorten the line`)
  if (r.lintFixed.length) console.log(`lint fix after the trim: ${r.lintFixed.length} piece${r.lintFixed.length === 1 ? '' : 's'}`)
  if (r.lint.length) console.log(`lint left: ${r.lint.length} (in the report)`)
  for (const x of r.names.left) console.log(`names: "${x.not}" and "${x.use}" are both still in the talk (${x.labels.join(', ')})`)
  if (r.rejected.length) console.log(`model replies thrown out: ${r.rejected.length} (they held a note, not only spoken words; in the report)`)
  console.log(`must-say: ${r.must.lines.length - r.must.failed.length} of ${r.must.lines.length} said`)
  console.log(`report: ${base}.live.md`)
  console.log(`for the fair test: yt voice judge pack --ours ${base}.live-talk.txt`)
  if (r.must.failed.length) {
    for (const l of r.must.failed) console.error(`yt voice: must-say missing on "${l.beat}" (lost at the ${l.stage}): "${l.say}"`)
    return fail(`${r.must.failed.length} must-say line${r.must.failed.length === 1 ? ' is' : 's are'} missing from the live draft; the draft and the report are written`)
  }
}
