// yt voice pick [voice-draft.json] [--port N]
// A local page for the owner's picks: per beat the frame, the versions, the facts behind them and lint's warnings. A pick (and
// the owner's edit and words) goes into voice-draft.json and nowhere else; an editor puts picked lines in cut.json later.
// Every save reads the file again first, so a draft the writer changed meanwhile is never written over.
// Lines mode only. It opens no browser: it prints the link. See docs/how-to/draft-the-voice.md.
import { createReadStream, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'

import { isRecording } from '../../hooks/lib/context.mjs'
import { json, notFound, readBody, send, startTokenServer } from '../audio/lib/sfx-server.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { expandHome } from '../core/lib/project.mjs'
import { termsOf } from '../core/lib/speech.mjs'
import { validate } from '../core/lib/validate.mjs'
import { motionListFor } from '../roughcut/lib/shot-beats.mjs'
import { extractFrames, planFrames } from '../storyboard/lib/frames.mjs'
import { bankFile, loadBank } from './lib/bank.mjs'
import { draftProblems, lintDraft } from './lib/draft.mjs'
import { loadAllowed } from './lib/quotes.mjs'
import { pickCount, pickView, withPick } from './lib/pick.mjs'
import { pickVerdicts, record } from './lib/verdict-run.mjs'
import { ruleIn } from './lib/style-gate.mjs'

const page = () => readFileSync(new URL('./lib/pick-page.html', import.meta.url), 'utf8')

/** The draft, checked. Throws one line for a file that does not read, or is not a voice draft. */
export function readDraft(file) {
  let draft
  try {
    draft = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`could not read the voice draft ${file}: ${e.message}`)
  }
  const bad = validate('voice-draft', draft)
  if (bad.length) throw new Error(bad.slice(0, 8).join('\n'))
  const wrong = draftProblems(draft)
  if (wrong.length) throw new Error(wrong.join('\n'))
  return draft
}

function writeDraft(file, draft) {
  const bad = validate('voice-draft', draft)
  if (bad.length) throw new Error(bad[0])
  const part = `${file}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(draft, null, 2)}\n`)
  renameSync(part, file)
}

/** One frame per beat label (the storyboard's own, taken when missing), or an empty Map when they can't be taken. */
function framesOf({ root, config, cutFile, raw, log }) {
  if (isRecording(config, root)) {
    log('no pictures: a recording is running')
    return new Map()
  }
  try {
    const plan = planFrames(raw, { config, motion: motionListFor(cutFile, root) })
    const got = extractFrames(plan, { dir: join(config.paths.output, 'storyboard', 'frames'), width: config.storyboard?.tileWidth ?? 640 })
    return new Map(got.flatMap((p, i) => (p.image && existsSync(p.image) ? [[raw.beats[i].label, p.image]] : [])))
  } catch (e) {
    log(`no pictures: ${e.message.split('\n')[0]}`)
    return new Map()
  }
}

/** Starts the page. beats: sheetBeats. frames: Map of label -> image file. Resolves startTokenServer's server. */
export async function startPick({ config, draftFile, beats, frames = new Map(), title = '', rule = null }, opts = {}) {
  readDraft(draftFile) // a broken draft stops here, not in the browser
  const f = bankFile(config)
  const bank = existsSync(f) ? loadBank(f) : null
  const state = () => {
    const draft = readDraft(draftFile)
    const found = lintDraft({ draft, beats, bank, opening: config.speech?.opening, speech: config.speech, terms: termsOf(config.voice), quotes: loadAllowed(dirname(draftFile)) })
    return { title, beats: pickView(draft, beats, found, { speech: config.speech, terms: termsOf(config.voice), rule }).map((b) => ({ ...b, image: frames.has(b.label) })), count: pickCount(draft) }
  }
  const handle = async (req, res, segs, query) => {
    const key = segs.join('/')
    if (req.method === 'GET' && key === '') return send(res, 200, 'text/html; charset=utf-8', page())
    if (req.method === 'GET' && key === 'state') return json(res, 200, state())
    if (req.method === 'GET' && key === 'frame') {
      const image = frames.get(query.get('label'))
      if (!image) return notFound(res)
      res.writeHead(200, { 'content-type': /\.png$/i.test(image) ? 'image/png' : 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      return void createReadStream(image).on('error', () => res.destroy()).pipe(res)
    }
    if (req.method === 'POST' && key === 'pick') {
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'send JSON' })
      const pick = await readBody(req)
      // read, change and write with no await between them: two saves can't cross
      const before = readDraft(draftFile)
      const after = withPick(before, pick, beats)
      writeDraft(draftFile, after)
      // an owner pick is a gold line, and the pick it replaced is a plain reject (owner, 2026-12-15)
      try {
        for (const v of pickVerdicts(before, after, pick.label)) record(dirname(draftFile), config, v)
      } catch { /* a verdict that cannot be written never blocks a pick */ }
      return json(res, 200, state())
    }
    return notFound(res)
  }
  return startTokenServer({ port: opts.port ?? 0, idleMinutes: opts.idleMinutes ?? config.review?.idleMinutes ?? 60, handle })
}

const USAGE = 'usage: yt voice pick [voice-draft.json] [--port N]'

/** The command. project and loadBeats come from draft.mjs, which shares them with sheet and lint. */
export async function runPickPage(args, { fail, project, loadBeats, styleFor = () => ({}), roomOf = () => undefined }) {
  let port = 0
  const pos = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port') {
      port = Number(args[++i])
      if (!Number.isInteger(port) || port < 0 || port > 65535) fail('--port needs a port number (0 picks a free one)')
    } else pos.push(args[i])
  }
  if (pos.length > 1 || pos.some((a) => a.startsWith('--'))) fail(USAGE)
  const p = project()
  if (isFree(p.config)) fail('pick is for lines mode; this video is in free mode, where the owner talks over the picture (yt voice free)')
  const draftFile = resolve(p.root, expandHome(pos[0] ?? 'voice-draft.json'))
  if (!existsSync(draftFile)) fail(`no voice draft at ${draftFile}: run /yt:script`)
  const cutFile = join(p.root, 'cut.json')
  const { beats, problems } = loadBeats(p, cutFile, 'pick', { wordsPerSec: roomOf(styleFor(p)) })
  for (const w of problems) console.log(`warning: ${w}`)
  const raw = JSON.parse(readFileSync(cutFile, 'utf8'))
  const frames = framesOf({ ...p, cutFile, raw, log: (m) => console.log(m) })
  let server
  try {
    server = await startPick({ config: p.config, draftFile, beats, frames, title: raw.name ?? basename(p.root), rule: ruleIn(p.root, p.config) }, { port })
  } catch (e) {
    return fail(e.message)
  }
  console.log(`pick the voice lines: ${server.url}`)
  console.log(`picks go to ${draftFile} (ctrl+c stops)`)
  process.on('SIGINT', () => server.close())
  await server.closed
  const n = pickCount(readDraft(draftFile))
  console.log(`${n.picked} picked, ${n.open} open, ${n.silent} silent${n.none ? `, ${n.none} with none taken (the writer's turn)` : ''}`)
}
