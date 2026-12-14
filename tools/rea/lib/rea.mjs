// Builds, checks and extends a rea package: someone else's video taken apart into layers an agent reads story first.
// Ideas from rea-video (Apache-2.0, github.com/JuneYaooo/rea-video); no code is copied.
//
//   build  study the video (yt study), then the transcript, the sheets, the hints, timeline.md, VIDEO.md, reader-brief.md
//   check  the reader's beats.json against the package; on a pass, video/story.md
//   craft  rea-video's own CLI on the package's video, when it is installed
// The package lives at <study dir>/rea/, under the output base. Never inside a git repo.
import fs from 'node:fs'
import path from 'node:path'

import { insideGit, isUrl, study } from '../../study/lib/study.mjs'
import { storyMd, validateBeats } from './beats.mjs'
import { findReaVideo, INSTALL_NOTE, runCraft } from './craft.mjs'
import { burstsFromSeries, holdHints, loudSeries, mergeHints, silencesFromSeries } from './hints.mjs'
import { readerBrief, timelineMd, videoMd } from './package.mjs'
import { makeSheets, pickSheetTimes, sheetCount, sheetPlan, tileRef } from './sheets.mjs'
import { fetchSubs, readTranscript, savedSubs, sideSubs, videoIdOf } from './transcript.mjs'

export const DEFAULTS = {
  sheetMinutes: 4, tileCols: 6, tileRows: 4, tileWidth: 320, changeShare: 0.5, minTileGapSec: 1.5, afterCutSec: 0.3, font: null,
  hints: { windowSec: 10, stepSec: 0.1, burstRiseDb: 9, burstMinDb: -40, burstMinSec: 0.3, burstMergeSec: 1, silenceDb: -55, silenceMinSec: 2.5, holdSec: 20 },
  check: { firstBeatBySec: 30, overlapSec: 1, endSlackSec: 0.5 },
}

/** The rea settings: the defaults under the config's `rea` section. */
export function reaConfig(config = {}) {
  const c = config.rea ?? {}
  return { ...DEFAULTS, ...c, hints: { ...DEFAULTS.hints, ...(c.hints ?? {}) }, check: { ...DEFAULTS.check, ...(c.check ?? {}) } }
}

const r2 = (n) => Math.round(n * 100) / 100
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2) + '\n')
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

/** The package's files in one object: { meta, transcript, plan, hints }. Throws when the folder is not a package. */
export function loadPackage(dir) {
  const metaPath = path.join(dir, 'rea.json')
  if (!fs.existsSync(metaPath)) throw new Error(`${dir} is not a rea package (no rea.json); make one with yt rea <url|file>`)
  return {
    meta: readJson(metaPath),
    transcript: readJson(path.join(dir, 'transcript.json')).lines,
    plan: readJson(path.join(dir, 'sheets', 'sheets.json')).sheets,
    hints: readJson(path.join(dir, 'hints.json')).hints,
  }
}

/** Rewrites VIDEO.md from rea.json and what is on disk now. */
export function writeVideoMd(dir, meta, plan, hints) {
  const card = {
    ...meta.card,
    hasBeats: fs.existsSync(path.join(dir, 'beats.json')),
    hasStory: fs.existsSync(path.join(dir, 'video', 'story.md')),
    hasCraft: fs.existsSync(path.join(dir, 'craft')) && fs.readdirSync(path.join(dir, 'craft')).length > 0,
  }
  fs.writeFileSync(path.join(dir, 'VIDEO.md'), videoMd(card, { sheets: plan.length, hints: hints.length }))
  return card
}

/**
 * Builds the package. source: a URL or a local file. base: the study folder (never inside a git repo).
 * Seams for tests: studyFn, subsFn (url, id, dir) -> vtt path or null, savedDirs (folders of subtitles yt outliers saved, tried when subsFn finds none), levelsFn (file) -> level series.
 * Returns { dir, name, card, sheets, labelled, hints, lines, why }.
 */
