// yt voice judge pack [--n N] [--words N] [--ours file]... [--versions] [--calibration file]   the fair blind test's packets
// yt voice judge score                                                                         the share judged real per group and judge model
// A packet (voice/judge/packet-P01.md, ...) holds the style's held-out real passages, at most 2 stretches of ours from one source and
// a few scripted voice-overs as a calibration group, every one a random cut of the same length (60 words) through one normalizer.
// Sources of ours: the draft's picked-or-suggested track, each version letter with --versions, and any --ours file. The key that says
// which is which stays in <output>/audio/voice-judge-key.json. A fresh judge (agents/spoken-judge.md) writes voice/judge/answer-P01.json
// (or answer-P01-<model>.json) per packet. It is a score, not a gate: score always exits 0. See lib/judge.mjs.
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import { expandHome } from '../core/lib/project.mjs'
import { calibrationFromText, judgePack, judgeScore, linesFromText, packetText, scoreLines, versionLines, WANT_OURS, WORDS } from './lib/judge.mjs'
import { loadPassages } from './lib/passages.mjs'
import { trackLines } from './lib/spoken.mjs'
import { styleFiles } from './lib/styles.mjs'
import { talkLines } from './lib/talk.mjs'
import { readDraft } from './pick.mjs'

const USAGE = 'usage: yt voice judge pack [--n N] [--words N] [--ours file]... [--versions] [--calibration file] | yt voice judge score'
const ANSWER = /^answer-(P\d+)(?:-(.+))?\.json$/

const readJson = (file, what, fail) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return fail(`could not read ${what} ${file}: ${e.message}`)
  }
}
const write = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)

function parsePack(args, fail) {
  const o = { n: WANT_OURS, words: WORDS, ours: [], versions: false, calibration: null }
  const num = (name, v) => {
    const x = Number(v)
    if (!Number.isInteger(x) || x < 1) fail(`${name} is a whole number over 0`)
    return x
  }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--versions') o.versions = true
    else if (a === '--n') o.n = num(a, args[++i])
    else if (a === '--words') o.words = num(a, args[++i])
    else if (a === '--ours') o.ours.push(args[++i] ?? fail(USAGE))
    else if (a === '--calibration') o.calibration = args[++i] ?? fail(USAGE)
    else fail(USAGE)
  }
  return o
}

