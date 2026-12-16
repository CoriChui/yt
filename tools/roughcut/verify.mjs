// yt cut verify: reads the frames around every clip that names text (verify) or has a voice
// line, says per clip whether the text is there, keeps the OCR text of each voiced clip for the
// line-vs-picture check, and writes proof frames. --sweep reads whole recordings for the safe
// ranges (guard 8) and refuses while OBS records.
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { isRecording } from '../../hooks/lib/context.mjs'
import { expandHome } from '../core/lib/project.mjs'
import { readCut } from './lib/cut.mjs'
import { ffmpeg as pooled } from './lib/ffpool.mjs'
import { failedRead, ocrBoxes, ocrCache } from './lib/ocr.mjs'
import { parseLeakWords, safeRanges } from './lib/safe-ranges.mjs'
import { beatWhere, fmtSource, fmtTimeline, parseTime, timelineStarts } from './lib/timeline.mjs'
import { judge, searchWindow } from './lib/verify.mjs'

function ffmpeg(argv) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...argv], { encoding: 'utf8' })
  if (r.error || r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || String(r.error)).trim()}`)
}

function durationOf(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  const d = Number(r.stdout.trim())
  if (r.status !== 0 || !Number.isFinite(d)) throw new Error(`ffprobe could not read the length of ${file}`)
  return d
}

/** OCR lines at each time in [from, to] by step, through the cache. A frame the OCR could not read has no lines and unread: true, and is never kept. */
export async function sampleText(media, from, to, step, { cache, languages, jobs, tmp, cacheDir }) {
  const times = []
  for (let t = from; t <= to + 1e-9; t += step) times.push(Math.round(t * 10) / 10)
  const unread = new Set()
  if (times.some(t => cache.get(cache.key(media, t)) === undefined)) {
    const dir = fs.mkdtempSync(path.join(tmp, 'w-'))
    ffmpeg(['-ss', String(from), '-t', String(to - from + step), '-i', media, '-an', '-vf', `fps=1/${step},scale=1920:-2`, path.join(dir, '%05d.png')])
    const pngs = fs.readdirSync(dir).sort().map(f => path.join(dir, f)).slice(0, times.length)
    const boxes = await ocrBoxes(pngs, { jobs, languages, cacheDir })
    pngs.forEach((p, k) => {
      const lines = boxes.get(p)
      if (failedRead(lines)) unread.add(times[k])
      else cache.set(cache.key(media, times[k]), lines.map(l => l.text))
    })
    cache.save()
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return times.map(t => ({ t, lines: cache.get(cache.key(media, t)) ?? [], ...(unread.has(t) ? { unread: true } : {}) }))
}

/**
 * The cut list with each moved clip's in set to where its text first shows, and its out moved by the same
 * amount so the clip keeps its length. results: the verify report's rows. Returns a new cut list.
 */
export function applyMoves(raw, results) {
  const out = structuredClone(raw)
  for (const r of results.filter(x => x.status === 'moved')) {
    const b = out.beats[r.beat - 1]
    const delta = r.suggestInSec - parseTime(b.in, 'in')
    b.in = fmtSource(r.suggestInSec)
    if (b.out !== undefined) b.out = fmtSource(parseTime(b.out, 'out') + delta)
  }
  return out
}

/** What decides one clip's verdict and proof frame: the file (size, mtime), the span, the text to find, whether it is voiced, the OCR settings. */
export function beatKey(b, { stat, voiced, stepSec, searchSec, languages }) {
  const parts = [b.src, stat.size, stat.mtimeMs, b.inSec, b.durSec, b.verify ?? null, b.searchSec ?? null, voiced, stepSec, searchSec, languages]
  return crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16)
}

export const verifyDir = (config, file) => path.join(config.paths.output, 'verify', path.basename(file).replace(/\.json$/i, ''))

export function leakWords(config, root) {
  const f = config.privacy?.leakWordsFile
  if (!f) return null
  const p = path.resolve(root, expandHome(f))
  if (!fs.existsSync(p)) throw new Error(`privacy.leakWordsFile is ${p}, but there is no such file`)
  return parseLeakWords(fs.readFileSync(p, 'utf8'))
}

export async function runVerify({ root, config, file, raw }, { only = null, write = false, sweep = false } = {}) {
  const cut = readCut(raw, { config })
  const starts = timelineStarts(cut)
  const v = config.verify
  const languages = config.privacy?.ocrLanguages ?? []
  const cache = ocrCache(path.join(config.paths.output, 'verify', 'ocr-cache.json'), { languages })
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-verify-'))
  try {
    if (sweep) return await runSweep({ root, config, cut, cache, languages, tmp })
    const outDir = verifyDir(config, file)
    const keyOf = (b, i) => {
      const media = cut.media[b.src]
      if (!fs.existsSync(media)) throw new Error(`${beatWhere(cut, i, starts)}: missing file ${media}`)
      return beatKey(b, { stat: fs.statSync(media), voiced: String(raw.beats[i].voice ?? '').trim() !== '', stepSec: v.stepSec, searchSec: v.searchSec, languages })
    }
    const reportFile = path.join(outDir, 'report.json')
    let last = []
    try { last = JSON.parse(fs.readFileSync(reportFile, 'utf8')) } catch { /* first run, or a report that cannot be read */ }
    const lastByKey = new Map(last.filter(r => r.key).map(r => [r.key, r]))
    const clips = cut.beats.map((b, i) => [b, i]).filter(([b, i]) => b.kind === 'clip' && !(only && !only.includes(i + 1)))
    const keys = new Map(clips.map(([b, i]) => [i, keyOf(b, i)]))
    // nothing changed since the last pass: the report stays as it is
    if (!only && !write && last.length === keys.size && last.every(r => keys.get(r.beat - 1) === r.key)
      && last.every(r => !r.proof || fs.existsSync(r.proof)) && fs.statSync(reportFile).mtimeMs >= fs.statSync(file).mtimeMs) {
      console.log('yt cut verify: nothing changed since the last pass, skipped')
      return last.every(r => r.status !== 'moved' && r.status !== 'missing')
    }
    // written next to the last report and put in its place at the end: a run that stops half way leaves the last report,
    // which the story check reads
    const work = `${outDir}.part`
    fs.rmSync(work, { recursive: true, force: true })
    fs.mkdirSync(work, { recursive: true })
    const results = []
    const proofs = []
    let redone = 0
    for (const [b, i] of clips) {
      const media = cut.media[b.src]
      const key = keys.get(i)
      const proofName = `${String(i + 1).padStart(2, '0')}-${b.scene || 'beat'}.jpg`
      // the same beat as last pass (same file, span and text): its verdict, OCR text and proof frame are kept, nothing is read or cut again
      const old = lastByKey.get(key)
      if (old && (!old.proof || fs.existsSync(old.proof))) {
        if (old.proof) fs.copyFileSync(old.proof, path.join(work, proofName))
        const r = { ...old, beat: i + 1, scene: b.scene, label: b.label, timeline: fmtTimeline(starts[i].start), proof: old.proof && path.join(outDir, proofName) }
        results.push(r)
        console.log(`  ${beatWhere(cut, i, starts)}  ${r.status}${r.status === 'moved' ? ` -> in ${r.suggestIn}` : ''} (kept)`)
        continue
      }
      redone++
      const voiced = String(raw.beats[i].voice ?? '').trim() !== ''
      const span = b.verify ? searchWindow(b, v.searchSec) : voiced ? { from: b.inSec, to: b.inSec + b.durSec } : null
      const samples = span ? await sampleText(media, span.from, span.to, v.stepSec, { cache, languages, jobs: v.jobs, tmp, cacheDir: config.paths.cacheDir }) : []
      const verdict = judge(b, samples)
      const inClip = samples.filter(s => s.t >= b.inSec - 1e-9 && s.t <= b.inSec + b.durSec + 1e-9)
      const at = verdict.found?.[0]?.first ?? b.inSec + Math.min(1, b.durSec / 2)
      const proof = b.verify ? path.join(outDir, proofName) : undefined
      // only a beat that names text gets a proof frame (nothing reads the others), written below all at once through the ffmpeg pool
      if (b.verify) proofs.push(pooled(['-nostdin', '-v', 'error', '-y', '-ss', String(at), '-i', media, '-frames:v', '1', '-vf', 'scale=1280:-2', '-q:v', '4', path.join(work, proofName)]))
      const r = {
        key,
        beat: i + 1, scene: b.scene, label: b.label, src: b.src, timeline: fmtTimeline(starts[i].start), source: fmtSource(b.inSec), dur: b.durSec,
        ...verdict, suggestIn: verdict.suggestIn === undefined ? undefined : fmtSource(verdict.suggestIn), suggestInSec: verdict.suggestIn,
        ocrText: voiced ? inClip.flatMap(s => s.lines).join(' ') : undefined, proof,
      }
      results.push(r)
      const extra = r.status === 'moved' ? ` -> in ${r.suggestIn}` : r.status === 'missing' ? ` (not found: ${verdict.found.filter(f => f.first === null).map(f => `"${f.text}"`).join(', ')})` : ''
      console.log(`  ${beatWhere(cut, i, starts)}  ${r.status}${extra}`)
    }
    if (!only) console.log(`  ${redone} of ${clips.length} beats changed, the rest kept from the last pass`)
    for (const r of await Promise.all(proofs)) if (r.error || r.status !== 0) throw new Error(`ffmpeg: ${(r.stderr || String(r.error)).trim()}`)
    fs.writeFileSync(path.join(work, 'report.json'), JSON.stringify(results, null, 2) + '\n')
    fs.rmSync(outDir, { recursive: true, force: true })
    fs.renameSync(work, outDir)
    const count = s => results.filter(r => r.status === s).length
    console.log(`yt cut verify: ${count('ok')} ok, ${count('moved')} moved, ${count('missing')} missing, ${count('unchecked')} unchecked (no text named)`)
    console.log(`  proof frames and report.json in ${outDir}`)
    if (write && count('moved')) {
      // a fresh read: edits made to the cut list while OCR ran are kept
      const fresh = JSON.parse(fs.readFileSync(file, 'utf8'))
      fs.writeFileSync(file, JSON.stringify(applyMoves(fresh, results), null, 2) + '\n')
      console.log(`  --write: moved ${count('moved')} clip(s) in ${file}; run verify again`)
    }
    return count('moved') + count('missing') === 0
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function frozenSpans(media) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-v', 'info', '-i', media, '-map', '0:v:0', '-vf', 'freezedetect=n=0.001:d=1.5', '-f', 'null', '-'], { encoding: 'utf8' })
  const starts = [...r.stderr.matchAll(/freeze_start: ([\d.]+)/g)].map(m => Number(m[1]))
  const ends = [...r.stderr.matchAll(/freeze_end: ([\d.]+)/g)].map(m => Number(m[1]))
  return starts.map((from, k) => ({ from, to: ends[k] ?? Infinity }))
}

async function runSweep({ root, config, cut, cache, languages, tmp }) {
  if (isRecording(config, root)) throw new Error('OBS is recording; the sweep reads whole recordings and would make the recording stutter. Run it after yt rec stop.')
  const words = leakWords(config, root)
  if (!words) console.log('  no leak-word file set (privacy.leakWordsFile): only frozen stretches are checked')
  const keys = [...new Set(cut.beats.filter(b => b.kind === 'clip').map(b => b.src))]
  const file = path.join(config.paths.output, 'verify', 'safe-ranges.json')
  let ranges = {}
  try { ranges = JSON.parse(fs.readFileSync(file, 'utf8')) } catch { /* first sweep */ }
  for (const key of keys) {
    const media = cut.media[key]
    const duration = durationOf(media)
    const step = config.verify.sweepStepSec
    const samples = words?.length ? await sampleText(media, 0, Math.max(0, duration - step / 2), step, { cache, languages, jobs: config.verify.jobs, tmp, cacheDir: config.paths.cacheDir }) : []
    const frozen = frozenSpans(media).map(f => ({ from: f.from, to: Math.min(f.to, duration) }))
    const st = fs.statSync(media)
    ranges[key] = { file: media, size: st.size, mtimeMs: st.mtimeMs, duration, ...safeRanges({ duration, step, samples, leakWords: words ?? [], frozen }) }
    console.log(`  ${key}: ${ranges[key].unsafe.length} unsafe span(s) in ${fmtSource(duration)}`)
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(ranges, null, 2) + '\n')
  console.log(`yt cut verify --sweep: safe ranges in ${file}`)
  return true
}
