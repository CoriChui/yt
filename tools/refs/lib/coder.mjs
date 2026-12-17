// yt refs code: coder briefs, the answer check, the store, hook tags and calibration. The CLI never starts an agent. The
// first run writes briefs (batches of 5, only the model fields that are stale) and a spot-check brief; the run after
// checks every answer per video, stores the good ones in each video's coded.json and lists the bad ones for a redo.
// Briefs hold other channels' transcripts, so they live in the shared dir, never in refs/ or any git folder.
import crypto from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { libraryDir, libraryRoot, sharedDir, studyDir, studyKey } from './paths.mjs'
import { loadRubric, readRecord, writeRecord } from './records.mjs'
import { cohenKappa } from './stats.mjs'

const Ajv = createRequire(import.meta.url)('ajv')
const here = path.dirname(fileURLToPath(import.meta.url))
const ANSWER_SCHEMA = JSON.parse(fs.readFileSync(path.join(here, '..', '..', '..', 'schema', 'refs-coded-answer.schema.json'), 'utf8'))
const DEFAULTS = path.join(here, '..', '..', '..', 'config', 'defaults.json')

const BATCH = 5
const SPOT_N = 3
const SPOT_MAX = 500 // safety limit over all studies; the real cap is SPOT_N per study
const CALIBRATION_N = 50
const KAPPA_WEAK = 0.667
const QUOTE_WORDS = 12
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')
const nn = (i) => String(i).padStart(2, '0')
const modelFields = (rubric) => rubric.fields.filter((f) => f.source === 'model')

/** The angle families: config.hook.families keys, else the foundation defaults. */
export function hookFamilies(config) {
  // A channel may set families to {} while none are researched (ai-commentary): fall back to the defaults then too,
  // or the coder gets no options and every answer is refused.
  const own = config?.hook?.families
  const fam = own && Object.keys(own).length ? own : JSON.parse(fs.readFileSync(DEFAULTS, 'utf8')).hook.families
  return Object.keys(fam)
}

function optionsOf(field, families) {
  return field.options === 'hook.families' ? families : field.options
}

/** Options in an order that depends on the id and field only (so a second coder does not see the first's order). unclear stays last. */
export function shuffledOptions(options, id, field) {
  const key = (o) => crypto.createHash('sha256').update(`${id}|${field}|${o}`).digest('hex')
  const rest = options.filter((o) => o !== 'unclear').sort((a, b) => key(a).localeCompare(key(b)))
  return options.includes('unclear') ? [...rest, 'unclear'] : rest
}

/**
 * Tiles per sheet from the real image heights (the last sheet is cropped), in sheet-number order. Sheets are read by the
 * number in sb-NN.jpg, sorted numerically. A tile count is null when neither the image height nor storyboard.rows is known.
 * gap: the first sheet number missing below the highest one, or null.
 */
export function sheetTiles(dir, storyboard, imageSize) {
  const sdir = path.join(dir, 'sprites')
  const found = (fs.existsSync(sdir) ? fs.readdirSync(sdir) : [])
    .map((f) => [/^sb-(\d+)\.jpg$/.exec(f)?.[1], f])
    .filter(([n]) => n !== undefined)
    .map(([n, f]) => [Number(n), f])
    .sort((a, b) => a[0] - b[0])
  let gap = null
  for (const [i, [n]] of found.entries()) {
    if (n !== i) {
      gap = i
      break
    }
  }
  const sheets = found.map(([, f]) => {
    const size = imageSize(path.join(sdir, f))
    const rows = size?.height && storyboard?.height ? Math.max(1, Math.round(size.height / storyboard.height)) : storyboard?.rows
    const tiles = Number.isFinite(rows) && Number.isFinite(storyboard?.cols) ? rows * storyboard.cols : null
    return { file: path.join(sdir, f), tiles }
  })
  return { sheets, gap }
}

