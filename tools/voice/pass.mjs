// yt voice talk [--aloud "<the owner's words>"]     the whole script in order, to read aloud; --aloud records that they did
// yt voice pass [--port N] | pass check | pass yes --words "..." | pass apply [--write]
// yt voice swap "<old>" "<new>"                       a word swapped over every line, as a pass the owner answers
// After the picks: a pass over the whole script that only proposes (voice-pass.json), a page with each changed line before and
// after, and the owner's answers put into voice-draft.json and cut.json. Lines mode only. See docs/how-to/hold-the-script-together.md.
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { json, notFound, readBody, send, startTokenServer } from '../audio/lib/sfx-server.mjs'
import { isFree } from '../core/lib/free-voice.mjs'
import { termsOf } from '../core/lib/speech.mjs'
import { validate } from '../core/lib/validate.mjs'
import { fmtTimeline } from '../roughcut/lib/timeline.mjs'
import { applyPass, passProblems, passView, swapPass, withAnswer } from './lib/pass.mjs'
import { talkHash, talkLines, talkText } from './lib/talk.mjs'
import { readDraft } from './pick.mjs'

const page = () => readFileSync(new URL('./lib/pass-page.html', import.meta.url), 'utf8')

export function readPass(file) {
  let pass
  try {
    pass = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`could not read the pass ${file}: ${e.message}`)
  }
  const bad = validate('voice-pass', pass)
  if (bad.length) throw new Error(bad.slice(0, 8).join('\n'))
  return pass
}

function write(file, data) {
  const part = `${file}.part-${process.pid}`
  writeFileSync(part, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(part, file)
}

const opts = (config) => ({ speech: config.speech, terms: termsOf(config.voice) })

/** Starts the page of a pass: every changed line before and after. lines: () => talkLines, read again for every load. */
export async function startPass({ config, passFile, lines, beats, title = '' }, o = {}) {
  readPass(passFile)
  const state = () => {
    const pass = readPass(passFile)
    const talk = lines()
    return { title, kind: pass.kind, problems: passProblems(pass, talk), open: pass.open ?? [], lines: passView(pass, talk, beats, opts(config)) }
  }
  const handle = async (req, res, segs) => {
    const key = segs.join('/')
    if (req.method === 'GET' && key === '') return send(res, 200, 'text/html; charset=utf-8', page())
    if (req.method === 'GET' && key === 'state') return json(res, 200, state())
    if (req.method === 'POST' && key === 'answer') {
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return json(res, 415, { error: 'send JSON' })
      const a = await readBody(req)
      const next = withAnswer(readPass(passFile), a)
      const bad = validate('voice-pass', next)
      if (bad.length) throw new Error(bad[0])
      write(passFile, next)
      return json(res, 200, state())
    }
    return notFound(res)
  }
  return startTokenServer({ port: o.port ?? 0, idleMinutes: o.idleMinutes ?? config.review?.idleMinutes ?? 60, handle })
}

/** What every command here needs: the cut's beats and the talk as it is now. fail, project and loadBeats come from draft.mjs. */
function setup({ fail, project, loadBeats }, cmd) {
  const p = project()
  if (isFree(p.config)) fail(`${cmd} is for lines mode; this video is in free mode, where the owner talks over the picture`)
  const cutFile = join(p.root, 'cut.json')
  const { beats } = loadBeats(p, cutFile, cmd)
  const draftFile = join(p.root, 'voice-draft.json')
  const draft = () => (existsSync(draftFile) ? readDraft(draftFile) : null)
  const lines = () => talkLines(beats, draft(), opts(p.config))
  return { ...p, cutFile, draftFile, beats, draft, lines, passFile: join(p.root, 'voice-pass.json') }
}

const guard = (fail, fn) => {
  try {
    return fn()
  } catch (e) {
    return fail(e.message)
  }
}
const list = (xs) => xs.forEach((l) => console.log(`${l.label}\n  - ${l.from}\n  + ${l.line ?? l.to}`))

export function runTalk(args, h) {
  if (args.length && (args[0] !== '--aloud' || args.length !== 2 || !args[1].trim())) h.fail('usage: yt voice talk [--aloud "<the owner\'s words>"]')
  const p = setup(h, 'talk')
  const lines = guard(h.fail, p.lines)
  if (!lines.length) h.fail('no voice lines yet')
  if (args.length) {
    write(join(p.root, 'voice-aloud.json'), { hash: talkHash(lines.map((l) => l.text)), lines: lines.length, words: args[1].trim(), at: new Date().toISOString() })
    return console.log(`recorded: ${lines.length} lines read aloud`)
  }
  const dir = join(p.config.paths.output, 'audio')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'voice-talk.md')
  writeFileSync(file, talkText(lines))
  for (const l of lines) for (const w of l.warnings) console.log(`${fmtTimeline(l.start)} ${l.label}: ${w.id}: ${w.detail}`)
  console.log(`wrote ${file}: ${lines.length} lines`)
}

