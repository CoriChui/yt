// The story numbers for a cut, assembled in one place so yt cut story and the storyboard page agree.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beatReadText } from '../../core/lib/reading.mjs'
import { isFree, readFreeMap, voiceFromPhrases, warnOnly } from '../../core/lib/free-voice.mjs'
import { verifyDir } from '../verify.mjs'
import { readCut } from './cut.mjs'
import { shotText } from './honesty.mjs'
import { motionFileFor, motionListFor } from './shot-beats.mjs'
import { capturePaths, readCards } from '../../capture/lib/store.mjs'
import { analyzeStory, storyOptions } from './story.mjs'
import { timelineStarts } from './timeline.mjs'
import { voiceoverScript } from '../../audio/lib/script.mjs'
import { realVoiceIntervals } from './voice-real.mjs'

// One warning line on stderr: a broken input is said once, never skipped silently.
function warn(file, why) {
  console.error(`yt cut story: ${file} ${why}; carrying on without it`)
}

const BRIEF_TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'templates', 'project', 'brief.md')

// The spine of a brief: the heading of each section and the name a warning gives it.
const SPINE = [['The question', 'the question'], ['The goal', 'the goal'], ['The turn', 'the turn'], ['Ending', 'the payoff']]
// Guidance text earlier templates had in a spine section, so a brief made from one is still read as unanswered.
const PAST_GUIDANCE = { Ending: ['The artifact in use, one short close, then a wordless tail.'] }

const norm = text => text.split('\n').map(l => l.trimEnd()).join('\n').trim()

/** The `## ` sections of a markdown file: { heading: body }, bodies trimmed. */
export function briefSections(text) {
  const out = {}
  let cur = null
  for (const line of text.split('\n')) {
    const m = line.match(/^##\s+(.+?)\s*$/)
    if (m) { cur = m[1]; out[cur] = []; continue }
    if (cur) out[cur].push(line)
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, norm(v.join('\n'))]))
}

/**
 * The spine sections of the video's brief.md that are still unanswered: missing, empty, or holding only the template's
 * own guidance (this template's or an earlier one's). Names like 'the question'. A video with no brief.md gives [].
 */
export function unansweredSpine(root, template = BRIEF_TEMPLATE) {
  const f = join(root ?? '', 'brief.md')
  if (!root || !existsSync(f)) return []
  const mine = briefSections(readFileSync(f, 'utf8'))
  const tpl = existsSync(template) ? briefSections(readFileSync(template, 'utf8')) : {}
  return SPINE.filter(([h]) => {
    const body = mine[h]
    if (!body) return true
    return [tpl[h], ...(PAST_GUIDANCE[h] ?? [])].some(g => g && body === g)
  }).map(([, name]) => name)
}

const whyBroken = e => (e instanceof SyntaxError ? 'is not valid JSON' : `could not be read (${e.message})`)

// The OCR text of each voiced clip from the last yt cut verify. Empty before the first run or when the file is broken.
function ocrTextFor(config, file) {
  const r = join(verifyDir(config, file), 'report.json')
  if (!existsSync(r)) return {}
  let rows
  try {
    rows = JSON.parse(readFileSync(r, 'utf8'))
  } catch (e) {
    warn(r, whyBroken(e))
    return {}
  }
  if (!Array.isArray(rows)) {
    warn(r, 'is not valid: expected a list of rows')
    return {}
  }
  return Object.fromEntries(rows.filter(x => x?.ocrText !== undefined).map(x => [x.beat, x.ocrText]))
}

// The motion shots of the cut. A motion.json that does not read or parse is warned about, then ignored.
function motionShotsFor(file, root) {
  const found = motionListFor(file, root)
  if (found) return found.list.shots ?? []
  const f = motionFileFor(file, root)
  if (!f) return []
  try {
    JSON.parse(readFileSync(f, 'utf8'))
    warn(f, 'is not valid: expected an object')
  } catch (e) {
    warn(f, whyBroken(e))
  }
  return []
}

/**
 * Runs the story checks on a raw cut list. Returns { result, starts, shots }: result is what analyzeStory returns,
 * starts is the timeline start of each beat, shots is the motion list's shots. Throws when the cut does not read.
 * A motion.json or report.json that is broken is named on stderr and left out.
 */
export function analyzeCut(raw, { config, file, root, final = false }) {
  let starts
  try {
    starts = timelineStarts(readCut(raw, { config }))
  } catch (e) {
    throw new Error(`${e.message}\nrun yt cut lint first`)
  }
  const shots = motionShotsFor(file, root)
  const ocr = ocrTextFor(config, file)
  const beats = raw.beats ?? []
  // what the picture draws besides the cut list's own fields: motion shot text and the text OCR read in the clips
  const shownText = {}
  const readText = {}
  beats.forEach((b, i) => {
    const n = i + 1
    shownText[n] = `${shotText(shots, n, { beats, media: raw.media })} ${ocr[n] ?? ''}`
    readText[n] = beatReadText(b, n, shots, { beats, media: raw.media })
  })
  // free take: the trimmed transcript is the voice, read by picture time, and the checks only warn (voice.mode "free")
  const freeMap = isFree(config) ? readFreeMap(config) : null
  const spoken = freeMap ? voiceFromPhrases(raw, starts, freeMap) : raw
  // the capture cards, when a beat replays one: a replayOf naming no card is said, and card order is the cards' order
  const cardIds = beats.some(b => b?.replayOf) && root ? readCards(capturePaths(config, root)).map(c => c.id) : null
  // the pace check is yt audio script's own (audio.maxWpm), so the cue sheet and the story check agree on a squeezed line
  const maxWpm = config.audio?.maxWpm ?? 180
  let tooFast = []
  try {
    tooFast = voiceoverScript(spoken, { maxWpm, config }).lines.filter(l => l.flags.includes('too fast')).map(l => ({ n: l.beat, words: l.words, sec: l.length, wpm: l.wpm }))
  } catch {
    // a cut that does not read was refused above; a free-take voice that does not time is left to yt audio script
  }
  // the heard words of each line on the timeline, when the voice is timed; the estimate stays for any beat without one
  const voiceReal = freeMap ? null : realVoiceIntervals(raw, { config, root })
  const found = analyzeStory(spoken, { ...storyOptions(config), starts, voiceReal, shownText, readText, cardIds, tooFast, maxWpm, voiceWpm: config.preview?.voice?.wpm, voiceLead: config.audio?.lead, final })
  const result = isFree(config) ? warnOnly(found) : found
  // a cut that grows with no brief behind it is how a story drifts: say so, never block
  const open = unansweredSpine(root)
  if (open.length) {
    result.findings.push({ rule: 'brief-template', level: 'warn', beats: [], detail: `brief.md has no answer yet for ${open.join(', ')}. Fill ${open.length === 1 ? 'it' : 'them'} in so later changes have a spine to check against` })
  }
  return { result, starts, shots }
}