/** Seconds of tile k in sheet s, or null when that sheet or tile does not exist. snap: {storyboard, sheets: [tiles per sheet]}. */
export function tileTime(snap, s, k) {
  const sb = snap?.storyboard
  const sheets = snap?.sheets ?? Array.from({ length: sb?.fragments?.length ?? 0 }, () => sb.rows * sb.cols)
  if (snap?.sheetGap != null) return null
  if (!sb || !Number.isInteger(s) || !Number.isInteger(k) || s < 0 || k < 0 || s >= sheets.length) return null
  // a tile count that is not known would make every comparison pass: the tile cannot be placed
  if (!sheets.slice(0, s + 1).every(Number.isFinite) || k >= sheets[s]) return null
  const before = sheets.slice(0, s).reduce((a, b) => a + b, 0)
  return (before + k) * sb.tile_sec
}

const realImageSize = (file) => {
  if (!fs.existsSync(file)) return null
  const r = spawnSync('taskpolicy', ['-c', 'utility', 'magick', 'identify', '-format', '%w %h', `${file}[0]`], { encoding: 'utf8' })
  const m = /^(\d+) (\d+)/.exec(r.stdout ?? '')
  return m ? { width: Number(m[1]), height: Number(m[2]) } : null
}

const getSnap = (snapshots, id) => (snapshots instanceof Map ? snapshots.get(id) : snapshots?.[id])
const validateVideo = new Ajv({ allErrors: true }).compile(ANSWER_SCHEMA)

/**
 * An answer checked per video. snapshots: id -> {duration, storyboard, sheets}. A video with any bad field is rejected
 * whole. good: Map id -> fields. bad: one line per problem, starting with the video id.
 */
export function checkAnswer(answer, { rubric = loadRubric(), snapshots, families = hookFamilies(null) } = {}) {
  const good = new Map()
  const bad = []
  if (!answer || typeof answer !== 'object' || typeof answer.coder !== 'string' || !answer.coder || !Array.isArray(answer.videos)) {
    return { good, bad: ['the answer must be {coder, videos: [...]}'] }
  }
  const fields = new Map(modelFields(rubric).map((f) => [f.id, f]))
  for (const v of answer.videos) {
    const vid = v?.id
    const problems = []
    if (!validateVideo({ coder: answer.coder, videos: [v] })) {
      for (const e of validateVideo.errors) problems.push(`${e.instancePath || '/'} ${e.message}`)
    }
    const snap = getSnap(snapshots, vid)
    if (!snap) problems.push('unknown video (not in this set)')
    else if (problems.length === 0) {
      for (const [fid, a] of Object.entries(v.fields)) {
        const rf = fields.get(fid)
        if (!rf) {
          problems.push(`${fid}: not a field the coder fills in`)
          continue
        }
        problemsOf(rf, a, snap, optionsOf(rf, families), problems)
      }
    }
    if (problems.length) bad.push(`${vid}: ${problems.join('; ')}`)
    else good.set(vid, v.fields)
  }
  return { good, bad }
}

