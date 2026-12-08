// yt voice measure text <file.vtt>                                      a caption as plain text
// yt voice measure pace <caps dir|files...> [--range 150-170] [--json] [--out file]
//     per video and channel: words a minute, sentence length, first person, the first two sentences; then the field
// yt voice measure lexicon <caps dir|files...> [--talk file] [--min-channels N] [--top N] [--json] [--out file]
// yt voice measure lexicon --style <id> --talk file                     the talk against a saved style's lexicon.json
//     markers per 1,000 words by group and the n-grams most channels share, the field against a talk
// yt voice measure phrases <caps dir|files...> --list <file> [--around N] [--json] [--out file]
//     how many channels say each candidate phrase (one a line, # for a comment), with up to 3 places and quotes: bank mining
// Captions are named <channel>.<video id>.<lang>.vtt (yt-dlp -o "%(channel)s.%(id)s.%(ext)s"); en-orig wins over en.
// They are downloaded, so untrusted: read as text only. See lib/measure.mjs and docs/how-to/make-a-voice-style.md.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../core/lib/foundation.mjs'
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs'
import { captionFiles, captionText } from './lib/captions.mjs'
import { lexicon, lexiconText, pace, paceText, phrases, phrasesText } from './lib/measure.mjs'
import { readStyle, styleFiles } from './lib/styles.mjs'

export const USAGE = 'usage: yt voice measure text <file.vtt> | pace <caps dir|files...> [--range 150-170] [--json] [--out file] | lexicon <caps dir|files...> [--talk file] [--min-channels N] [--top N] [--json] [--out file] | lexicon --style <id> --talk file | phrases <caps dir|files...> --list <file> [--around N] [--json] [--out file]'
const VALUED = new Set(['--range', '--out', '--talk', '--min-channels', '--top', '--style', '--list', '--around'])
const fail = (msg, exit = 1) => Object.assign(new Error(msg), { exit })

function parse(args) {
  const o = {}
  const pos = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (VALUED.has(a)) {
      if (args[i + 1] === undefined) throw fail(`${a} needs a value`, 2)
      o[a.slice(2)] = args[++i]
    } else if (a === '--json') o.json = true
    else if (a.startsWith('--')) throw fail(USAGE, 2)
    else pos.push(a)
  }
  return { o, pos }
}

/** A talk file as text: markdown headings and list marks dropped. */
const talkText = (file) => readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*#/.test(l)).join(' ').replace(/[*_`>|]/g, ' ')

export function main(argv, { cwd = process.cwd(), env = process.env, foundationRoot = FOUNDATION_ROOT, out = console.log } = {}) {
  const [sub, ...rest] = argv
  const { o, pos } = parse(rest)
  const at = (p) => resolve(cwd, p)
  const files = () => {
    if (!pos.length) throw fail(USAGE, 2)
    for (const p of pos) if (!existsSync(at(p))) throw fail(`no such file or folder: ${at(p)}`)
    const list = captionFiles(pos.map(at))
    if (!list.length) throw fail('no caption files named <channel>.<video id>.<lang>.vtt there')
    return list
  }
  const emit = (data, text) => {
    const body = o.json ? `${JSON.stringify(data, null, 2)}\n` : `${text}\n`
    if (o.out) {
      mkdirSync(dirname(at(o.out)), { recursive: true })
      writeFileSync(at(o.out), body)
      out(`wrote ${at(o.out)}`)
    } else out(body.trimEnd())
  }
  if (sub === 'text') {
    if (pos.length !== 1) throw fail(USAGE, 2)
    out(captionText(readFileSync(at(pos[0]), 'utf8')))
    return 0
  }
  if (sub === 'pace') {
    let range = null
    if (o.range) {
      const m = /^(\d+)-(\d+)$/.exec(o.range)
      if (!m) throw fail('--range is like 150-170', 2)
      range = [Number(m[1]), Number(m[2])].sort((a, b) => a - b)
    }
    const r = pace(files(), { range })
    emit(r, paceText(r))
    return 0
  }
  if (sub === 'lexicon') {
    const talk = o.talk ? talkText(at(o.talk)) : null
    let r
    if (o.style) {
      if (!talk) throw fail('--style compares a talk: add --talk <file>', 2)
      const root = resolveProjectRoot({ cwd, env })
      const base = loadConfig(root ?? null).config.paths.outputBase
      const file = styleFiles(readStyle(o.style, { foundationRoot }), { foundationRoot, outputBase: base }).lexicon
      if (!existsSync(file)) throw fail(`the ${o.style} style has no lexicon at ${file}`)
      r = lexicon([], { field: JSON.parse(readFileSync(file, 'utf8')), talk })
    } else {
      const n = (k) => (o[k] === undefined ? undefined : Number(o[k]))
      for (const k of ['min-channels', 'top']) if (o[k] !== undefined && !(Number.isInteger(n(k)) && n(k) > 0)) throw fail(`--${k} is a whole number over 0`, 2)
      r = lexicon(files(), { minChannels: n('min-channels'), top: n('top'), talk })
    }
    emit(r, lexiconText(r))
    return 0
  }
  if (sub === 'phrases') {
    if (!o.list) throw fail('phrases needs --list <file>, one candidate phrase a line', 2)
    const list = readFileSync(at(o.list), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    const around = o.around === undefined ? undefined : Number(o.around)
    if (around !== undefined && !(Number.isInteger(around) && around >= 0)) throw fail('--around is a whole number', 2)
    const r = phrases(files(), list, { around })
    emit(r, phrasesText(r))
    return 0
  }
  throw fail(USAGE, 2)
}

export function runMeasure(argv) {
  try {
    process.exitCode = main(argv)
  } catch (e) {
    console.error(`yt voice measure: ${e.message}`)
    process.exitCode = e.exit ?? 1
  }
}
