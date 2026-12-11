// What each rules step shows the owner to pick from, read from the files the step already writes. The cold judge
// (agents/judge.md) scores these options before the owner sees them; yt rules judgment, the step's own command and yt flow
// read the scores against them. Pure reads, never throws on a broken file: a step whose file can't be read has no options.
//
// Each step has files (what its rules check and its judgment are made from, for staleness) and, for a step that shows
// options, options(): [{ id, label, content }]. content is what the judge judged; a pick or the owner's words are never in
// it, so recording a pick does not make a judgment stale. A step with options() null shows the owner nothing to pick
// (build, after-publish) and needs no judgment. A step with options() returning [] has nothing written yet.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { listStyles } from '../../voice/lib/styles.mjs'

/** JSON with sorted keys, so the same content always hashes the same. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  return JSON.stringify(v ?? null)
}
export const hashOf = (v) => createHash('sha256').update(typeof v === 'string' ? v : canonical(v)).digest('hex').slice(0, 16)

const arr = (v) => (Array.isArray(v) ? v : [])
const json = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
const text = (file) => {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return null
  }
}
const clip = (s, n = 70) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim()
  return one.length > n ? `${one.slice(0, n - 3)}...` : one
}

/** The video's output folder: paths.output in video.json, else ~/Movies/yt/<slug>, or null. */
export function outputDir(root, config) {
  const out = config?.paths?.output
  if (typeof out === 'string' && out) {
    const p = out.startsWith('~/') ? join(homedir(), out.slice(2)) : out
    return isAbsolute(p) ? p : resolve(root, p)
  }
  return config?.slug ? join(homedir(), 'Movies', 'yt', config.slug) : null
}

const audio = (c, name) => (c.output ? join(c.output, 'audio', name) : null)
const shortDirs = (root) => {
  const dir = join(root, 'shorts')
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'cut.json'))).map((d) => d.name).sort()
}

const ideaSources = (root) => arr(json(join(root, 'judge', 'idea.json'))?.sources).filter((f) => typeof f === 'string' && f).map((f) => resolve(root, f))

const STEPS = {
  idea: {
    // the ideas live in scratch folders outside the video: the judge lists the idea.json files it judged in sources
    files: (c) => ideaSources(c.root),
    options: (c) => ideaSources(c.root).map((f) => {
      const idea = json(f)
      return { id: String(idea?.slug ?? f), label: idea?.title ?? f, content: idea ?? text(f) }
    }),
  },
  hook: {
    files: (c) => [join(c.root, 'hook', 'candidates.json')],
    options: (c) => arr(json(join(c.root, 'hook', 'candidates.json'))?.candidates)
      .filter((x) => x && !x.skipped && x.id)
      .map((x) => ({ id: String(x.id), label: `${x.family ? `${x.family}: ` : ''}${x.sentence}`, derivedFrom: x.derivedFrom, content: { sentence: x.sentence ?? null, family: x.family ?? null, facts: x.facts ?? [] } })),
  },
  packaging: {
    files: (c) => [join(c.root, 'packaging', 'candidates.json'), join(c.root, 'packaging', 'upload.json')],
    options: (c) => {
      const doc = json(join(c.root, 'packaging', 'candidates.json'))
      if (!doc) return []
      return [
        ...arr(doc.titles).map((t, k) => ({ id: `title-${k + 1}`, label: t?.text, derivedFrom: t?.derivedFrom, content: { text: t?.text ?? null, angle: t?.angle ?? null, facts: t?.facts ?? [] } })),
        ...arr(doc.thumbnails).map((t, k) => ({ id: `thumbnail-${k + 1}`, label: `${t?.idea} (words: "${t?.words ?? ''}")`, derivedFrom: t?.derivedFrom, content: { idea: t?.idea ?? null, moment: t?.moment ?? null, words: t?.words ?? null } })),
      ]
    },
  },
  style: {
    files: (c) => [join(c.root, 'video.json')],
    options: (c) => listStyles({ foundationRoot: c.foundationRoot }).filter((s) => s.style)
      .map((s) => ({ id: s.id, label: `${s.style.title ?? s.id}${s.style.about ? `: ${clip(s.style.about)}` : ''}`, content: s.style })),
  },
  storyboard: {
    files: (c) => [join(c.root, 'brief.md'), join(c.root, 'cut.json')],
    options: (c) => {
      const brief = text(join(c.root, 'brief.md'))
      if (brief === null) return []
      return [{ id: 'brief', label: 'the story brief with the storyboard', content: { brief, cut: text(join(c.root, 'cut.json')) } }]
    },
  },
  scenario: {
    files: (c) => (typeof c.config?.scenario === 'string' ? [resolve(c.root, c.config.scenario)] : []),
    options: () => null,
  },
  script: {
    files: (c) => [join(c.root, 'voice-draft.json')],
    options: (c) => arr(json(join(c.root, 'voice-draft.json'))?.beats).flatMap((b) => arr(b?.versions).map((v) => ({
      id: `${b.label}#${v.id}`, label: `${b.label} ${v.id}: ${v.text}`, content: { text: v.text ?? null, facts: v.facts ?? [] },
    }))),
  },
  build: {
    files: (c) => [join(c.root, 'cut.json')],
    options: () => null,
  },
  music: {
    files: (c) => [audio(c, 'music-proposal.json')].filter(Boolean),
    options: (c) => {
      const f = audio(c, 'music-proposal.json')
      return arr(f && json(f)?.spots).flatMap((s, k) => arr(s?.candidates).map((x) => ({
        id: `spot-${k + 1}:${x?.id}`, label: `spot ${k + 1} (beats ${s.from} to ${s.to}, ${clip(s.mood, 40)}): ${x?.id}`, content: { from: s.from ?? null, to: s.to ?? null, mood: s.mood ?? null, candidate: x ?? null },
      })))
    },
  },
  sfx: {
    files: (c) => [audio(c, 'sfx-proposal.json')].filter(Boolean),
    options: (c) => {
      const f = audio(c, 'sfx-proposal.json')
      return arr(f && json(f)?.cues).flatMap((q, k) => arr(q?.candidates).map((x) => ({
        id: `cue-${k + 1}:${x?.id}`, label: `cue ${k + 1} at ${q.at} s (${clip(q.moment, 40)}): ${x?.id}`, content: { at: q.at ?? null, moment: q.moment ?? null, role: q.role ?? null, why: q.why ?? null, candidate: x ?? null },
      })))
    },
  },
  shorts: {
    files: (c) => shortDirs(c.root).map((n) => join(c.root, 'shorts', n, 'cut.json')),
    options: (c) => shortDirs(c.root).map((n) => {
      const cut = json(join(c.root, 'shorts', n, 'cut.json'))
      return { id: n, label: `the Short ${n} (${arr(cut?.beats).length} beats)`, content: { cut, packaging: json(join(c.root, 'shorts', n, 'packaging.json')) } }
    }),
  },
  'after-publish': {
    files: (c) => ['48h', '7d'].map((l) => join(c.root, 'measure', `${l}.json`)),
    options: () => null,
  },
}

