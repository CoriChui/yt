// yt voice edit set <beat> [--start "phrase"] [--end "phrase"] [--drop "phrase"]... [--said "owner words"]
//   Records a word-level edit of one voice line in voice-edits.json (in the video folder): the line starts at a phrase, ends
//   after a phrase, or loses a phrase in the middle. Words, never seconds. A phrase said twice takes "#2" for the second place.
// yt voice edit replace <beat> <take-file> [--text "line"] [--said "owner words"]
//   Records a new take (a file, such as a clone's mp3) for the line.
// yt voice edit clear <beat> | show
// yt voice edit render [--beats 6,11] [--voice file] [--write] [--no-check]
//   Resolves the edits against the recording's words, cuts at the quietest 10 ms near each word boundary (refuses a cut with no
//   pause there), writes each line to <output>/audio/line-edits/<beat>.wav, listens to it again with whisper and says whether
//   it starts and ends with the asked words. --write puts the new text in cut.json. Needs yt audio retime done first.
// yt voice edit apply [--voice file]
//   Splices the rendered lines into a copy of the recording, <output>/audio/voice-edited.wav, each at its line's place.
// yt voice when <beat> "phrase" | yt voice when --at <time>
//   Beat + phrase to timeline time, and a timeline time to the beat and word said there, for frame checks.
// See docs/how-to/edit-voice-lines.md.
import { warnIfHeld } from '../core/lib/writer-lock.mjs'
import fs from 'node:fs'
import path from 'node:path'

import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs'
import { isRecording } from '../../hooks/lib/context.mjs'
import { phraseTime, wordAtTime } from './lib/line-edit.mjs'
import { EDITS_NAME, editedRecording, editsFile, outDir, readEdits, renderLineEdits, resolvedFile, resolvedRecord, setEdit, spliceRecording, timelineLines, writeEdits } from './lib/line-edit-run.mjs'

// the audio chain is heavy to load: only the commands that read the recording load it
const heavy = async () => ({
  ...(await import('../audio/lib/pcm.mjs')),
  ...(await import('../audio/lib/retime.mjs')),
  ...(await import('../roughcut/lib/timeline.mjs')),
  ...(await import('../roughcut/lib/cut.mjs')),
  ...(await import('../roughcut/lib/voice-mix.mjs')),
  ...(await import('./lib/assemble.mjs')),
  ...(await import('./lib/free-transcribe.mjs')),
})

const fail = (msg) => {
  console.error(`yt voice: ${msg}`)
  process.exit(1)
}
const USAGE = 'usage: yt voice edit set <beat> [--start "phrase"] [--end "phrase"] [--drop "phrase"] [--said "words"] | replace <beat> <take-file> [--text "line"] | clear <beat> | show | render [--beats 6,11] [--voice file] [--write] [--no-check] | apply [--voice file]; yt voice when <beat> "phrase" | --at <time>'

function parse(argv, flags) {
  const pos = []
  const opt = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) { pos.push(a); continue }
    const name = a.slice(2)
    if (!(name in flags)) fail(`unknown option ${a}\n${USAGE}`)
    if (flags[name] === 'bool') opt[name] = true
    else if (i + 1 >= argv.length) fail(`${a} needs a value`)
    else if (flags[name] === 'list') (opt[name] ??= []).push(argv[++i])
    else opt[name] = argv[++i]
  }
  return { pos, opt }
}

const beatArg = (s) => {
  if (!/^[1-9]\d*$/.test(String(s ?? ''))) fail(`the beat must be a number (1 is the first beat of the cut), got "${s ?? ''}"`)
  return Number(s)
}

function project() {
  const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
  if (!root) fail('run it in a video folder (no video.json found)')
  const { config } = loadConfigOrExit(root, 'yt voice')
  return { root, config }
}

const readJson = (file, what) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}

/** The recording, its timing and words, and the cut: what render, apply and when all start from. */
function context(ctx, opt, h) {
  const { loadTiming, matchSpans, voiceFile } = h
  const { root, config } = ctx
  const voice = opt.voice ? path.resolve(expandHome(opt.voice)) : voiceFile({ root, config })
  if (!voice) fail('no voice recording: set voice.file, or pass --voice <file>')
  let timing
  try {
    timing = loadTiming(config, { voiceFile: opt.voice ? null : voice })
  } catch (e) {
    fail(e.message)
  }
  if (!timing) fail('no voice timed yet: run yt audio retime <words.json> --write first')
  const raw = readJson(path.join(root, 'cut.json'), 'the cut list')
  let spans
  try {
    // allowChanged: after render --write the cut holds the new text while the timing still holds the old, until yt audio retime runs again
    spans = matchSpans(raw, timing.spans, { config, allowChanged: true })
  } catch (e) {
    fail(e.message)
  }
  const words = readJson(timing.words, 'the words file')
  const lines = Object.fromEntries(raw.beats.map((b, i) => [i + 1, b.voice ?? '']))
  return { ...ctx, voice, timing, raw, spans, words, lines }
}