function problemsOf(rf, a, snap, options, out) {
  const f = rf.id
  const { value, evidence = [] } = a
  const noValue = value === null || value === 'unclear' || (Array.isArray(value) && value.length > 0 && value.every((x) => x === 'unclear'))
  if (rf.type === 'oneof' && !options.includes(value)) out.push(`${f}: "${value}" is not one of ${options.join(', ')}`)
  else if (rf.type === 'number' && value !== null && !Number.isFinite(value)) out.push(`${f}: ${JSON.stringify(value)} is not a number or null`)
  else if (rf.type === 'list') {
    if (!Array.isArray(value) || value.length > 3 || value.some((x) => !options.includes(x))) out.push(`${f}: ${JSON.stringify(value)} is not a list of up to 3 of ${options.join(', ')}`)
  }
  if (!noValue && evidence.length === 0) out.push(`${f}: no evidence for ${JSON.stringify(value)} (give t:, p:, thumb or meta; use unclear when you cannot tell)`)
  if (typeof a.quote === 'string' && a.quote.trim().split(/\s+/).length > QUOTE_WORDS) out.push(`${f}: quote is over ${QUOTE_WORDS} words`)
  for (const e of evidence) {
    const t = /^t:([0-9.]+)$/.exec(e)
    const p = /^p:(\d+)-(\d+)$/.exec(e)
    if (t && !(Number(t[1]) >= 0 && Number(t[1]) <= snap.duration)) out.push(`${f}: ${e} is outside 0 to ${snap.duration} s`)
    if (p) {
      const at = tileTime(snap, Number(p[1]), Number(p[2]))
      if (at === null) out.push(`${f}: ${e} ${snap.sheetGap != null ? `cannot be placed: sheet sb-${String(snap.sheetGap).padStart(2, '0')} is missing` : (snap.sheets ?? []).some((n) => !Number.isFinite(n)) ? 'cannot be placed: the sheet sizes are unknown, use t: evidence' : "is not a tile of this video's sprite sheets"}`)
      else if (at >= snap.duration) out.push(`${f}: ${e} is at ${at} s, past the end (${snap.duration} s)`)
    }
  }
}

// ---- reading a video

/** Everything the coder needs about one video, from its library folder. null when it was not fetched. */
function loadVideo(config, id, imageSize) {
  const dir = libraryDir(config, id)
  const snapshot = readRecord(path.join(dir, 'snapshot.json'), { kind: 'snapshot' })
  if (!snapshot) return null
  const transcript = readRecord(path.join(dir, 'transcript.json'), { kind: 'transcript' })
  const measures = readRecord(path.join(dir, 'measures.json'), { kind: 'measures' })
  const { sheets, gap } = snapshot.storyboard ? sheetTiles(dir, snapshot.storyboard, imageSize) : { sheets: [], gap: null }
  const thumb = path.join(dir, 'thumb.jpg')
  return {
    id, dir, snapshot, transcript, sheets, sheetGap: gap,
    thumb: fs.existsSync(thumb) ? thumb : null,
    peaks: measures?.fields?.heatmap_peaks?.value ?? null,
    coded: readRecord(path.join(dir, 'coded.json'), { kind: 'coded' }),
  }
}

const snapView = (v) => ({ duration: v.snapshot.duration, storyboard: v.snapshot.storyboard, sheets: v.sheets.map((s) => s.tiles), sheetGap: v.sheetGap })
export const staleIds = (rubric, coded) => modelFields(rubric).filter((f) => coded?.fields?.[f.id]?.v !== f.v).map((f) => f.id)

// ---- briefs

function videoSection(v, fieldIds, { rubric, families, shuffle }) {
  const s = v.snapshot
  const out = [`## ${v.id}`, '', `title: ${s.title}`, `duration: ${s.duration} s`]
  const missing = []
  if (!v.transcript?.segments?.length) missing.push('no transcript')
  if (!v.peaks) missing.push(`no heatmap${s.heatmap_reason ? ` (${s.heatmap_reason})` : ''}`)
  if (!v.sheets.length) missing.push('no sprite sheets')
  else if (v.sheetGap != null) missing.push(`sprite sheet sb-${String(v.sheetGap).padStart(2, '0')} is missing (do not use p: evidence)`)
  if (!v.thumb) missing.push('no thumbnail')
  out.push(`missing: ${missing.length ? missing.join(', ') : 'nothing'}`)
  if (v.peaks) out.push(`measured heatmap peaks (share of the runtime, highest first): ${v.peaks.map((p) => `${p} (about ${Math.round(p * s.duration)} s)`).join(', ')}`)
  if (v.thumb) out.push(`thumbnail: ${v.thumb}`)
  if (v.sheets.length) {
    const sb = s.storyboard
    out.push('', `sprite sheets: ${sb.cols} columns, each tile ${sb.width}x${sb.height}, one tile per ${sb.tile_sec} s. Tile k of sheet s is p:s-k, counted from 0, left to right then down. The last sheet is cropped.`)
    for (const [i, sh] of v.sheets.entries()) out.push(`- sheet ${i}: ${sh.file} (${sh.tiles ?? 'unknown number of'} tiles)`)
  }
  if (v.transcript?.segments?.length) {
    out.push('', 'transcript (each line starts with its time in seconds):')
    for (const seg of v.transcript.segments) out.push(`[t:${seg.start}] ${seg.text}`)
  }
  out.push('', 'fields to answer:')
  for (const id of fieldIds) {
    const f = rubric.fields.find((x) => x.id === id)
    const opts = f.options ? optionsOf(f, families) : null
    const shown = opts && shuffle ? shuffledOptions(opts, v.id, id) : opts
    out.push(`- ${id} (${f.type}${shown ? `: ${shown.join(' | ')}` : ''}): ${f.question}`)
  }
  return out.join('\n')
}