/** The steps that show the owner options (the judge runs on these). */
export const OPTION_STEPS = Object.keys(STEPS).filter((s) => STEPS[s].options({ root: '/nonexistent', config: {}, output: null, foundationRoot: '/nonexistent' }) !== null)

const ctxOf = ({ root, config = {}, foundationRoot = FOUNDATION_ROOT }) => ({ root, config, foundationRoot, output: outputDir(root, config) })

export const isStep = (step) => Object.hasOwn(STEPS, step)

/** The files a step's rules check and judgment are made from. Unknown step: []. */
export function stepFiles(step, args) {
  return isStep(step) ? STEPS[step].files(ctxOf(args)) : []
}

/** The step's options, each with its hash in of: [{ id, label, of, content }]. null: the step shows no options. */
export function stepOptions(step, args) {
  if (!isStep(step)) return null
  const list = STEPS[step].options(ctxOf(args))
  return list === null ? null : list.map((o) => ({ ...o, label: clip(o.label, 120), of: hashOf(o.content) }))
}

/** The hash of a whole option set: ids and their hashes, in file order. */
export const setStamp = (options) => hashOf(options.map((o) => [o.id, o.of]))

/**
 * Options drafted outside the step's own files, from a JSON file: an array (or { options: [...] }) of
 * { id, text | label, content?, derivedFrom? }. content is what the judge judged (default: everything but id, label,
 * derivedFrom); derivedFrom names the option this one was made from, so an owner's waiver on it carries over.
 * Returns { options: [{ id, label, derivedFrom?, of, content }], problems }. Never throws.
 */
export function readOptionsFile(file) {
  const doc = json(file)
  const list = Array.isArray(doc) ? doc : Array.isArray(doc?.options) ? doc.options : null
  if (!list) return { options: [], problems: [`${file} is not a JSON list of options (an array, or { "options": [...] })`] }
  const problems = []
  const seen = new Set()
  const options = []
  for (const [k, o] of list.entries()) {
    const id = typeof o?.id === 'string' ? o.id : ''
    if (!id) { problems.push(`option ${k + 1} in ${file} has no id`); continue }
    if (seen.has(id)) { problems.push(`${id} appears more than once in ${file}`); continue }
    seen.add(id)
    const { id: _i, label, derivedFrom, content, ...rest } = o
    const body = content ?? rest
    if (body === undefined || (typeof body === 'object' && !Object.keys(body).length)) { problems.push(`${id} has no text or content to judge`); continue }
    const text = typeof o.text === 'string' ? o.text : null
    options.push({ id, label: clip(label ?? text ?? id, 120), ...(derivedFrom ? { derivedFrom: String(derivedFrom) } : {}), of: hashOf(body), content: body })
  }
  return { options, problems }
}
