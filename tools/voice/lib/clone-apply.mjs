// yt voice clone apply: a clone reading all the way onto the timeline in one command (gta6 and motion-design-comparison
// ran these nine steps by hand, round after round). Read, the chain, loudness, transcribe, script, script-check, the old
// words kept for the lines that did not change, retime, voice.file, mark. The steps that already exist run as their own
// commands (they exit on a problem), through `run`, so one that fails stops the apply with its own words.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { splitCaptions, toSrt } from '../../audio/lib/captions.mjs'
import { writeSource } from '../../audio/lib/source.mjs'
import { gainBetween, LOUDNESS_NOTE_LU, splice, stretchWords, whyFull } from './clone-incremental.mjs'

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const r3 = (x) => +x.toFixed(3)

/** The lines of a reading, each with a hash of its take's bytes. */
const withTakes = (lines) => lines.map((l) => {
  try {
    return { ...l, take: createHash('sha1').update(fs.readFileSync(l.file)).digest('hex').slice(0, 16) }
  } catch {
    return l
  }
})

/** The files one apply makes, in order. dir: the reading's folder (<output>/audio); short: { dir } or null. */
export function applyFiles({ outDir, chain, short = null }) {
  const raw = path.join(outDir, 'voice-clone.wav')
  const chained = chain ? path.join(outDir, 'voice-clone.chain.wav') : raw
  const loud = chained.replace(/\.wav$/, '.loud.wav')
  const voice = short ? path.join(short.dir, 'voice.wav') : loud
  const stem = path.basename(voice, '.wav')
  return {
    raw, chained, loud, voice,
    sidecar: path.join(outDir, 'voice-clone.json'),
    voiceSidecar: short ? path.join(short.dir, 'voice.json') : null,
    words: path.join(outDir, `${stem}.words.json`),
    srt: path.join(outDir, `${stem}.srt`),
    txt: path.join(outDir, `${stem}.txt`),
    /** the lines the words file was heard with, so the next apply can tell which lines stayed */
    lines: path.join(outDir, `${stem}.lines.json`),
    script: short ? path.join(outDir, 'voiceover.txt') : null,
  }
}

/** The line a word belongs to: the one its middle is in, else the nearest edge. Returns an index. */
function lineOfWord(w, lines) {
  const mid = (w.start + w.end) / 2
  let best = 0
  let dist = Infinity
  lines.forEach((l, i) => {
    const d = mid < l.start ? l.start - mid : mid > l.end ? mid - l.end : 0
    if (d < dist) { dist = d; best = i }
  })
  return best
}

/**
 * The words of the new reading: a line that is the same take as before keeps its old words, moved by how far the line
 * moved, and every other line has the new transcript's. So a one-line change never re-times the words (and the captions)
 * of a line nobody touched, which a fresh transcript of the whole file does. A line is the same when its text, its take's
 * file, the file's bytes (another take can be put under the same name) and its length are. Returns { words, kept }.
 */
export function mergeWords({ oldLines, newLines, oldWords, newWords, tolSec = 0.002 }) {
  const group = (words, lines) => {
    const out = lines.map(() => [])
    if (lines.length) for (const w of words) out[lineOfWord(w, lines)].push(w)
    return out
  }
  const was = group(oldWords, oldLines)
  const now = group(newWords, newLines)
  const taken = new Set()
  let kept = 0
  const words = newLines.flatMap((l, i) => {
    const k = oldLines.findIndex((o, j) => !taken.has(j) && o.file === l.file && (!o.take || !l.take || o.take === l.take) && oneLine(o.line) === oneLine(l.line) && Math.abs((o.end - o.start) - (l.end - l.start)) <= tolSec)
    // a stored line has its words relative to its own start; an older note has them on the old timeline
    const rel = oldLines[k]?.words
    if (k >= 0 && Array.isArray(rel) && rel.length) {
      taken.add(k)
      kept++
      return rel.map((w) => ({ ...w, start: r3(w.start + l.start), end: r3(w.end + l.start) }))
    }
    if (k < 0 || !was[k].length) return now[i]
    taken.add(k)
    kept++
    const by = l.start - oldLines[k].start
    return was[k].map((w) => ({ ...w, start: r3(w.start + by), end: r3(w.end + by) }))
  })
  return { words, kept }
}