export function build(source, { base, config = {}, recording = () => false, studyFn = study, subsFn = fetchSubs, levelsFn = loudSeries, savedDirs = [], log = () => {} } = {}) {
  const o = reaConfig(config)
  if (insideGit(base)) throw new Error(`${base} is inside a git repo; reference videos go in the output area, never in a repo`)
  log('studying the cut')
  const st = studyFn(source, { base, recording })
  const duration = st.stats.durationSec
  const shots = st.shots.map((s) => ({ start: r2(s.start), len: r2(s.len) }))
  const dir = path.join(st.dir, 'rea')
  fs.mkdirSync(path.join(dir, 'video'), { recursive: true })

  log('reading the transcript')
  let vtt = isUrl(source) ? subsFn(source, st.name, path.join(st.dir, 'subs')) : sideSubs(st.file)
  if (!vtt) {
    const saved = savedSubs(videoIdOf(isUrl(source) ? source : '') ?? st.name, savedDirs)
    if (saved) {
      vtt = saved.file
      log(`yt-dlp found no subtitles; using the ones yt outliers saved: ${saved.file}`)
    }
  }
  const { lines, why } = readTranscript(vtt, duration)
  writeJson(path.join(dir, 'transcript.json'), { source: vtt, why, lines })

  log('making the sheets')
  const sheets = sheetCount(duration, o.sheetMinutes)
  const perSheet = o.tileCols * o.tileRows
  const total = Math.max(1, Math.min(sheets * perSheet, Math.floor(duration / o.minTileGapSec)))
  const times = pickSheetTimes(duration, shots, { total, changeShare: o.changeShare, minGap: o.minTileGapSec, afterCut: o.afterCutSec })
  const plan = sheetPlan(times, Math.ceil(times.length / perSheet))
  const { labelled } = makeSheets(st.file, path.join(dir, 'sheets'), plan, { cols: o.tileCols, rows: o.tileRows, tileWidth: o.tileWidth, font: o.font })
  writeJson(path.join(dir, 'sheets', 'sheets.json'), { labelled, sheets: plan.map((s) => ({ ...s, tiles: s.tiles.map((t) => ({ ...t, ref: tileRef(s.sheet, t.n) })) })) })

  log('listing the hints')
  const series = levelsFn(st.file)
  const hints = mergeHints(burstsFromSeries(series, o.hints), silencesFromSeries(series, o.hints), holdHints(shots, o.hints))
  writeJson(path.join(dir, 'hints.json'), { note: 'places to look at, never beats', settings: o.hints, hints })

  fs.writeFileSync(path.join(dir, 'video', 'timeline.md'), timelineMd(shots, lines, hints, { name: st.name }))
  fs.writeFileSync(path.join(dir, 'reader-brief.md'), readerBrief({ name: st.name, durationSec: duration, firstBeatBySec: o.check.firstBeatBySec }))
  const meta = {
    name: st.name,
    file: st.file,
    card: { title: st.name, source: isUrl(source) ? source : st.file, durationSec: duration, cuts: st.stats.cuts, medianShotSec: st.stats.medianShotSec, hasTranscript: lines.length > 0 },
    check: o.check,
  }
  writeJson(path.join(dir, 'rea.json'), meta)
  const card = writeVideoMd(dir, meta, plan, hints)
  return { dir, name: st.name, card, sheets: plan.length, labelled, hints: hints.length, lines: lines.length, why }
}

/** Checks beats.json in a package. On a pass writes video/story.md and refreshes VIDEO.md. Returns { ok, errors, warnings, story }. */
export function check(dir) {
  const pkg = loadPackage(dir)
  const beatsPath = path.join(dir, 'beats.json')
  if (!fs.existsSync(beatsPath)) return { ok: false, errors: ['no beats.json yet; the reader writes it (see reader-brief.md)'], warnings: [], story: null }
  let beats
  try {
    beats = readJson(beatsPath)
  } catch (e) {
    return { ok: false, errors: [`beats.json does not parse: ${e.message}`], warnings: [], story: null }
  }
  const { errors, warnings } = validateBeats(beats, { duration: pkg.meta.card.durationSec, transcript: pkg.transcript, plan: pkg.plan, hints: pkg.hints }, pkg.meta.check)
  const storyPath = path.join(dir, 'video', 'story.md')
  if (errors.length) {
    // a story from an older, passing beats.json would now be wrong
    fs.rmSync(storyPath, { force: true })
    writeVideoMd(dir, pkg.meta, pkg.plan, pkg.hints)
    return { ok: false, errors, warnings, story: null }
  }
  fs.writeFileSync(storyPath, storyMd(beats, { name: pkg.meta.name, duration: pkg.meta.card.durationSec }))
  writeVideoMd(dir, pkg.meta, pkg.plan, pkg.hints)
  return { ok: true, errors, warnings, story: storyPath }
}

/** Runs rea-video on the package's video. Throws the install note when it is not installed. Returns { dir }. */
export function craft(dir, { recording = () => false, find = findReaVideo, run = runCraft } = {}) {
  const pkg = loadPackage(dir)
  if (recording()) throw new Error('OBS is recording; rea-video is a heavy job and would make the recording stutter. Run it after yt rec stop.')
  const bin = find()
  if (!bin) throw new Error(INSTALL_NOTE)
  if (!fs.existsSync(pkg.meta.file)) throw new Error(`the video ${pkg.meta.file} is gone; run yt rea on the source again`)
  const r = run(bin, pkg.meta.file, dir)
  writeVideoMd(dir, pkg.meta, pkg.plan, pkg.hints)
  return r
}
