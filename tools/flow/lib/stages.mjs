// The stage reader: where a video stands, read from the files that are already there. No model, no writing, no process.
// Each stage is { id, title, state, why, by, how, evidence, hash, doneAt }: state is done, stale, missing, failed, owner or
// skipped; by is who acts next (agent or owner); hash is the fingerprint of what the stage was made from.
// state (flow/state.json) and baseline (flow/baseline.json) come from lib/state.mjs; both may be empty.
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { isFree, readFreeMap } from '../../core/lib/free-voice.mjs'
import { expandHome } from '../../core/lib/project.mjs'
import { currentExport } from '../../export/lib/current.mjs'
import { lastTimelineFile, readImportReport, readRecord, timelinePending } from '../../export/lib/records.mjs'
import { LABELS, WINDOW_HOURS } from '../../measure/lib/retention.mjs'
import { approvalStatus, readSheetRecord, sheetRecordFile } from '../../storyboard/lib/approval.mjs'
import { beatHashes } from '../../roughcut/lib/cut-hash.mjs'
import { shotReqGate } from '../../shotreq/lib/gate.mjs'
import { motionListFor } from '../../roughcut/lib/shot-beats.mjs'
import { coveredBy, silentLabels } from '../../voice/lib/draft.mjs'
import { pickHow, videoStyle } from '../../voice/lib/styles.mjs'
import { restyleCommand, ruleIn, styleCheck } from '../../voice/lib/style-gate.mjs'
import { ownerLines } from '../../roughcut/lib/voice-source.mjs'
import { JUDGE_HOW, judgmentStatus, splitStep } from '../../rules/lib/judgment.mjs'
import { flowOf } from './config.mjs'
import { JUDGED, reopenUnruled } from './rules-check.mjs'
import { LEGACY, settledBefore } from './legacy.mjs'
import { RULES_DIR } from '../../rules/lib/bank.mjs'
import { beatsSource, lastBuild, mtime, outliersText, outputOf, readJson, readPick, readText, recordedAt, recordedPlan, sha, stampOf } from './inputs.mjs'

export const TITLES = {
  start: 'start', thumbnail: 'thumbnail', title: 'title', hook: 'hook', brief: 'story brief', scenario: 'scenario', data: 'data check', record: 'recording',
  moments: 'moments', cut: 'cut', style: 'voice style', draft: 'voice draft', lines: 'voice lines', storyboard: 'storyboard', voice: 'voice', sound: 'music and effects',
  build: 'build and final watch', readings: 'readings',
}
/** The stages after which the owner clears the session (docs/how-to/follow-the-flow.md). */
export const BOUNDARIES = ['storyboard', 'build']

export const ORDER = ['start', 'thumbnail', 'title', 'hook', 'brief', 'scenario', 'data', 'record', 'moments', 'cut', 'style', 'draft', 'lines', 'storyboard', 'voice', 'sound', 'build', 'readings']
const DONE = new Set(['done', 'skipped'])


/** An animated video plans its shots in a scenario (video.json scenario) and records nothing; voice.mode none has no voice. */
export const scenarioOf = (config) => (typeof config?.scenario === 'string' && config.scenario ? config.scenario : null)
const ANIMATED_SKIP = ['record', 'moments']
const VOICELESS_SKIP = ['style', 'draft', 'lines', 'voice']

const done = (why, more = {}) => ({ state: 'done', why, by: 'agent', how: '', evidence: true, ...more })
const missing = (why, how, more = {}) => ({ state: 'missing', why, by: 'agent', how, evidence: false, ...more })
const stale = (why, how, more = {}) => ({ state: 'stale', why, by: 'agent', how, evidence: true, ...more })
const owner = (why, how, more = {}) => ({ state: 'owner', why, by: 'owner', how, evidence: false, ...more })

const arr = (v) => (Array.isArray(v) ? v : [])
const list = (names, max = 4) => names.slice(0, max).map((n) => `"${n}"`).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '')

/** The last run of a stage that ended well, or null. */
const goodRun = (state, id) => arr(state?.runs).filter((r) => r.stage === id && r.end && r.ok).at(-1) ?? null

/** Why out is older than what it was made from, or null. A recorded run with the same inputs is proof; with no run, file times. */
function staleWhy({ state, id, hash, out, inputs, what }) {
  const run = goodRun(state, id)
  if (run?.hash === hash) return null
  const newest = Math.max(0, ...inputs.map(mtime))
  if (run) return mtime(out) > Date.parse(run.end) && mtime(out) >= newest ? null : `${what} changed since`
  return mtime(out) < newest ? `${what} changed since, by time` : null
}