function set(argv) {
  const { pos, opt } = parse(argv, { start: 'str', end: 'str', drop: 'list', said: 'str' })
  if (pos.length !== 1) fail(USAGE)
  const { root } = project()
  const beat = beatArg(pos[0])
  if (opt.start == null && opt.end == null && !opt.drop) fail('say what to do: --start "phrase", --end "phrase" or --drop "phrase"')
  try {
    const file = editsFile(root)
    const next = setEdit(readEdits(file), beat, { start: opt.start, end: opt.end, drop: opt.drop, said: opt.said })
    writeEdits(file, next)
    console.log(`beat ${beat}: ${JSON.stringify(next.lines[String(beat)])} (in ${EDITS_NAME}; yt voice edit render applies it)`)
  } catch (e) {
    fail(e.message)
  }
}

function replace(argv) {
  const { pos, opt } = parse(argv, { text: 'str', said: 'str' })
  if (pos.length !== 2) fail(USAGE)
  const { root } = project()
  const beat = beatArg(pos[0])
  const file = path.resolve(expandHome(pos[1]))
  if (!fs.existsSync(file)) fail(`no take at ${file}`)
  try {
    const f = editsFile(root)
    const next = setEdit(readEdits(f), beat, { replace: { file, ...(opt.text ? { text: opt.text } : {}) }, said: opt.said })
    writeEdits(f, next)
    console.log(`beat ${beat}: new take ${file} (yt voice edit render matches its level and checks it)`)
  } catch (e) {
    fail(e.message)
  }
}

function clear(argv) {
  const { pos } = parse(argv, {})
  if (pos.length !== 1) fail(USAGE)
  const { root } = project()
  const beat = beatArg(pos[0])
  const f = editsFile(root)
  const e = readEdits(f)
  if (!e.lines[String(beat)]) fail(`beat ${beat} has no edit`)
  delete e.lines[String(beat)]
  writeEdits(f, e)
  console.log(`beat ${beat}: edit removed`)
}

function show() {
  const { root } = project()
  const e = readEdits(editsFile(root))
  const keys = Object.keys(e.lines).sort((a, b) => a - b)
  if (!keys.length) return console.log('no line edits')
  for (const k of keys) console.log(`beat ${k}: ${JSON.stringify(e.lines[k])}`)
}

async function render(argv, deps = {}) {
  const h = await heavy()
  const { decodeMono, writeWav, whisperTranscriber } = h
  const { opt } = parse(argv, { beats: 'str', voice: 'str', write: 'bool', 'no-check': 'bool' })
  const ctx = project()
  if (isRecording(ctx.config, ctx.root)) fail('OBS is recording: wait for it to stop')
  const edits = readEdits(editsFile(ctx.root))
  if (!Object.keys(edits.lines).length) fail('no line edits yet: yt voice edit set <beat> --start "..." first')
  const c = context(ctx, opt, h)
  const only = opt.beats ? opt.beats.split(',').map((x) => beatArg(x.trim())) : null
  const transcribe = opt['no-check'] ? () => [] : (deps.transcribe ?? whisperTranscriber({ config: ctx.config, root: ctx.root }))
  const results = renderLineEdits({
    edits, spans: c.spans, words: c.words, samples: decodeMono(c.voice), lines: c.lines, dir: outDir(ctx.config),
    decode: decodeMono, writeWav, transcribe: opt['no-check'] ? () => [{ word: '', start: 0, end: 0 }] : transcribe, only,
  })
  let bad = 0
  for (const r of results) {
    const head = `beat ${r.beat} ${r.kind}`
    if (r.problems.length && !r.wav) { bad++; console.log(`${head}: NOT DONE\n  ${r.problems.join('\n  ')}`); continue }
    for (const x of r.cuts) console.log(`${head}: ${x.kind} "${x.phrase}" cut at ${x.at.toFixed(3)} s (${x.db.toFixed(0)} dB, ${x.shift >= 0 ? '+' : ''}${(x.shift * 1000).toFixed(0)} ms from the word)`)
    console.log(`${head}: "${r.oldText}"\n  -> "${r.text}" (${r.sec.toFixed(2)} s, ${r.wav})`)
    if (opt['no-check']) console.log('  not checked (--no-check)')
    else if (r.ok) console.log(`  check: starts "${r.check.heardStart}" ends "${r.check.heardEnd}", as asked`)
    else { bad++; console.log(`  check FAILED: ${r.problems.join('; ')}`) }
  }
  fs.mkdirSync(path.dirname(resolvedFile(ctx.config)), { recursive: true })
  const good = results.filter((r) => r.ok || (opt['no-check'] && r.wav))
  // a run for some beats keeps the record of the others
  const rf = resolvedFile(ctx.config)
  const before = fs.existsSync(rf) ? readJson(rf, 'the render record').lines.filter((l) => !results.some((r) => r.beat === l.beat)) : []
  const rec = resolvedRecord(good, { voice: c.voice })
  fs.writeFileSync(rf, `${JSON.stringify({ ...rec, lines: [...before, ...rec.lines].sort((a, b) => a.beat - b.beat) }, null, 1)}\n`)
  if (opt.write && good.length) {
    const cutFile = path.join(ctx.root, 'cut.json')
    for (const r of good) c.raw.beats[r.beat - 1].voice = r.text
    warnIfHeld(cutFile)
    fs.writeFileSync(cutFile, `${JSON.stringify(c.raw, null, 2)}\n`)
    console.log(`cut.json: voice text of beat ${good.map((r) => r.beat).join(', ')} updated`)
  } else if (good.length) console.log('cut.json not changed; run again with --write to put the new text in')
  if (good.length) console.log('next: yt voice edit apply, then yt audio transcribe and yt audio retime on voice-edited.wav')
  if (bad) fail(`${bad} line${bad > 1 ? 's' : ''} not done or not matching`)
}

