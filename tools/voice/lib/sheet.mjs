// The sheet before the voice: per beat, what is on screen, the facts and the owner's messages. In lines mode it is the script
// writer's input, with the room each beat has; in free mode it is a talking sheet, with prompts and no lines to read.
// The facts come from voice-facts.json in the video folder: { "<beat label>": [{ id, text, source, kind? }], "mustSay": [...], "silent": [...] }.
import { readCut } from '../../roughcut/lib/cut.mjs'
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs'
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs'

const shownText = (b) => [b.label, b.scene, b.note, b.held, b.about, b.verify, b.namesShown].flat().filter((x) => typeof x === 'string').join(' ')

/** Words a second that still sound like talk, not reading: the room a video with no voice style gets. A style's wpm.max sets its own. */
export const WORDS_PER_SEC = 2.3
const PROMPTS = 3

/**
 * [{ beat, label, start, sec, len, wps, maxWords, scene, note, picture, voice, ownSound, covered, silent, facts }]; throws on a beat with no label or a label
 * used twice. silent: the source of the facts' silent entry for the beat (a wordless beat on purpose), else null. A run-on line (voiceSpan) has the time of every beat it runs over; those beats are covered and take no line.
 * len is the beat's own length (sec is the whole run-on group's), wps the words a second the room is made from. picture is everything the cut says is on screen while the line runs.
 */
export function sheetBeats(raw, config, facts, { wordsPerSec = WORDS_PER_SEC } = {}) {
  const seen = new Set()
  ;(raw.beats ?? []).forEach((b, i) => {
    if (!b?.label) throw new Error(`beat ${i + 1} has no label`)
    if (seen.has(b.label)) throw new Error(`two beats are labelled "${b.label}": facts and drafts go by label, so rename one`)
    seen.add(b.label)
  })
  const starts = timelineStarts(readCut(raw, { config }))
  const runs = voiceRuns(raw.beats)
  const silent = new Map(silentOf(facts).map((x) => [x.beat, x.source]))
  const per = beatFacts(facts)
  return raw.beats.map((b, i) => {
    const covered = runs.owner[i] >= 0 && runs.owner[i] !== i
    const end = runs.groupEnd[i] >= 0 ? runs.groupEnd[i] : i
    const sec = starts[end].end - starts[i].start
    return {
      beat: i + 1, label: b.label, start: starts[i].start, sec, len: starts[i].end - starts[i].start, wps: wordsPerSec, maxWords: Math.floor(sec * wordsPerSec + 1e-6),
      scene: b.scene ?? '', note: b.note ?? '', picture: raw.beats.slice(i, end + 1).map(shownText).join(' '), voice: b.voice ?? '', ownSound: b.ownSound === true, covered, silent: silent.get(b.label) ?? null, facts: per[b.label] ?? [],
    }
  })
}

/** The key in voice-facts.json that holds the lines the voice must say, not a beat's facts. */
export const MUST_SAY = 'mustSay'

/** The key in voice-facts.json that holds the beats left wordless on purpose: [{ beat, source }]. */
export const SILENT = 'silent'

/** The facts per beat label, without the must-say and silent lists. */
export const beatFacts = (facts) => Object.fromEntries(Object.entries(facts ?? {}).filter(([k]) => k !== MUST_SAY && k !== SILENT))

/** The lines the voice must say: [{ beat, say, exact, source }], exact false when not given. */
export const mustSayOf = (facts) => (Array.isArray(facts?.[MUST_SAY]) ? facts[MUST_SAY] : []).map((m) => ({ ...m, exact: m.exact === true }))

/** The beats left wordless on purpose: [{ beat, source }]. */
export const silentOf = (facts) => (Array.isArray(facts?.[SILENT]) ? facts[SILENT] : []).map((x) => ({ beat: x.beat, source: x.source }))

/** The errors of the silent list: a must-say line on a silent beat. yt voice live refuses a facts file with one. */
export function silentErrors(facts) {
  const silent = new Set(silentOf(facts).map((x) => x.beat))
  return mustSayOf(facts).filter((m) => silent.has(m.beat)).map((m) => `a must-say line for "${m.beat}", which is silent on purpose (voice-facts.json "silent"): drop one of the two`)
}

