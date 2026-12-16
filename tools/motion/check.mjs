// yt motion check <motion.json> [--only a,b] [--width 640]
//
// Phone check for rendered shots: takes frames from each render at a quarter, half, three quarters
// and the end, shrinks them to a phone's in-feed size (640 px wide by default), and reads them with
// on-device OCR. Every text the shot's props put on screen must be read back from at least one of
// them (a slip of one letter in eight is allowed); anything that can't is listed as too small or too
// busy for a phone. Lists that reveal unevenly are listed too.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { ocrImages } from '../roughcut/lib/ocr.mjs'
import { norm } from '../roughcut/lib/verify.mjs'
import { bunchedReveals } from './lib/reveals.mjs'
import { profileFile } from './lib/cache.mjs'
import { openList } from './render.mjs'
import { shownTexts } from '../core/lib/reading.mjs'
import { DEFAULT_QA } from '../roughcut/lib/qa-config.mjs'
import { markProblems } from './lib/marks.mjs'
import { checkCameraMoves } from '../roughcut/lib/qa-camera-moves.mjs'
import { checkMarksFootage } from '../roughcut/lib/qa-marks-footage.mjs'
import { checkLossMarks } from '../roughcut/lib/qa-loss-marks.mjs'
import { designLayoutFlags } from '../roughcut/lib/qa-layout.mjs'

export { shownTexts }

/** Edit distance between `want` and the closest stretch of `text` (Levenshtein, substring form). */
export function closest(want, text) {
  let prev = new Array(text.length + 1).fill(0)
  for (let i = 1; i <= want.length; i++) {
    const cur = [i]
    for (let j = 1; j <= text.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (want[i - 1] === text[j - 1] ? 0 : 1))
    prev = cur
  }
  return Math.min(...prev)
}

// letters and digits only, in any script: OCR often drops a period or reads an apostrophe as a quote
const bare = s => norm(s).replace(/[^\p{L}\p{N}]+/gu, '')

/** The texts OCR did not read back from the lines it found (a slip of one letter in eight is allowed). */
export function notRead(texts, lines) {
  const all = bare(lines.join(' '))
  return texts.filter(t => closest(bare(t), all) > Math.floor(bare(t).length / 8))
}

export async function main(args) {
  if (!args[0]) throw new Error('usage: yt motion check <motion.json> [--only a,b] [--width 640] [--final]')
  const opt = (n, d) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : d)
  const only = opt('--only') ? opt('--only').split(',') : null
  const width = Number(opt('--width', 640))
  const { list, out, config } = openList(path.resolve(args[0]))
  const profile = args.includes('--final') ? 'final' : 'draft'
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-motion-check-'))
  let bad = 0
  // camera moves and X loss marks come from the data, so they need no render
  const picked = list.shots.filter(s => !only || only.includes(s.name))
  const th = { ...DEFAULT_QA, ...(config.qa ?? {}) }
  const items = picked.map(shot => ({ beat: shot.beat ?? shot.name, shot }))
  for (const f of [...checkCameraMoves(items, list.defaults ?? {}, th.cameraMoves), ...checkLossMarks(items, list.defaults ?? {}, th.lossMarks), ...checkMarksFootage(items, list.defaults ?? {}, th.marksFootage, { root: path.dirname(path.resolve(args[0])) })]) {
    bad++
    console.log(`  ${f.rule}: ${f.evidence}`)
  }
  // marks are opt-in: each says why, and a ring is for a building (warnings, not failures)
  for (const shot of picked) for (const f of markProblems(shot)) console.log(`  warn ${f.rule}: ${f.evidence}`)
  try {
    for (const shot of list.shots) {
      if (only && !only.includes(shot.name)) continue
      const file = profileFile(path.join(out, `${shot.name}.mp4`), profile)
      if (!fs.existsSync(file)) {
        console.log(`  ${shot.name}: no render`)
        continue
      }
      for (const f of designLayoutFlags(file, { beat: shot.beat ?? shot.name, name: shot.name })) {
        bad++
        console.log(`  ${shot.name}: ${f.rule}: ${f.evidence}`)
      }
      const props = { ...(list.defaults?.[shot.composition ?? 'Card'] ?? {}), ...shot.props }
      const texts = shownTexts(props)
      for (const b of bunchedReveals(props)) {
        bad++
        console.log(`  ${shot.name}: reveals bunch up in ${b.path || 'props'}: at ${b.times.join(', ')} (gaps ${b.gaps.join(', ')}, ${b.ratio}x)`)
      }
      const len = Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout)
      const pngs = [0.25, 0.5, 0.75, 0.99].map((f, k) => {
        const png = path.join(tmp, `${shot.name}-${k}.png`)
        spawnSync('ffmpeg', ['-v', 'error', '-ss', String(len * f), '-i', file, '-frames:v', '1', '-vf', `scale=${width}:-2:flags=area`, '-y', png])
        return png
      })
      const read = await ocrImages(pngs, { languages: config.privacy?.ocrLanguages ?? [], cacheDir: config.paths.cacheDir })
      const missing = notRead(texts, [...read.values()].flat())
      if (missing.length) bad++
      console.log(`  ${shot.name}: ${texts.length - missing.length}/${texts.length} readable at ${width} px${missing.length ? `; not read: ${missing.map(m => JSON.stringify(m)).join(', ')}` : ''}`)
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  return bad === 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(ok => process.exit(ok ? 0 : 1), e => { console.error(`yt motion: ${e.message}`); process.exit(1) })
}