/** video.json's text with voice.file set. A one-value edit in place when the file has it once, so the rest stays as typed. */
export function setVoiceFile(text, value) {
  const j = JSON.parse(text)
  const had = j.voice?.file
  if (typeof had === 'string') {
    const part = `"file": ${JSON.stringify(had)}`
    if (text.split(part).length === 2) {
      const next = text.replace(part, () => `"file": ${JSON.stringify(value)}`)
      if (JSON.parse(next).voice?.file === value) return next
    }
  }
  j.voice = { ...(j.voice ?? {}), file: value }
  return `${JSON.stringify(j, null, 2)}\n`
}

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'))
  } catch {
    return null
  }
}

/**
 * What the reading before this one left, taken before anything is made: { lines, words } or null when there is nothing
 * to keep words from (no words file, or no note of the lines it was heard with).
 */
export function beforeApply(files, { recordingSec = null } = {}) {
  const words = readJson(files.words)
  if (!Array.isArray(words) || !words.length) return null
  const snap = readJson(files.lines)
  if (Array.isArray(snap?.lines)) return { lines: snap.lines, words, sec: snap.sec, meta: { settingsKey: snap.settingsKey, gainDb: snap.gainDb, lufs: snap.lufs } }
  // a words file made by hand before this command existed: its lines are the sidecar's, if it is the same length
  const side = readJson(files.sidecar)
  if (side?.mode !== 'read' || !Array.isArray(side.lines) || recordingSec === null || Math.abs(recordingSec - side.sec) > 0.05) return null
  return { lines: side.lines, words }
}

/** A copy put in place by a rename: a timeline that links the old file keeps the old one (as yt audio's outputs do). */
function place(from, to) {
  fs.copyFileSync(from, `${to}.part`)
  fs.renameSync(`${to}.part`, to)
}

/**
 * Everything after the read. run(args, { allowFail }) runs one yt command in the video folder and returns { status };
 * it throws on a failure unless allowed. chainRun(from, to, filter) runs the chain. Returns { notes, voice }.
 */