function briefText({ title, answerPath, sections, second }) {
  return [
    `# ${title}`,
    '',
    second ? 'You are a second, fresh coder. Another coder has not told you anything about these videos. Answer from what you read and see.' : 'You are the coder.',
    'Read only this brief and the image files it lists. Do not message other sessions. Write only the answer file below.',
    '',
    `answer file: ${answerPath}`,
    '',
    'Answer shape: {"coder": "<your name>", "videos": [{"id": "<id>", "fields": {"<field>": {"value": <value>, "evidence": ["t:12.5", "p:0-3"], "quote": "<at most 12 words, optional>"}}}]}',
    'Give every field listed for every video. Every value needs evidence (t:<sec> from the transcript or the peaks, p:<sheet>-<tile>, thumb, or meta). When you cannot tell, the value is "unclear" and evidence may be empty. A number field is null when it never happens. Keep tile and second references inside each video.',
    'Never copy transcript text into the answer beyond a quote of 12 words. Say what the video shows, never what the maker felt.',
    '',
    sections.join('\n\n'),
    '',
  ].join('\n')
}

/** Clears old brief files of one kind (not answers), then writes batches. Returns the paths written. */
function writeBatches(dir, videos, { rubric, families, fieldsOf, title, shuffle, second }) {
  fs.mkdirSync(dir, { recursive: true })
  for (const f of fs.readdirSync(dir)) if (/^coder-\d+\.md$/.test(f)) fs.rmSync(path.join(dir, f))
  const written = []
  for (let i = 0; i * BATCH < videos.length; i++) {
    const batch = videos.slice(i * BATCH, (i + 1) * BATCH)
    const file = path.join(dir, `coder-${nn(i + 1)}.md`)
    const answerPath = file.replace(/\.md$/, '.answer.json')
    const sections = batch.map((v) => videoSection(v, fieldsOf(v), { rubric, families, shuffle }))
    fs.writeFileSync(file, briefText({ title: `${title}, batch ${i + 1}`, answerPath, sections, second }))
    written.push(file)
  }
  return written
}

// ---- answers

const answerFiles = (dir, spot) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => (spot ? /^coder-spot\.answer\.json$/ : /^coder-\d+\.answer\.json$/).test(f)).sort() : [])

function readAnswer(file) {
  try {
    return { answer: JSON.parse(fs.readFileSync(file, 'utf8')) }
  } catch (e) {
    return { error: `${path.basename(file)}: not valid JSON (${e.message})` }
  }
}

/** Stores the good videos of an answer in coded.json. Returns the ids stored. */
function store(videos, good, coder, rubric, now) {
  const stored = []
  for (const [id, fields] of good) {
    const v = videos.get(id)
    const old = v.coded?.fields ?? {}
    const merged = { ...old }
    for (const [fid, a] of Object.entries(fields)) {
      const rf = rubric.fields.find((x) => x.id === fid)
      merged[fid] = { value: a.value, evidence: a.evidence ?? [], ...(a.quote ? { quote: a.quote } : {}), v: rf.v, coder }
    }
    const next = { schema_version: 1, rubric_version: rubric.version, coded_at: stamp(now()), fields: merged }
    writeRecord(path.join(v.dir, 'coded.json'), next)
    v.coded = next
    stored.push(id)
  }
  return stored
}

