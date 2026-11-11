// The story numbers for a cut, assembled in one place so yt cut story and the storyboard page agree.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beatReadText } from '../../core/lib/reading.mjs'
import { verifyDir } from '../verify.mjs'
import { readCut } from './cut.mjs'
import { shotText } from './honesty.mjs'
import { motionListFor } from './shot-beats.mjs'
import { analyzeStory } from './story.mjs'
import { timelineStarts } from './timeline.mjs'

// The OCR text of each voiced clip from the last yt cut verify. Empty before the first run or when the file does not parse.
function ocrTextFor(config, file) {
  const r = join(verifyDir(config, file), 'report.json')
  if (!existsSync(r)) return {}
  try {
    const rows = JSON.parse(readFileSync(r, 'utf8'))
    return Object.fromEntries(rows.filter(x => x.ocrText !== undefined).map(x => [x.beat, x.ocrText]))
  } catch {
    return {}
  }
}

/**
 * Runs the story checks on a raw cut list. Returns { result, starts, shots }: result is what analyzeStory returns,
 * starts is the timeline start of each beat, shots is the motion list's shots. Throws when the cut does not read.
 */
export function analyzeCut(raw, { config, file, root }) {
  let starts
  try {
    starts = timelineStarts(readCut(raw, { config }))
  } catch (e) {
    throw new Error(`${e.message}\nrun yt cut lint first`)
  }
  const shots = motionListFor(file, root)?.list?.shots ?? []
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
  const result = analyzeStory(raw, { ...config.story, starts, shownText, readText })
  return { result, starts, shots }
}
