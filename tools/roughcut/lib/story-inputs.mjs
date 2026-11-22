// The story numbers for a cut, assembled in one place so yt cut story and the storyboard page agree.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beatReadText } from '../../core/lib/reading.mjs'
import { isFree, readFreeMap, voiceFromPhrases, warnOnly } from '../../core/lib/free-voice.mjs'
import { verifyDir } from '../verify.mjs'
import { readCut } from './cut.mjs'
import { shotText } from './honesty.mjs'
import { motionFileFor, motionListFor } from './shot-beats.mjs'
import { analyzeStory, storyOptions } from './story.mjs'
import { timelineStarts } from './timeline.mjs'

// One warning line on stderr: a broken input is said once, never skipped silently.
function warn(file, why) {
  console.error(`yt cut story: ${file} ${why}; carrying on without it`)
}

const BRIEF_TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'templates', 'project', 'brief.md')

// The text below the title line, with trailing spaces gone, so a brief yt init wrote compares equal to the template.
const body = text => text.split('\n').slice(1).map(l => l.trimEnd()).join('\n').trim()

// Fingerprints of earlier versions of templates/project/brief.md, so a video made from an older template is still
// caught. When the template changes, add the old version's: sha256 of its body, first 16 hex characters.
const PAST_TEMPLATES = new Set(['d4b485c64c6cbc44', 'bd47b5328819a4a6', 'ab7701e7747e55a6', 'cf4b17e13562327c'])
export const briefFingerprint = text => createHash('sha256').update(body(text)).digest('hex').slice(0, 16)

/** True when the video's brief.md is still a template yt init copied (this one or an earlier one). No brief.md: false. */
export function briefIsTemplate(root, template = BRIEF_TEMPLATE) {
  const f = join(root ?? '', 'brief.md')
  if (!root || !existsSync(f)) return false
  const mine = readFileSync(f, 'utf8')
  if (PAST_TEMPLATES.has(briefFingerprint(mine))) return true
  return existsSync(template) && body(mine) === body(readFileSync(template, 'utf8'))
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
export function analyzeCut(raw, { config, file, root }) {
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
    shownText[n] = `${shotText(shots, n)} ${ocr[n] ?? ''}`
    readText[n] = beatReadText(b, n, shots)
  })
  // free take: the trimmed transcript is the voice, read by picture time, and the checks only warn (voice.mode "free")
  const freeMap = isFree(config) ? readFreeMap(config) : null
  const spoken = freeMap ? voiceFromPhrases(raw, starts, freeMap) : raw
  const found = analyzeStory(spoken, { ...storyOptions(config), starts, shownText, readText })
  const result = isFree(config) ? warnOnly(found) : found
  // a cut that grows with no brief behind it is how a story drifts: say so, never block
  if (briefIsTemplate(root)) {
    result.findings.push({ rule: 'brief-template', level: 'warn', beats: [], detail: 'brief.md is still the template. Answer its questions (the question, the goal, the turn, the payoff) so later changes have a spine to check against' })
  }
  return { result, starts, shots }
}