async function apply(argv) {
  const h = await heavy()
  const { decodeMono, writeWav } = h
  const { opt } = parse(argv, { voice: 'str' })
  const ctx = project()
  if (isRecording(ctx.config, ctx.root)) fail('OBS is recording: wait for it to stop')
  const f = resolvedFile(ctx.config)
  if (!fs.existsSync(f)) fail(`nothing rendered yet (no ${f}): run yt voice edit render first`)
  const rec = readJson(f, 'the render record')
  const c = context(ctx, opt, h)
  const r = spliceRecording(decodeMono(c.voice), rec.lines, c.spans, { decode: decodeMono })
  for (const p of r.problems) console.log(`not placed: ${p}`)
  if (!r.done.length) fail('no line could be placed')
  const out = editedRecording(ctx.config)
  writeWav(out, r.samples)
  console.log(`wrote ${out}: beat ${r.done.join(', ')} spliced in`)
  console.log('next: yt audio transcribe it, yt audio retime <words.json> --write, and point voice.file at it')
}

/** The cut and every voiced beat's words on the timeline: what yt voice when reads, for other tools too (yt motion follow-words). */
export async function loadTimelineLines() {
  const h = await heavy()
  const { readCut, voicePieces } = h
  const ctx = project()
  const c = context(ctx, {}, h)
  let read
  let pieces
  try {
    read = readCut(c.raw, { config: ctx.config })
    pieces = voicePieces(c.raw, read, c.spans, { lead: c.timing.lead ?? ctx.config.audio.lead, tail: c.timing.tail ?? ctx.config.audio.tail, joinGap: ctx.config.audio.joinGapSec })
  } catch (e) {
    fail(e.message)
  }
  const rf = resolvedFile(ctx.config)
  const resolved = fs.existsSync(rf) ? readJson(rf, 'the render record') : null
  const editedIn = path.basename(c.timing.recording?.path ?? '') === path.basename(editedRecording(ctx.config))
  const lines = timelineLines(pieces, c.words, { resolved, editedIn })
  return { ...ctx, raw: c.raw, read, starts: h.timelineStarts(read), lines, h }
}

async function when(argv) {
  const { pos, opt } = parse(argv, { at: 'str' })
  const { lines, h } = await loadTimelineLines()
  const { fmtTimeline, parseTime } = h
  try {
    if (opt.at != null) {
      if (pos.length) fail(USAGE)
      const t = parseTime(opt.at, 'time')
      const w = wordAtTime(lines, t)
      console.log(w ? `${fmtTimeline(t)} -> beat ${w.beat}, word ${w.index} "${w.word}" at ${w.t.toFixed(2)} s: ${w.context}` : `${fmtTimeline(t)} -> no voice is heard there`)
      return
    }
    if (pos.length !== 2) fail(USAGE)
    const beat = beatArg(pos[0])
    const r = phraseTime(lines, beat, pos[1])
    const edited = lines.find((l) => l.beat === beat)?.edited ? ' (as the edit will cut it, not yet in the recording)' : ''
    console.log(`beat ${beat} "${r.words}" -> ${fmtTimeline(r.t)} (${r.t.toFixed(2)} s), ends ${r.end.toFixed(2)} s${edited}`)
  } catch (e) {
    fail(e.message)
  }
}

export async function runEdit(argv, deps) {
  const [sub, ...rest] = argv
  if (sub === 'set') set(rest)
  else if (sub === 'replace') replace(rest)
  else if (sub === 'clear') clear(rest)
  else if (sub === 'show') show()
  else if (sub === 'render') await render(rest, deps)
  else if (sub === 'apply') await apply(rest)
  else fail(USAGE)
}

export const runWhen = (argv) => when(argv)