export function runJudge(args, { fail, project, loadBeats, styleFor }) {
  const [sub, ...rest] = args
  if (!['pack', 'score'].includes(sub)) fail(USAGE)
  const p = project()
  const dir = join(p.root, 'voice', 'judge')
  const keyFile = join(p.config.paths.output, 'audio', 'voice-judge-key.json')
  const resultFile = join(dir, 'result.json')
  const last = existsSync(resultFile) ? readJson(resultFile, 'the last result', fail) : null

  if (sub === 'pack') {
    const o = parsePack(rest, fail)
    const s = styleFor(p, { need: true })
    if (!s.style) fail('the judge needs a voice style with a passage bank')
    const files = styleFiles(s.style, { outputBase: p.config.paths.outputBase })
    const draftFile = join(p.root, 'voice-draft.json')
    const { beats } = loadBeats(p, join(p.root, 'cut.json'), 'judge')
    const draft = existsSync(draftFile) ? readDraft(draftFile) : null
    const sources = []
    try {
      if (o.versions) {
        if (!draft) fail('--versions needs a voice draft')
        for (const l of [...'abcdefghijklmnopqrstuvwxyz']) {
          const lines = versionLines(draft, beats, l)
          if (lines.length) sources.push({ name: `version ${l}`, lines })
        }
      } else {
        const lines = draft ? trackLines(draft, beats) : talkLines(beats, null)
        if (lines.length) sources.push({ name: 'draft', lines })
      }
    } catch (e) {
      fail(e.message)
    }
    for (const f of o.ours) {
      const file = resolve(p.root, expandHome(f))
      if (!existsSync(file)) fail(`no file at ${file}`)
      sources.push({ name: basename(file).replace(/\.[^.]+$/, ''), lines: linesFromText(readFileSync(file, 'utf8')) })
    }
    if (!sources.length) fail('no voice lines to judge: draft the script first')
    let real
    let calibration = []
    try {
      real = loadPassages(files.passages)
      const cal = o.calibration ? resolve(p.root, expandHome(o.calibration)) : files.calibration
      if (o.calibration && !existsSync(cal)) fail(`no calibration file at ${cal}`)
      if (existsSync(cal)) calibration = cal.endsWith('.json') ? loadPassages(cal) : calibrationFromText(readFileSync(cal, 'utf8'))
    } catch (e) {
      fail(e.message)
    }
    const round = last ? last.round + 1 : 1
    let pack
    try {
      pack = judgePack({ sources, real, calibration, n: o.n, len: o.words, seed: round })
    } catch (e) {
      fail(e.message)
    }
    mkdirSync(dir, { recursive: true })
    mkdirSync(join(p.config.paths.output, 'audio'), { recursive: true })
    for (const f of readdirSync(dir)) if (/^(?:packet-P\d+\.md|answer.*\.json)$/.test(f)) unlinkSync(join(dir, f))
    for (const k of pack.packets) writeFileSync(join(dir, `packet-${k.id}.md`), packetText(k.items))
    write(keyFile, { round, at: new Date().toISOString(), words: o.words, ...pack.key })
    const ours = pack.key.packets.reduce((a, k) => a + k.items.filter((i) => i.group === 'ours').length, 0)
    console.log(`wrote ${pack.packets.length} packets to ${dir}: ${ours} stretches of ours from ${sources.length} source${sources.length === 1 ? '' : 's'} (${sources.map((x) => x.name).join(', ')}), ${o.words} words each, at most 2 of ours in a packet`)
    console.log(calibration.length ? `calibration: ${calibration.length} scripted passages in the mix` : 'no calibration set: yt voice style check says how to make one')
    console.log(`a fresh judge reads one packet-P01.md at a time and writes answer-P01.json (answer-P01-<model>.json for a second model); then yt voice judge score`)
    return
  }

  if (rest.length) fail(USAGE)
  if (!existsSync(keyFile)) fail('no packets yet: yt voice judge pack')
  const key = readJson(keyFile, 'the key', fail)
  const answers = []
  for (const f of existsSync(dir) ? readdirSync(dir).sort() : []) {
    const m = f.match(ANSWER)
    if (!m) continue
    const a = readJson(join(dir, f), 'the answer', fail)
    answers.push({ ...a, packet: m[1], model: String(a.model ?? m[2] ?? 'judge') })
  }
  if (!answers.length) fail(`no answers in ${dir}: the judge writes answer-P01.json for each packet`)
  let r
  try {
    r = judgeScore(key, answers)
  } catch (e) {
    return fail(e.message)
  }
  write(resultFile, { round: key.round, at: new Date().toISOString(), ...r })
  console.log(`round ${key.round}: ${answers.length} answer${answers.length === 1 ? '' : 's'} for ${key.packets.length} packets`)
  for (const l of scoreLines(r)) console.log(l)
  for (const [m, ids] of Object.entries(r.unanswered)) console.log(`${m} has not answered ${ids.join(', ')}`)
  const seen = new Set()
  const flagged = r.flagged.filter((x) => !seen.has(`${x.source}|${x.text}`) && seen.add(`${x.source}|${x.text}`))
  if (flagged.length) {
    console.log(`stretches of ours judged model-written (${flagged.length}), for the writer to look at:`)
    for (const x of flagged.slice(0, 12)) console.log(`  ${x.source} (${x.labels.join(', ')}): ${x.reason}`)
  }
  console.log('a score, not a gate: the draft goes on whatever it is')
}