export async function applyAfterRead({ root, cutFile, files, chain, short, before, lines, voiceValue, run, chainRun, seconds, deps = null, full = false, log = () => {} }) {
  const notes = []
  const side = readJson(files.sidecar)
  const now = withTakes(side.lines)
  const list = path.relative(root, cutFile)
  const settingsKey = deps?.settingsKey
  const why = whyFull({ full, before, settingsKey, files, deps, seconds })
  let state = { settingsKey, gainDb: null, lufs: before?.meta?.lufs ?? null }
  let heard = null
  if (!why) {
    try {
      if (state.lufs == null && deps.measureLufs) state.lufs = deps.measureLufs(files.loud)
      const r = splice({ files, now, before, chain, gainDb: before.meta.gainDb, deps, chainRun, stretchDir: path.join(path.dirname(files.loud), '.incremental'), sec: side.sec })
      state.gainDb = r.gainDb
      heard = r
      log(`incremental: ${r.changed.length} of ${now.length} lines changed (${r.kept} moved over as they were), only those are chained, levelled and heard again`)
    } catch (e) {
      heard = null
      log(`full rebuild: the short way failed (${e.message})`)
    }
  } else log(`full rebuild: ${why}`)
  if (!heard) {
    if (chain) {
      chainRun(files.raw, files.chained, chain)
      log(`chain: ${chain}`)
    }
    run(['audio', 'loudness', files.chained, '--fix'])
    if (deps?.decode && settingsKey) {
      try {
        state.gainDb = gainBetween(deps.decode(files.chained), deps.decode(files.loud))
        state.lufs = null
      } catch { state.gainDb = null }
    }
  }
  // what the voice check and the captions hear is the file the cut plays; a Short's is its own voice.wav
  if (short) {
    place(files.loud, files.voice)
    place(files.sidecar, files.voiceSidecar)
  }
  const inVoice = Math.abs(seconds(files.voice) - side.sec) <= 0.05
  if (heard) {
    const stretchDir = path.join(path.dirname(files.loud), '.incremental')
    const readWords = (s) => {
      run(['audio', 'transcribe', s.file, '--out', stretchDir], { allowFail: true })
      return readJson(path.join(stretchDir, `${path.basename(s.file, '.wav')}.words.json`))
    }
    const newWords = stretchWords(heard.stretches, readWords)
    if (heard.stretches.length && !newWords.length) notes.push('no words were heard in the lines that changed: listen to them')
    const m = mergeWords({ oldLines: before.lines, newLines: now, oldWords: before.words, newWords })
    fs.writeFileSync(files.words, `${JSON.stringify(m.words, null, 1)}\n`)
    fs.writeFileSync(files.srt, toSrt(splitCaptions(m.words)))
    fs.writeFileSync(files.txt, `${m.words.map((w) => w.word).join(' ')}\n`)
    writeSource(files.words, files.voice)
    fs.rmSync(stretchDir, { recursive: true, force: true })
    log(`words: ${m.kept} of ${side.lines.length} lines kept theirs, ${side.lines.length - m.kept} heard again`)
    // the one whole-file check: a gain taken from the last apply should leave the loudness where it was
    if (deps.measureLufs) {
      state.lufsBefore = state.lufs
      state.lufs = deps.measureLufs(files.voice)
      const moved = state.lufs - state.lufsBefore
      if (Number.isFinite(moved) && Math.abs(moved) > LOUDNESS_NOTE_LU) notes.push(`loudness moved by ${Math.abs(moved).toFixed(1)} LU (${state.lufsBefore.toFixed(1)} to ${state.lufs.toFixed(1)}) after the incremental apply: run yt voice clone apply --full to level the whole reading again`)
    }
  } else {
    run(['audio', 'transcribe', files.voice])
    if (!inVoice) notes.push('the finished reading is not as long as the read, so every line has the new transcript\'s words')
    if (before && inVoice) {
      const m = mergeWords({ oldLines: before.lines, newLines: now, oldWords: before.words, newWords: readJson(files.words) })
      fs.writeFileSync(files.words, `${JSON.stringify(m.words, null, 1)}\n`)
      fs.writeFileSync(files.srt, toSrt(splitCaptions(m.words)))
      fs.writeFileSync(files.txt, `${m.words.map((w) => w.word).join(' ')}\n`)
      log(`words: ${m.kept} of ${side.lines.length} lines kept theirs, ${side.lines.length - m.kept} heard again`)
    }
  }
  // each line keeps its words relative to its own start, so the next apply can move them without sorting the whole file
  const finalWords = readJson(files.words) ?? []
  const byLine = now.map(() => [])
  if (now.length) for (const w of finalWords) byLine[lineOfWord(w, now)].push(w)
  const stored = now.map((l, i) => ({ ...l, words: byLine[i].map((w) => ({ ...w, start: r3(w.start - l.start), end: r3(w.end - l.start) })) }))
  fs.writeFileSync(files.lines, `${JSON.stringify({ sec: side.sec, ...(settingsKey ? { settingsKey, gainDb: state.gainDb, lufs: state.lufs } : {}), lines: stored }, null, 1)}\n`)
  if (short) fs.writeFileSync(files.script, `${lines.map((l) => oneLine(l.text)).join('\n\n')}\n`)
  else run(['audio', 'script', list])
  if (run(['audio', 'script-check', files.words, ...(short ? [files.script] : [])], { allowFail: true }).status !== 0) {
    notes.push('script-check hears a difference (above): listen to those lines before you keep the reading')
  }
  const changed = side.lines.filter((l) => oneLine(l.line) !== oneLine(lines.find((x) => x.beat === l.beat)?.text))
  if (changed.length) notes.push(`${changed.length === 1 ? 'a line' : `${changed.length} lines`} changed in the cut but kept the old take (beat ${changed.map((l) => l.beat).join(', ')}): add ${changed.length === 1 ? 'it' : 'them'} to --beats`)
  run(['audio', 'retime', files.words, list, '--write'])
  // name tags anchored to a word (marks[].word) follow the new times; a shot that moved needs a render again
  if (!short && fs.existsSync(path.join(root, 'motion.json')) && /"word"\s*:/.test(fs.readFileSync(path.join(root, 'motion.json'), 'utf8'))) {
    run(['motion', 'follow-words', '--write'], { allowFail: true })
  }
  if (!short) {
    const f = path.join(root, 'video.json')
    const was = fs.readFileSync(f, 'utf8')
    const next = setVoiceFile(was, voiceValue)
    if (next !== was) {
      fs.writeFileSync(f, next)
      log(`voice.file: ${voiceValue}`)
    }
  }
  run(['voice', 'clone', 'mark', list, '--write'])
  return { notes, voice: files.voice }
}