function writeTags(root, setIds, videos, families) {
  const file = path.join(root, 'hook', 'outlier-tags.json')
  const old = readRecord(file, { kind: 'outlier tags' }) ?? []
  const fresh = []
  for (const id of setIds) {
    const fam = videos.get(id)?.coded?.fields?.hook_family?.value
    if (typeof fam === 'string' && families.includes(fam)) fresh.push({ id, family: fam, from: 'refs' })
  }
  const replaced = new Set(fresh.map((r) => r.id))
  const next = [...old.filter((r) => !replaced.has(r.id)), ...fresh]
  if (fresh.length === 0 || JSON.stringify(next) === JSON.stringify(old)) return false
  writeRecord(file, next)
  return true
}

// ---- calibration file

const calFile = (config) => path.join(sharedDir(config), 'calibration.json')
const readCal = (config) => readRecord(calFile(config), { kind: 'calibration' }) ?? {}

function pairFields(a, b, rubric) {
  const out = {}
  for (const f of modelFields(rubric)) {
    if (a[f.id] === undefined || b[f.id] === undefined) continue
    const x = JSON.stringify(a[f.id].value)
    const y = JSON.stringify(b[f.id].value)
    out[f.id] = { a: a[f.id].value, b: b[f.id].value, same: x === y }
  }
  return out
}

// ---- the run

/**
 * yt refs code. Returns {state: 'briefs' | 'stored', lines}. deps: {imageSize(file) -> {width, height}|null, now()}.
 */
