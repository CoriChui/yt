// yt voice factcheck [voice-draft.json] [--fix] [--model <id>]
// Holds every version of every beat in the voice draft against that beat's facts (voice-facts.json), with one headless model call
// on the backends config models.factcheck names, in order (lib/model-call.mjs), plus the number lint. Writes <draft>.factcheck.md next to the draft and prints a
// short summary. --fix rewrites each flagged version the owner hasn't picked, notes the old text in the version's note, and checks
// again, at most 3 rounds. A picked line is never touched. A warning, not a gate: it exits 0 whatever is left.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { expandHome } from '../core/lib/project.mjs'
import { termsOf } from '../core/lib/speech.mjs'
import { validate } from '../core/lib/validate.mjs'
import { draftProblems } from './lib/draft.mjs'
import { modelCall, modelCallStep } from './lib/model-call.mjs'
import { AllOutError, LIMIT_EXIT } from '../codex/lib/route.mjs'
import { CHECK_MODEL, factcheck, reportText } from './lib/factcheck.mjs'
import { beatFacts, mustSayOf } from './lib/sheet.mjs'
import { localDate } from '../core/lib/local-date.mjs'

const USAGE = 'usage: yt voice factcheck [voice-draft.json] [--fix] [--model <id>]'

export async function runFactcheck(args, { fail, project, call = modelCall }) {
  const pos = []
  let fix = false
  let model = CHECK_MODEL
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--fix') fix = true
    else if (args[i] === '--model') model = args[++i] ?? fail(USAGE)
    else if (args[i].startsWith('--')) fail(USAGE)
    else pos.push(args[i])
  }
  if (pos.length > 1) fail(USAGE)
  const p = project()
  const file = resolve(p.root, expandHome(pos[0] ?? 'voice-draft.json'))
  if (!existsSync(file)) fail(`no voice draft at ${file}`)
  const read = (f, what) => {
    try {
      return JSON.parse(readFileSync(f, 'utf8'))
    } catch (e) {
      return fail(`could not read ${what} ${f}: ${e.message}`)
    }
  }
  const draft = read(file, 'the voice draft')
  const bad = validate('voice-draft', draft)
  if (bad.length) fail(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) fail(wrong.join('\n'))
  const factsFile = join(p.root, 'voice-facts.json')
  if (!existsSync(factsFile)) fail(`no facts at ${factsFile}: the check needs them`)
  const facts = read(factsFile, 'the facts')
  const badFacts = validate('voice-facts', facts)
  if (badFacts.length) fail(badFacts.join('\n'))

  const today = localDate()
  // config models.factcheck gives the backends in order (default, codex); on a usage limit the check goes on with the next,
  // and the report names every model that answered
  if (call === modelCall) {
    const used = []
    call = async (o) => {
      const r = await modelCallStep({ ...o, config: p.config, step: 'factcheck', root: p.root })
      if (!used.includes(r.model)) used.push(r.model)
      model = used.join(', ')
      return r.text
    }
  }
  let r
  try {
    const keep = new Map()
    for (const m of mustSayOf(facts)) keep.set(m.beat, [...(keep.get(m.beat) ?? []), m])
    r = await factcheck({ draft, facts: beatFacts(facts), fix, call, today, model, keep, root: p.root, terms: termsOf(p.config.voice), onFix: (d) => writeFileSync(file, `${JSON.stringify(d, null, 2)}\n`) })
  } catch (e) {
    if (e instanceof AllOutError) {
      console.error(`yt voice factcheck: ${e.message}`)
      process.exit(LIMIT_EXIT)
    }
    return fail(e.message)
  }
  const report = file.replace(/\.json$/, '') + '.factcheck.md'
  writeFileSync(report, reportText(r, { file: basename(file), today, model, fix }))
  const lint = r.last.filter((x) => x.by === 'lint').length
  console.log(`fact check of ${basename(file)}: ${r.versions} versions, ${r.first.length} problem${r.first.length === 1 ? '' : 's'} at the start, ${r.last.length} left (${r.last.length - lint} from the model, ${lint} from the lint)`)
  if (fix) console.log(`rewrote ${r.fixed.length} version${r.fixed.length === 1 ? '' : 's'} in ${r.rounds} round${r.rounds === 1 ? '' : 's'}; the old text is in each version's note`)
  const kept = r.last.filter((x) => x.picked || x.beatPicked)
  if (kept.length) console.log(`${kept.length} on picked lines, left alone: say them to the owner`)
  for (const x of r.last.slice(0, 8)) console.log(`  ${x.label} / ${x.id}: "${x.text}" (${x.why})`)
  if (r.last.length > 8) console.log(`  ...and ${r.last.length - 8} more in the report`)
  console.log(`report: ${report}`)
}