export function runSwap(args, h) {
  if (args.length !== 2 || args.some((a) => !a.trim() || a.startsWith('--'))) h.fail('usage: yt voice swap "<old>" "<new>"')
  const p = setup(h, 'swap')
  if (existsSync(p.passFile) && !guard(h.fail, () => readPass(p.passFile)).applied) h.fail('voice-pass.json is not applied yet: yt voice pass apply --write, or move it away first')
  const pass = swapPass(guard(h.fail, p.lines), args[0].trim(), args[1].trim())
  if (!pass.lines.length) h.fail(`no line says "${args[0]}"`)
  write(p.passFile, pass)
  list(pass.lines)
  console.log(`${pass.lines.length} line${pass.lines.length === 1 ? '' : 's'} would change. Nothing has: show the owner this list, then yt voice pass yes --words "<their words>" and yt voice pass apply --write`)
}

const USAGE = 'usage: yt voice pass [--port N] | yt voice pass check | yt voice pass yes --words "<the owner\'s words>" | yt voice pass apply [--write]'

export async function runPass(args, h) {
  const p = setup(h, 'pass')
  if (!existsSync(p.passFile)) h.fail(`no pass at ${p.passFile} (docs/how-to/hold-the-script-together.md)`)
  const pass = guard(h.fail, () => readPass(p.passFile))
  const [sub, ...rest] = args
  if (sub === 'check' && !rest.length) {
    const problems = passProblems(pass, guard(h.fail, p.lines))
    for (const x of problems) console.log(`warning: ${x}`)
    for (const l of passView(pass, p.lines(), p.beats, opts(p.config))) {
      if (l.own) console.log(`warning: "${l.label}" is the owner's own words`)
      for (const w of l.warnings) console.log(`warning: "${l.label}": ${w}`)
    }
    for (const o of pass.open ?? []) console.log(`for the owner${o.label ? ` (${o.label})` : ''}: ${o.ask}`)
    return console.log(`${pass.kind}: ${pass.lines.length} lines, ${problems.length} no longer fit`)
  }
  if (sub === 'yes') {
    if (rest.length !== 2 || rest[0] !== '--words' || !rest[1].trim()) h.fail(USAGE)
    for (const l of pass.lines) if (!l.answer) Object.assign(l, { answer: 'new', words: rest[1].trim() })
    write(p.passFile, pass)
    return console.log(`${pass.lines.filter((l) => l.answer === 'new').length} of ${pass.lines.length} lines said yes to`)
  }
  if (sub === 'apply' && (!rest.length || (rest.length === 1 && rest[0] === '--write'))) return apply(p, pass, rest.length === 1, h)
  let port = 0
  if (sub !== undefined) {
    port = Number(rest[0])
    if (sub !== '--port' || rest.length !== 1 || !Number.isInteger(port) || port < 0 || port > 65535) h.fail(USAGE)
  }
  let server
  try {
    server = await startPass({ config: p.config, passFile: p.passFile, lines: p.lines, beats: p.beats }, { port })
  } catch (e) {
    return h.fail(e.message)
  }
  console.log(`the lines before and after: ${server.url}`)
  console.log(`answers go to ${p.passFile} (ctrl+c stops)`)
  process.on('SIGINT', () => server.close())
  await server.closed
}

function apply(p, pass, doWrite, h) {
  if (pass.applied) h.fail(`this pass was applied (${pass.applied})`)
  const raw = JSON.parse(readFileSync(p.cutFile, 'utf8'))
  const r = applyPass({ pass, draft: guard(h.fail, p.draft), raw })
  list(r.done)
  for (const s of r.skipped) console.log(`not changed: "${s.label}": ${s.why}`)
  const n = `${r.done.length} line${r.done.length === 1 ? '' : 's'}`
  if (!doWrite) return console.log(`${n} would change (--write changes them)`)
  if (!r.done.length) return console.log('no line to change')
  if (r.draft && r.done.some((d) => d.where.includes('the draft'))) write(p.draftFile, r.draft)
  if (r.done.some((d) => d.where.includes('the cut'))) write(p.cutFile, r.raw)
  const at = new Date().toISOString()
  appendFileSync(join(p.root, 'voice-passes.jsonl'), `${JSON.stringify({ at, kind: pass.kind, lines: pass.lines })}\n`)
  write(p.passFile, { ...pass, applied: at })
  console.log(`${n} changed in voice-draft.json and cut.json`)
  const changesFile = join(p.root, p.config.voice.changes)
  if (existsSync(join(p.root, p.config.voice.approved))) {
    const v = existsSync(changesFile) ? Math.max(1, ...JSON.parse(readFileSync(changesFile, 'utf8')).map((c) => c.v ?? 1)) : 1
    console.log(`for ${p.config.voice.changes} (set v to the cut's version), then yt voice approve:`)
    for (const d of r.done.filter((x) => x.where.includes('the cut'))) console.log(JSON.stringify({ from: d.from, to: d.to, v, words: d.words }))
  }
}