export async function codeRun({ root = null, out = null, config, calibrate = false, deps = {} }) {
  const rubric = loadRubric()
  const families = hookFamilies(config)
  const now = deps.now ?? Date.now
  const imageSize = deps.imageSize ?? realImageSize
  if (calibrate) return calibrationRun({ config, rubric, families, now, imageSize })
  const key = studyKey({ root, out })
  const dir = path.join(sharedDir(config), 'briefs', key)
  const set = readRecord(path.join(studyDir({ root, out }), 'set.json'), { kind: 'set' })
  if (!set) throw new Error(`yt refs code: no set.json in ${studyDir({ root, out })}; run yt refs find until it picks the set`)
  const proven = (set.proven ?? []).map((r) => r.id)
  const setIds = [...proven, ...(set.trending ?? []).map((r) => r.id)]
  const lines = []
  const videos = new Map()
  const unfetched = []
  for (const id of setIds) {
    const v = loadVideo(config, id, imageSize)
    if (v) videos.set(id, v)
    else unfetched.push(id)
  }
  if (unfetched.length) lines.push(`not fetched yet, skipped: ${unfetched.join(', ')} (run yt refs fetch)`)
  const snaps = Object.fromEntries([...videos].map(([id, v]) => [id, snapView(v)]))

  // answers of the coder
  for (const name of answerFiles(dir, false)) {
    const file = path.join(dir, name)
    const { answer, error } = readAnswer(file)
    fs.renameSync(file, `${file}.done`)
    if (error) {
      lines.push(error)
      continue
    }
    const { good, bad } = checkAnswer(answer, { rubric, snapshots: snaps, families })
    const stored = store(videos, good, answer.coder, rubric, now)
    lines.push(`${name}: stored ${stored.length}, redo ${bad.length}`)
    for (const b of bad) lines.push(`  redo ${b}`)
  }
  // the spot-check answer
  const spotAnswer = answerFiles(dir, true)[0]
  if (spotAnswer) {
    const file = path.join(dir, spotAnswer)
    const { answer, error } = readAnswer(file)
    fs.renameSync(file, `${file}.done`)
    fs.rmSync(path.join(dir, 'coder-spot.md'), { force: true })
    if (error) lines.push(error)
    else {
      const { good, bad } = checkAnswer(answer, { rubric, snapshots: snaps, families })
      const cal = readCal(config)
      const spot = [...(cal.spot ?? [])]
      for (const [id, fields] of good) spot.push({ study: key, id, coder: answer.coder, made_at: stamp(now()), fields: pairFields(videos.get(id).coded?.fields ?? {}, fields, rubric) })
      writeRecord(calFile(config), { ...cal, spot })
      lines.push(`coder-spot.answer.json: paired ${good.size} in calibration.json, redo ${bad.length}`)
      for (const b of bad) lines.push(`  redo ${b}`)
    }
  }

  // briefs for what is still stale
  const todo = [...videos.values()].filter((v) => staleIds(rubric, v.coded).length > 0)
  let written = []
  if (todo.length) {
    written = writeBatches(dir, todo, { rubric, families, fieldsOf: (v) => staleIds(rubric, v.coded), title: 'Coder brief', shuffle: false, second: false })
    lines.push(`${todo.length} video(s) to code: wrote ${written.length} brief(s) in ${dir}`)
    for (const w of written) lines.push(`  start yt:refs-coder with ${w}`)
  } else if (fs.existsSync(dir)) {
    for (const f of fs.readdirSync(dir)) if (/^coder-\d+\.md$/.test(f)) fs.rmSync(path.join(dir, f))
  }

  // the spot check: each study double-codes 3 videos, the newest-coded proven ones not double-coded in any study
  const spotRows = readCal(config).spot ?? []
  const done = new Set(spotRows.map((r) => r.id))
  const mine = spotRows.filter((r) => r.study === key).length
  if (!fs.existsSync(path.join(dir, 'coder-spot.md')) && mine < SPOT_N && done.size < SPOT_MAX) {
    const pick = proven
      .map((id) => videos.get(id))
      .filter((v) => v && v.coded && staleIds(rubric, v.coded).length === 0 && !done.has(v.id))
      .sort((a, b) => String(b.coded.coded_at).localeCompare(String(a.coded.coded_at)) || a.id.localeCompare(b.id))
      .slice(0, SPOT_N - mine)
    if (pick.length) {
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, 'coder-spot.md')
      const sections = pick.map((v) => videoSection(v, modelFields(rubric).map((f) => f.id), { rubric, families, shuffle: true }))
      fs.writeFileSync(file, briefText({ title: 'Spot-check brief', answerPath: file.replace(/\.md$/, '.answer.json'), sections, second: true }))
      lines.push(`spot check: ${pick.length} video(s), start a fresh yt:refs-coder with ${file}`)
    }
  }

  // hook tags
  if (root && !out && writeTags(root, setIds, videos, families)) lines.push('hook/outlier-tags.json: tags from the coded angle families')
  return { state: written.length ? 'briefs' : 'stored', lines }
}

// ---- calibration run

function pooled(config) {
  const root = libraryRoot(config)
  if (!fs.existsSync(root)) return []
  const h = (s) => crypto.createHash('sha256').update(s).digest('hex')
  return fs.readdirSync(root)
    .filter((d) => /^[A-Za-z0-9_-]{11}$/.test(d) && !d.startsWith('_'))
    .filter((d) => fs.existsSync(path.join(root, d, 'refs', 'coded.json')) && fs.existsSync(path.join(root, d, 'refs', 'snapshot.json')))
    .sort((a, b) => h(a).localeCompare(h(b)))
}