/** Problems the schema can't see: an id used twice, facts or a must-say line for a beat the cut does not have. */
export function factProblems(facts, labels) {
  const out = []
  const ids = new Set()
  const per = beatFacts(facts)
  for (const list of Object.values(per)) for (const f of list) {
    if (ids.has(f.id)) out.push(`fact id "${f.id}" is used twice`)
    ids.add(f.id)
  }
  for (const l of Object.keys(per)) if (!labels.includes(l)) out.push(`facts for "${l}", which is not a beat`)
  for (const m of mustSayOf(facts)) if (!labels.includes(m.beat)) out.push(`a must-say line for "${m.beat}", which is not a beat`)
  const silent = new Set()
  for (const x of silentOf(facts)) {
    if (!labels.includes(x.beat)) out.push(`a silent entry for "${x.beat}", which is not a beat`)
    if (silent.has(x.beat)) out.push(`"${x.beat}" is listed twice as silent`)
    silent.add(x.beat)
    if ((per[x.beat] ?? []).length) out.push(`facts for "${x.beat}", which is silent on purpose: they are never said`)
  }
  out.push(...silentErrors(facts))
  if (labels.includes(SILENT)) out.push(`a beat is labelled "${SILENT}", the key of the silent list in voice-facts.json: rename it`)
  if (labels.includes(MUST_SAY)) out.push(`a beat is labelled "${MUST_SAY}", the key of the must-say list in voice-facts.json: rename it`)
  return out
}

/** The owner's spoken sample: the quoted paragraph under "## The model" in the channel's voice.md, or null. */
export function sampleFrom(voiceMd) {
  const part = String(voiceMd ?? '').split(/^## The model\s*$/m)[1]?.split(/^## /m)[0]
  return part?.match(/^"([\s\S]+?)"\s*$/m)?.[1] ?? null
}

/** A fact that is the owner's own message. */
export const ownWords = (f) => f.kind === 'owner'
const isOwner = ownWords

export function sheetText(beats, { free = false, sample = null } = {}) {
  const head = free
    ? ['# Talking sheet', '', 'Talk over the picture in your own words. These are prompts, not lines to read.']
    : ['# Voice sheet', '', 'The writer\'s input. Only these facts can be said. An owner fact is the owner\'s own message.']
  if (sample && !free) head.push('', '## How the owner talks', '', sample)
  const body = beats.map((b) => {
    const room = free ? `${b.sec.toFixed(1)} s` : `${b.sec.toFixed(1)} s, up to ${b.maxWords} words`
    const out = ['', `## ${fmtTimeline(b.start)} ${b.label} (${room})`, '']
    if (b.scene || b.note) out.push(`On screen: ${[b.scene, b.note].filter(Boolean).join(', ')}`)
    if (b.ownSound) return [...out, 'Plays its own sound: no voice here.']
    if (b.silent) return [...out, `Silent on purpose (${b.silent}): no voice here.`]
    if (b.covered) return [...out, 'The line before runs on over this beat.']
    if (b.voice && !free) out.push(`Voice now: ${b.voice}`)
    if (!b.facts.length) return [...out, 'no facts yet']
    if (free) {
      const all = [...b.facts.filter(isOwner), ...b.facts.filter((f) => !isOwner(f))].map((f) => (isOwner(f) ? `you wrote "${f.text}"` : f.text))
      const rest = all.slice(PROMPTS)
      return [...out, ...all.slice(0, PROMPTS).map((t) => `- say: ${t}`), ...(rest.length ? [`also: ${rest.join('; ')}`] : [])]
    }
    return [...out, ...b.facts.map((f) => (isOwner(f) ? `- owner, ${f.id}: "${f.text}" (${f.source})` : `- ${f.id}: ${f.text} (${f.source})`))]
  })
  return `${[...head, ...body.flat()].join('\n')}\n`
}