/** The sections of a brief, { heading: body }. */
export function briefSections(text) {
  const out = {}
  for (const part of String(text ?? '').split(/^## /m).slice(1)) {
    const at = part.indexOf('\n')
    out[(at < 0 ? part : part.slice(0, at)).trim()] = (at < 0 ? '' : part.slice(at)).replace(/\s+/g, ' ').trim()
  }
  return out
}

/** The template's sections a brief has not filled: missing, empty or still the template's own words. */
export function blankSections(text, template = readFileSync(join(FOUNDATION_ROOT, 'templates', 'project', 'brief.md'), 'utf8')) {
  const have = briefSections(text)
  return Object.entries(briefSections(template)).filter(([h, body]) => !have[h] || have[h] === body).map(([h]) => h)
}

/** The outliers the picked hook's facts point at, as ids. */
const outlierRefs = (candidate) => arr(candidate?.facts).map((f) => /^o:(.+)$/.exec(String(f?.ref ?? ''))?.[1]).filter(Boolean)

/** A pick of one part: a number from yt packaging candidates (older folders wrote the text). */
const picked = (v) => v !== undefined && v !== null && v !== ''

const READ = {
  start(c) {
    return c.config?.slug ? done('video.json is there') : missing('video.json has no slug', '/yt:start')
  },

  hook(c) {
    const how = '/yt:hook'
    const doc = readJson(join(c.root, 'hook', 'candidates.json'))
    const live = arr(doc?.candidates).filter((x) => !x.skipped)
    const pick = c.pick
    if (!pick) {
      if (!live.length) return missing('no hook candidates', how)
      if (!existsSync(join(c.root, 'hook', 'candidates.md'))) return missing('the hook candidates are not scored', 'yt hook score', { evidence: true })
      return owner('the owner picks the hook', 'show every candidate in full with its score, then yt hook pick', { evidence: true })
    }
    const hit = live.find((x) => x.id === pick.id)
    if (!hit) return { ...stale(`the picked hook "${pick.id}" is not among the candidates any more`, 'show the candidates and pick again with yt hook pick'), by: 'owner' }
    return done(`picked: ${pick.id}`)
  },

  thumbnail(c) {
    const how = 'write the 3 thumbnail ideas in packaging/candidates.json (docs/how-to/make-the-thumbnail.md)'
    const doc = readJson(join(c.root, 'packaging', 'candidates.json'))
    if (!arr(doc?.thumbnails).length) return missing('no thumbnail ideas', how)
    if (!picked(doc.pick?.thumbnail)) return owner('the owner picks the thumbnail', 'show every thumbnail in full with packaging/glance.png, then write pick.thumbnail with the owner\'s words', { evidence: true })
    return done(`picked: thumbnail ${doc.pick.thumbnail}`)
  },

  title(c) {
    const how = 'write the 10 titles in packaging/candidates.json, after the thumbnail pick (docs/how-to/write-packaging-candidates.md)'
    const doc = readJson(join(c.root, 'packaging', 'candidates.json'))
    if (!arr(doc?.titles).length) return missing('no title candidates', how)
    if (!picked(doc.pick?.title)) return owner('the owner picks the title', 'show every title in full with its score beside the picked thumbnail, then write pick.title with the owner\'s words', { evidence: true })
    return done(`picked: title ${doc.pick.title}`)
  },

  brief(c) {
    const text = readText(join(c.root, 'brief.md'))
    const blank = blankSections(text)
    const how = 'write brief.md from the record; the owner sees it with the storyboard'
    if (blank.length) return missing(`not filled: ${blank.slice(0, 5).join(', ')}${blank.length > 5 ? ` and ${blank.length - 5} more` : ''}`, how, { evidence: false })
    return done('every section is filled')
  },

  scenario(c) {
    const how = '/yt:scenario (the yt:scenario-writer and yt:scenario-checker agents)'
    const file = resolve(c.root, scenarioOf(c.config))
    const text = readText(file)
    if (!text) return missing(`no ${scenarioOf(c.config)}`, how)
    const why = staleWhy({ ...c, id: 'scenario', hash: c.hash, out: file, inputs: ['brief.md', 'hook/pick.json', 'packaging/candidates.json', 'AGENTS.md'].map((f) => join(c.root, f)), what: 'the brief, the picks or the owner notes' })
    if (why) return stale(why, '/yt:scenario revise')
    const hash = sha(text)
    const check = readJson(join(c.root, 'flow', 'scenario-check.json'))
    if (!check) return missing('the scenario is not checked', 'the yt:scenario-checker agent, task check', { evidence: true })
    if (check.scenario !== hash) return stale('the scenario changed since its check', 'the yt:scenario-checker agent, task check')
    const open = arr(check.findings).filter((f) => f?.level === 'wrong' && !(f.settled === true && String(f.words ?? '').trim()))
    if (open.length) return stale(`the check found ${open.length} wrong thing${open.length > 1 ? 's' : ''} in the scenario`, 'the yt:scenario-writer agent, task fix, then the check again')
    const yes = readJson(join(c.root, 'flow', 'scenario-approved.json'))
    if (yes?.scenario === hash && String(yes.words ?? '').trim()) return done('approved', { doneAt: Date.parse(yes.at ?? '') || null })
    return owner(yes ? 'the scenario changed since the owner\'s yes' : 'the owner approves the scenario', 'show every change from the brief and every owner call, then write flow/scenario-approved.json with their words', { evidence: true })
  },

  data(c) {
    const text = outliersText(c.root)
    if (!text) return missing('no outliers.md in any hook/outliers folder', 'yt outliers search, then /yt:hook')
    const doc = readJson(join(c.root, 'hook', 'candidates.json'))
    const gone = outlierRefs(arr(doc?.candidates).find((x) => x.id === c.pick?.id)).filter((id) => !text.includes(id))
    if (gone.length) return missing(`the picked hook points at outliers that are in no outliers.md: ${gone.slice(0, 4).join(', ')}`, 'yt outliers search, then /yt:hook', { evidence: true })
    if (!c.beats.beats.length) return done('the outliers are there; no beats to check yet')
    if (c.recorded) {
      const moments = join(c.root, 'moments', 'moments.json')
      if (mtime(moments) < c.recorded) return done('the outliers are there; the hook is checked again after the moments')
      const file = join(c.root, 'hook', 'check.json')
      const how = 'yt hook check, with yt flow start data before it and yt flow end data after it'
      if (!existsSync(file)) return missing('the hook was not checked against what was recorded', how, { evidence: false })
      const why = staleWhy({ ...c, id: 'data', hash: c.hash, out: file, inputs: [join(c.root, 'hook', 'pick.json'), moments], what: 'the hook pick, the moments or the beats' })
      if (why) return stale(why, how)
      if (readJson(file)?.pickKept === false) return owner('the picked hook no longer holds against the recording', 'show the owner hook/check.md and pick again', { evidence: true })
      return done('the hook was checked against the recording')
    }
    const how = 'the yt:beat-checker agent; it writes flow/data-check.json'
    const check = readJson(join(c.root, 'flow', 'data-check.json'))
    if (!check) return missing('the beats were not checked against the data', how, { evidence: false })
    if (check.beats !== c.beats.hash) return stale('the beats changed since the data check', how)
    if (!Array.isArray(check.sources) || !check.sources.length) return stale('the data check names no sources', how)
    const open = arr(check.findings).filter((f) => f?.level === 'wrong' && !(f.settled === true && String(f.words ?? '').trim()))
    if (open.length) return stale(`the data check found ${open.length} wrong claim${open.length > 1 ? 's' : ''} in the beats; fix the beats and check again`, 'fix the beats, then the yt:beat-checker agent')
    return done('the beats were checked against the data')
  },

  record(c) {
    if (c.recorded) return done('recorded')
    const shown = c.beats.kind === 'planned' ? 'show the owner the planned storyboard and the brief first; ' : ''
    return owner(c.stop ? 'the last recording is older than the plan' : 'nothing is recorded yet', `${shown}/yt:record-prep, then the owner records`)
  },

  moments(c) {
    const file = join(c.root, 'moments', 'moments.json')
    const how = 'the yt:moments-miner agent, then yt hook check'
    if (!c.stop) return missing('nothing is recorded yet', how)
    if (!existsSync(file)) return missing('the recording is not mined', how)
    if (mtime(file) < c.stop) return stale('a recording stopped after the moments were mined', how)
    if (mtime(join(c.root, 'hook', 'check.json')) < mtime(file)) return stale('the hook was not checked since the moments were mined', 'yt hook check')
    return done('mined, and the hook checked since')
  },

  cut(c) {
    const how = '/yt:paper-edit (the yt:editor agent writes cut.json)'
    if (c.beats.kind === 'cut') {
      // the owner's shot requirements (tools/shotreq): every line mapped, the judged ones answered for this cut, no unwaived fail
      const req = shotReqGate({ root: c.root, raw: c.beats.raw, file: c.beats.file })
      if (!req.ok) return missing(`the cut is not held to the owner's shot requirements: ${req.message}`, `the yt:critic agent judges the cut against shot-requirements.md (yt shotreq checklist), then yt shotreq stamp`, { evidence: true })
      return done(`${c.beats.beats.length} beats`)
    }
    return missing(c.beats.kind === 'planned' ? 'the beats are planned, there is no cut of the recording yet' : 'cut.json has no beats', how)
  },

  style(c) {
    const s = videoStyle({ root: c.root, config: c.config, foundationRoot: c.foundationRoot })
    const how = pickHow(c.foundationRoot)
    if (s.source === 'picked') return done(`picked: ${s.id}`)
    if (s.source === 'unknown') return owner(`voice.style "${s.id}" is not a style here`, how, { evidence: true })
    if (s.source === 'before') return done(s.style ? `no style picked; it reads as ${s.id}, the channel's style from before styles` : 'no style picked; drafted before styles, with the channel\'s own voice files')
    return owner('the owner picks a voice style', how)
  },

  draft(c) {
    const { beats } = c.beats
    const factsFile = join(c.root, 'voice-facts.json')
    const draftFile = join(c.root, 'voice-draft.json')
    if (c.conflict) return owner(c.conflict, 'ask the owner which voice mode this video has; nobody switches it for them', { evidence: true })
    if (!beats.length) return missing('no beats to write lines for', '/yt:paper-edit')
    const facts = readJson(factsFile)
    if (isFree(c.config)) {
      const sheet = join(c.output ?? c.root, 'audio', 'voice-sheet.md')
      if (!existsSync(sheet)) return missing('no talking sheet', 'yt voice sheet')
      const why = staleWhy({ ...c, id: 'draft', hash: c.hash, out: sheet, inputs: [factsFile, ...(c.beats.kind === 'cut' ? [c.beats.file] : [])], what: 'the beats or the facts' })
      return why ? stale(why, 'yt voice sheet') : done('the talking sheet is there')
    }
    const how = 'the yt:script-writer agent (docs/how-to/draft-the-voice.md)'
    const labels = beats.map((b) => b.label)
    if (!facts || typeof facts !== 'object' || !Object.keys(facts).length) return missing('no voice-facts.json, so nothing a line may say', 'write voice-facts.json from the record (docs/how-to/draft-the-voice.md), then the yt:script-writer agent')
    const orphan = Object.keys(facts).filter((l) => l !== 'mustSay' && l !== 'silent' && !labels.includes(l))
    const draft = readJson(draftFile)
    // a beat left silent on purpose (the facts' silent list, or an empty entry in the draft no span runs over) needs no facts and no line
    const silent = silentLabels({ draft: arr(draft?.beats).length ? draft : null, facts })
    const bare = beats.filter((b) => !b.quiet && !silent.has(b.label) && !arr(facts[b.label]).length).map((b) => b.label)
    const about = [orphan.length ? `facts with no beat: ${list(orphan)}` : '', bare.length ? `beats with no facts: ${list(bare)}` : ''].filter(Boolean).join('; ')
    const say = (t) => (about ? `${t}; ${about}` : t)
    if (!draft) return missing(say('no voice draft'), how)
    const drafted = arr(draft.beats).map((b) => b.label)
    const gone = drafted.filter((l) => !labels.includes(l))
    const bareDraft = beats.filter((b) => !b.quiet && !silent.has(b.label) && !drafted.includes(b.label)).map((b) => b.label)
    if (gone.length || bareDraft.length) {
      const bits = [gone.length ? `drafted for a beat that is gone: ${list(gone)}` : '', bareDraft.length ? `no draft: ${list(bareDraft)}` : ''].filter(Boolean)
      return stale(say(bits.join('; ')), how)
    }
    // every line an agent writes is made by yt voice live in the video's style (owner, 2026-12-14)
    const off = styleCheck({ root: c.root, config: c.config, raw: c.beats.kind === 'cut' ? c.beats.raw : null, draft, owner: ownerLines(c.root, c.config) })
    const offLabels = [...new Set([...off.lines, ...off.versions].map((x) => x.label))]
    if (offLabels.length) return stale(say(`not in the style "${off.rule.style}": ${list(offLabels)}`), restyleCommand(offLabels))
    const why = staleWhy({ ...c, id: 'draft', hash: c.hash, out: draftFile, inputs: [factsFile], what: 'the facts or the beats' })
    return why ? stale(say(why), how) : done(say('every beat is drafted'))
  },

  lines(c) {
    if (c.conflict) return owner('the voice mode is not settled', 'ask the owner which voice mode this video has')
    if (isFree(c.config)) return done('a talked-over video has no lines to pick')
    const draft = readJson(join(c.root, 'voice-draft.json'))
    if (!arr(draft?.beats).length) return owner('no lines to pick yet', '')
    const covered = coveredBy(draft)
    const facts = readJson(join(c.root, 'voice-facts.json'))
    const silent = silentLabels({ draft, facts: facts && typeof facts === 'object' ? facts : null })
    const open = arr(draft.beats).filter((b) => b.picked === undefined && b.edited === undefined && !covered.has(b.label) && !silent.has(b.label)).map((b) => b.label)
    const noneOf = arr(draft.beats).filter((b) => open.includes(b.label) && b.none && !b.none.answered).map((b) => b.label)
    if (open.length && noneOf.length === open.length) return missing(`the owner took no version for ${list(noneOf, 3)}`, 'the yt:script-writer agent writes new versions from their comments (docs/how-to/draft-the-voice.md)', { evidence: true })
    if (open.length) return owner(`${open.length} of ${draft.beats.length} lines not picked: ${list(open, 3)}`, 'yt voice pick, and give the owner the page link', { evidence: true })
    return done('every line is picked')
  },

  storyboard(c) {
    const how = 'yt storyboard'
    if (c.beats.kind !== 'cut') return missing('no cut to make a storyboard of', how)
    const s = approvalStatus(c.root, c.beats.raw, { config: c.config, motion: c.motion })
    if (s.state === 'broken') return missing('the cut list has problems', 'yt cut lint', { evidence: Boolean(s.approval) })
    if (s.state === 'approved') return done('approved', { doneAt: Date.parse(s.approval.at) })
    const evidence = Boolean(s.approval)
    const sheet = c.output ? readSheetRecord(sheetRecordFile(c.config, c.beats.file)) : null
    if (sheet?.hash !== c.beats.stamp) return { ...missing(evidence ? `the cut changed since the owner approved it: ${s.changed.slice(0, 3).join(', ')}${s.changed.length > 3 ? ` and ${s.changed.length - 3} more` : ''}` : 'no storyboard for this cut', how), state: evidence ? 'stale' : 'missing', evidence }
    return owner(evidence ? 'the storyboard changed since the owner\'s yes' : 'the owner has not approved the storyboard', `show it with the brief${['fast', 'medium', 'slow'].includes(c.config?.pace) ? '' : ', and ask the pace (yt pace --pick <your pick> --because "<why>": fast, medium or slow; no pace is set, so the shot check uses medium)'}, then yt storyboard approve --words "<their words>"`, { evidence })
  },

  voice(c) {
    if (isFree(c.config)) return readFreeMap(c.config) ? done('the take is in') : owner('the owner talks over the picture', 'docs/how-to/talk-over-the-picture.md')
    const f = c.config?.voice?.file
    if (f) {
      const file = resolve(c.root, expandHome(f))
      return existsSync(file) ? done('the voice is in') : owner(`voice.file is not on disk: ${file}`, '/yt:voiceover', { evidence: true })
    }
    return owner('no voice yet: the owner records it, or says yes to the clone', '/yt:voiceover')
  },

  sound(c) {
    const how = 'the yt:sound-designer agent'
    if (c.beats.kind !== 'cut' || !c.output) return missing('no cut to place sound in', how)
    const raw = c.beats.raw
    const audio = join(c.output, 'audio')
    const have = { music: arr(raw.music).length > 0, effects: arr(raw.sfx).length > 0 }
    const musicPicks = readJson(join(audio, 'music-picks.json'))
    const parts = [
      { what: 'music', file: join(audio, 'music-proposal.json'), picks: musicPicks, cut: raw.music, apply: 'yt audio music apply --write', studio: 'yt audio sfx studio' },
      { what: 'effects', file: join(audio, 'sfx-proposal.json'), picks: readJson(join(audio, 'sfx-picks.json')), cut: raw.sfx, apply: 'yt audio sfx apply --write', studio: 'yt audio sfx studio' },
    ].map((p) => {
      const proposal = readJson(p.file)
      if (!proposal) return have[p.what] ? done(`${p.what} in the cut`) : missing(`no ${p.what} proposal`, how)
      if (!freshStamp(proposal.stamp, c, musicPicks) && goodRun(c.state, 'sound')?.hash !== c.hash) return stale(`the ${p.what} proposal was made for an earlier cut`, how)
      const added = arr(p.picks?.proposed).some((x) => !Number.isInteger(x?.base))
      if (added && JSON.stringify(p.picks.base ?? []) === JSON.stringify(p.cut ?? [])) return missing(`the ${p.what} picks are not in the cut`, p.apply, { evidence: true })
      return have[p.what] ? done(`${p.what} in the cut`) : owner(`the owner picks the ${p.what}`, `${p.studio}, and give the owner the page link`, { evidence: true })
    })
    const evidence = parts.some((p) => p.evidence)
    const rank = ['missing', 'stale', 'owner', 'done']
    const worst = rank.map((s) => parts.filter((p) => p.state === s)).find((x) => x.length)
    return { ...worst[0], why: worst.map((p) => p.why).join('; '), evidence }
  },

  build(c) {
    const how = '/yt:build'
    if (existsSync(join(c.root, 'measure', 'shipped.json'))) return done('uploaded', { doneAt: Date.parse(readJson(join(c.root, 'measure', 'shipped.json'))?.at ?? '') || null })
    if (c.beats.kind !== 'cut' || !c.output) return missing('no cut to build', how)
    const rec = readRecord(lastTimelineFile(c.config))
    if (!rec) return missing('no built timeline', how)
    const built = lastBuild(c.output)
    if (rec.cutHash !== c.beats.stamp) return stale('the cut changed since the last build', how)
    if (built && built.ok === false) return missing(`the last build stopped at ${arr(built.steps).filter((s) => s.ok === false).map((s) => s.name).join(', ') || 'a step'}`, how, { evidence: true })
    if (rec.draft) return missing('the last build was a draft (the draft is in Resolve early; the final is still to come)', how, { evidence: true })
    if (timelinePending(rec, readImportReport(rec))) return missing(`"${rec.timelineName}" is built and not in Resolve yet`, 'yt build --resolve', { evidence: true })
    if (!currentExport({ root: c.root, config: c.config, raw: c.beats.raw, file: c.beats.file }).problem) return done('watched and exported', { doneAt: Date.parse(rec.importedAt ?? rec.builtAt ?? '') || null })
    return owner(`the owner watches "${rec.timelineName}" in Resolve and exports it`, 'tell the owner the timeline to open; then yt export check', { evidence: true })
  },

  readings(c) {
    const shipped = readJson(join(c.root, 'measure', 'shipped.json'))
    if (!shipped) return owner('not uploaded; the upload is the owner\'s', 'after the upload: yt shipped <video id>')
    const from = Date.parse(shipped.publishedAt ?? shipped.at ?? '')
    if (!Number.isFinite(from)) return owner('measure/shipped.json has no date', 'yt shipped again', { evidence: true })
    for (const label of LABELS) {
      if (existsSync(join(c.root, 'measure', `${label}.json`))) continue
      const due = from + WINDOW_HOURS[label] * 3600e3
      if (c.now >= due) return missing(`the ${label} reading is due`, 'the yt:analyst agent', { evidence: true })
      return done(`the ${label} reading is due ${new Date(due).toISOString().slice(0, 16).replace('T', ' ')} UTC`)
    }
    return done('both readings are in')
  },
}

/** A sound proposal is for this cut when its stamp fits it as it is, or as it was before the music picks went in. */
function freshStamp(stamp, c, musicPicks) {
  if (typeof stamp !== 'string' || !stamp) return false
  const { raw } = c.beats
  const forms = [raw, { ...raw, music: [] }, ...(Array.isArray(musicPicks?.base) ? [{ ...raw, music: musicPicks.base }] : [])]
  return forms.some((r) => stampOf(r, c) === stamp)
}

/** What each stage was made from, as one hash. */
function hashes(c) {
  const text = c.beats.beats.map((b) => [b.label, b.text])
  const facts = readText(join(c.root, 'voice-facts.json'))
  let beatsOnly = c.beats.hash
  if (c.beats.kind === 'cut') try { beatsOnly = sha(beatHashes(c.beats.raw, { motion: c.motion })) } catch { /* a broken cut: its whole hash */ }
  const pick = c.pick ? [c.pick.id, c.pick.sentence] : null
  const v = c.config?.voice?.file
  const vf = v ? resolve(c.root, expandHome(v)) : null
  return {
    scenario: sha([pick, readText(join(c.root, 'brief.md')), scenarioOf(c.config) ? readText(resolve(c.root, scenarioOf(c.config))) : null]),
    start: sha(c.config?.slug), hook: sha([c.config?.pitch?.id ?? null, sha(outliersText(c.root))]), brief: sha(pick),
    // the thumbnail and the title come before the hook, so they stand on the idea only; candidates is the old joined stage's
    thumbnail: sha(['thumbnail', c.config?.pitch?.id ?? c.config?.slug ?? null]), title: sha(['title', c.config?.pitch?.id ?? c.config?.slug ?? null]), candidates: sha(pick),
    data: sha([pick, c.recorded ? text : c.beats.hash]), record: sha(pick), moments: sha(c.stop), cut: sha([c.stop, sha(readText(join(c.root, 'moments', 'moments.json')))]),
    style: sha(readJson(join(c.root, 'video.json'))?.voice?.style ?? null), draft: sha([facts, text, ...(ruleIn(c.root, c.config).style ? [ruleIn(c.root, c.config).style] : [])]), lines: sha(readText(join(c.root, 'voice-draft.json'))), storyboard: c.beats.stamp ?? c.beats.hash,
    voice: sha([v ?? null, sha(readText(join(c.root, 'voice-draft.json')))]), sound: beatsOnly, build: sha([c.beats.stamp, vf, vf ? mtime(vf) : 0]), readings: sha(readText(join(c.root, 'measure', 'shipped.json'))),
  }
}

/** Free mode with written lines: the owner settles it. Null when there is no conflict. */
function voiceConflict(c) {
  if (!isFree(c.config)) return null
  const files = ['voice-draft.json', 'voice-facts.json'].filter((f) => existsSync(join(c.root, f)))
  const lines = c.beats.kind === 'planned' && c.beats.beats.some((b) => b.voice)
  if (!files.length && !lines) return null
  const what = [...files, ...(lines ? ['voice lines in the planned beats'] : [])].join(' and ')
  return `voice.mode is free, which has no written lines, and the folder has ${what}`
}

const asOf = (stage, why) => ({ ...stage, state: 'failed', by: 'owner', why })

/** A gate stands on these two, so the owner's word on a failed one lets it run again; it never stands in for the file. */
export const RETRY_ONLY = new Set(['brief', 'data'])

/** The stages that need the owner after two failed tries or a run at the wrong effort; skipped and accepted ones from the baseline. */
function applyState(stage, { state, baseline }) {
  const was = LEGACY[stage.id]
  const old = was ? { id: was, hash: stage.legacyHash } : null
  const skippedIds = arr(baseline?.skipped)
  if ((skippedIds.includes(stage.id) || (old && skippedIds.includes(old.id))) && !stage.evidence && !DONE.has(stage.state)) return { ...stage, state: 'skipped', why: 'before the flow was switched on' }
  if (!DONE.has(stage.state) && settledBefore(stage, baseline)) return { ...stage, state: 'done', by: 'agent', why: 'the video was exported before the flow was switched on' }
  const said = state?.accepted?.[stage.id] ?? (old && state?.accepted?.[old.id]?.hash === old.hash ? { ...state.accepted[old.id], hash: stage.hash } : undefined)
  if (!DONE.has(stage.state) && said?.hash === stage.hash && !RETRY_ONLY.has(stage.id)) return { ...stage, state: 'done', why: `the owner accepted it as it is (${stage.why})` }
  const took = baseline?.accepted?.[stage.id] === stage.hash || (old && baseline?.accepted?.[old.id] === old.hash)
  if (['stale', 'missing'].includes(stage.state) && stage.evidence && took) return { ...stage, state: 'done', why: `as it was when accepted (${stage.why})` }
  const m = state?.mismatch?.[stage.id]
  if (m) return asOf(stage, m.line ?? 'it ran at the wrong effort')
  const since = RETRY_ONLY.has(stage.id) ? Date.parse(said?.at ?? '') || 0 : 0
  const runs = arr(state?.runs).filter((r) => r.stage === stage.id && r.end && Date.parse(r.end) > since)
  const last = runs.at(-1)
  const bad = runs.filter((r) => r.ok === false && r.hash === stage.hash)
  if (!DONE.has(stage.state) && stage.by === 'agent' && last && last.ok === false && bad.length >= 2) return asOf(stage, `tried twice with the same inputs and not done: ${last.why ?? stage.why}`)
  return stage
}

/**
 * The judge comes before the owner: a stage waiting for the owner's pick waits for the judge's scores first, and a stage
 * whose options changed after judging (a rewrite, a re-pointed ref after recording) is stale. A stage picked before the
 * judge existed, with no judgment at all, is reopened after applyState by reopenUnruled (rules-check.mjs).
 */
function judgedGate(id, s, c) {
  if (!JUDGED[id] || s.broken || !['owner', 'done'].includes(s.state)) return s
  for (const step of JUDGED[id]) {
    const j = judgmentStatus({ root: c.root, config: c.config, step, foundationRoot: c.foundationRoot })
    if (j.state === 'none' || (j.state === 'fresh' && !j.problems.length)) continue
    if (s.state === 'done' && j.state !== 'stale') continue
    const how = j.state === 'fresh' ? `the yt:judge agent for the ${j.step} step drops or rewrites it` : (j.how ?? JUDGE_HOW(step))
    return { ...s, state: j.state === 'missing' ? 'missing' : 'stale', by: 'agent', why: j.problems[0].replace(`: ${JUDGE_HOW(step)}`, ''), how, evidence: j.state === 'missing' ? s.evidence : true }
  }
  return s.state === 'owner' && JUDGED[id].some((step) => judgmentStatus({ root: c.root, config: c.config, step, foundationRoot: c.foundationRoot }).state === 'fresh')
    ? { ...s, how: `${s.how ? `${s.how}; ` : ''}show every option in full with its score (yt rules judgment ${[...new Set(JUDGED[id].map((x) => splitStep(x).step))].join(', ')})` }
    : s
}

/** Every stage in order. Never throws: a file that cannot be read makes its stage the owner's, with the file named. */
/** rulesDir: the rules bank a done stage is held against (reopenUnruled); null leaves done stages as their files say. */
export function readStages({ root, config, state = null, baseline = null, now = Date.now(), foundationRoot = FOUNDATION_ROOT, rulesDir = RULES_DIR }) {
  const c = { root, config, state, now, foundationRoot, output: outputOf(root, config), stop: recordedAt(root, config), recorded: recordedPlan(root, config) }
  const bad = {}
  const safe = (id, fn, other) => {
    try { return fn() } catch (e) { bad[id] = e.message; return other }
  }
  c.pick = safe('hook', () => readPick(root), null)
  c.beats = safe('cut', () => beatsSource(root, config), { kind: 'none', file: join(root, 'cut.json'), raw: null, beats: [], hash: sha(''), stamp: null })
  c.motion = c.beats.kind === 'cut' ? safe('cut', () => motionListFor(c.beats.file, root)?.list ?? null, null) : null
  c.conflict = voiceConflict(c)
  const all = hashes(c)
  let order = ORDER
  if (c.beats.kind === 'planned' && (!isFree(config) || c.conflict)) {
    const rest = ORDER.filter((id) => !['style', 'draft', 'lines'].includes(id))
    rest.splice(rest.indexOf('record'), 0, 'style', 'draft', 'lines')
    order = rest
  }
  if (scenarioOf(config)) order = order.filter((id) => !ANIMATED_SKIP.includes(id))
  else order = order.filter((id) => id !== 'scenario')
  if (config?.voice?.mode === 'none') order = order.filter((id) => !VOICELESS_SKIP.includes(id))
  return order.map((id) => {
    let s
    try {
      s = bad[id] ? owner(bad[id], 'fix the file', { broken: true }) : judgedGate(id, READ[id]({ ...c, hash: all[id] }), c)
    } catch (e) {
      s = owner(e.message, 'fix the file', { broken: true })
    }
    const stage = { id, title: TITLES[id], doneAt: null, ...s, hash: all[id], ...(LEGACY[id] ? { legacyHash: all[LEGACY[id]] } : {}) }
    const applied = applyState(stage, { state, baseline })
    return rulesDir ? reopenUnruled(applied, { root, config, rulesDir, foundationRoot, baseline }) : applied
  })
}

/** The first stage with something left, or null. */
export const nextStep = (stages) => stages.find((s) => !DONE.has(s.state)) ?? null

/** readStages for a folder whose config is loaded, or null when the flow is off there. */
export const flowStages = (args) => (flowOf(args.config) ? readStages(args) : null)