async function calibrationRun({ config, rubric, families, now, imageSize }) {
  const dir = path.join(sharedDir(config), 'briefs', '_calibration')
  const lines = []
  const pickFile = path.join(dir, 'pick.json')
  const pool = pooled(config)
  const old = readRecord(pickFile, { kind: 'calibration pick' })
  const ids = old?.ids?.length ? old.ids.filter((id) => pool.includes(id)) : pool.slice(0, CALIBRATION_N)
  if (!ids.length) throw new Error('yt refs code --calibrate: no library video has a coded.json yet; run yt refs code first')
  const videos = new Map(ids.map((id) => [id, loadVideo(config, id, imageSize)]).filter(([, v]) => v))
  const files = answerFiles(dir, false)
  const briefs = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /^coder-\d+\.md$/.test(f)).sort() : []
  const answered = new Set(fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => /^coder-(\d+)\.answer\.json(\.done)?$/.exec(f)?.[1]).filter(Boolean) : [])
  const waiting = briefs.filter((f) => !answered.has(/^coder-(\d+)\.md$/.exec(f)[1]))
  if (!files.length && waiting.length) {
    // Briefs are out and some are unanswered: leave them alone, they are not rewritten.
    lines.push(`${briefs.length - waiting.length} of ${briefs.length} batches answered; waiting for ${waiting.map((f) => f.replace(/\.md$/, '.answer.json')).join(', ')} in ${dir}`)
    return { state: 'briefs', lines }
  }
  if (!files.length && !briefs.length) {
    fs.mkdirSync(dir, { recursive: true })
    writeRecord(pickFile, { made_at: stamp(now()), ids })
    const all = modelFields(rubric).map((f) => f.id)
    const written = writeBatches(dir, [...videos.values()], { rubric, families, fieldsOf: () => all, title: 'Calibration brief', shuffle: true, second: true })
    lines.push(`${videos.size} video(s) picked${videos.size < 40 ? ' (the library has fewer than 40 coded videos)' : ''}: wrote ${written.length} brief(s) in ${dir}`)
    for (const w of written) lines.push(`  start a fresh yt:refs-coder with ${w}`)
    return { state: 'briefs', lines }
  }
  const snaps = Object.fromEntries([...videos].map(([id, v]) => [id, snapView(v)]))
  // Every pair ever stored stays (per video, per field, both values); this run only adds new ones.
  const stored = readCal(config).pairs ?? {}
  const kept = JSON.parse(JSON.stringify(stored))
  for (const name of files) {
    const file = path.join(dir, name)
    const { answer, error } = readAnswer(file)
    fs.renameSync(file, `${file}.done`)
    if (error) {
      lines.push(error)
      continue
    }
    const { good, bad } = checkAnswer(answer, { rubric, snapshots: snaps, families })
    for (const [id, fields] of good) {
      for (const [fid, p] of Object.entries(pairFields(videos.get(id).coded?.fields ?? {}, fields, rubric))) {
        const mine = (kept[id] ??= {})
        if (!(fid in mine)) mine[fid] = { a: p.a, b: p.b }
      }
    }
    lines.push(`${name}: ${good.size} video(s) counted, redo ${bad.length}`)
    for (const b of bad) lines.push(`  redo ${b}`)
  }
  const fields = {}
  for (const f of modelFields(rubric)) {
    const p = Object.values(kept).filter((v) => v[f.id]).map((v) => [JSON.stringify(v[f.id].a), JSON.stringify(v[f.id].b)])
    if (!p.length) continue
    const { kappa, agreement, n } = cohenKappa(p.map((x) => x[0]), p.map((x) => x[1]))
    fields[f.id] = { kappa, agreement, n, weak: kappa < KAPPA_WEAK }
  }
  const cal = readCal(config)
  writeRecord(calFile(config), { ...cal, made_at: stamp(now()), rubric_version: rubric.version, pairs: kept, fields })
  for (const [id, r] of Object.entries(fields)) lines.push(`${id}: kappa ${r.kappa === null ? 'n/a' : r.kappa.toFixed(2)}, agreement ${(r.agreement * 100).toFixed(0)}%, n ${r.n}${r.weak ? '  WEAK' : ''}`)
  return { state: 'stored', lines }
}
