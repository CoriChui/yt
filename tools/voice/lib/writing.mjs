// Writing-process helpers for yt voice live and yt voice auto (owner, 2026-12-15). Pure: no model call and no disk here.
import { parseTalk } from './live.mjs'

const words = (t) => String(t ?? '').split(/\s+/).filter(Boolean)

/**
 * Cuts a line to at most `cap` words: at the last sentence end inside the cap when there is one past half the cap, else at the cap,
 * dropping a dangling link word. A version never leaves the writer over its cap (owner, 2026-12-15).
 */
export function hardTrim(text, cap) {
  const w = words(text)
  if (w.length <= cap) return String(text ?? '').trim()
  const head = w.slice(0, cap).join(' ')
  const ends = [...head.matchAll(/[.!?](?=\s|$)/g)].map((m) => m.index + 1)
  const at = ends.filter((i) => words(head.slice(0, i)).length >= Math.ceil(cap / 2)).at(-1)
  if (at) return head.slice(0, at).trim()
  const bare = head.replace(/\s+(?:and|but|so|the|a|an|to|of|with|that|which|then|because|it's|its)$/i, '').replace(/[,;:\s]+$/, '')
  return /[.!?]$/.test(bare) ? bare : `${bare}.`
}

/** What to tell a writer about the room: the words it should aim for and the hard cap. */
export const roomText = (secs, aim, cap) => `Room: ${secs.toFixed(1)} s. Aim for about ${aim} words and never more than ${cap}: anything over ${cap} is cut off.`

/**
 * The picture digest for one moment: each picture fact's text with its three frames, and the screen notes. Gives the writer what is
 * on screen at the moment, not only the facts list. facts: [{ id, text, kind, source }]; notes: strings.
 */
export function pictureDigest(facts = [], notes = []) {
  const pics = facts.filter((f) => f.kind === 'picture')
  const lines = pics.map((f) => `- ${f.text}${Array.isArray(f.source) ? ` (frames: ${f.source.join(', ')})` : ''}`)
  const screen = notes.filter(Boolean).slice(0, 4).map((n) => `- ${n}`)
  if (!lines.length && !screen.length) return ''
  return `On screen at this moment:\n${[...lines, ...screen].join('\n')}\n`
}

/** The stretches of moments one monologue call writes: runs of consecutive writable pieces, `size` at most. items: liveRun items. */
export function stretchesOf(items, size = 6) {
  const out = []
  let cur = []
  for (const it of items) {
    if (it.kind === 'moment' && !it.seed) {
      cur.push(it)
      if (cur.length === size) (out.push(cur), (cur = []))
    } else if (cur.length) (out.push(cur), (cur = []))
  }
  if (cur.length) out.push(cur)
  return out
}

export const MONOLOGUE_NOTE = 'Write this stretch as one continuous spoken monologue, the way you would talk it through in one breath, then put a label in square brackets at the start of each part. One part per label, in order, each about its word count and never over its cap. Reply with only the labelled parts, one per line: [label] words.'

/** The user message for one stretch: the moments' facts, rooms and caps, and what was said before. */
export function monologuePrompt({ stretch, said, earlier = [], factText, wordsOf, capOf, digestOf = () => '' }) {
  return `Already happened earlier (don't tell these again as new): ${earlier.join('; ') || 'nothing yet'}\n\nWhat you said so far: ${said.join(' ') || '(nothing yet, the video is starting)'}\n\n${stretch.map((m) => `[${m.label}]\nFacts: ${m.facts.map(factText).join('; ') || 'none, just react to the picture'}\n${digestOf(m)}Room: about ${wordsOf(m)} words, never more than ${capOf(m)}.`).join('\n\n')}\n\n${MONOLOGUE_NOTE}`
}

/** A monologue reply cut onto its beats: Map(label -> text), or null when a label is lost. */
export const cutMonologue = (reply, labels) => parseTalk(String(reply ?? ''), labels)

/** Versions as alternate monologues: run k of N; a hint so the runs differ. */
export const alternateHint = (k, n) => `This is take ${k} of ${n} of the same stretch, written independently. Do not try to match another take: find your own way in, a different first move and different words.`

/** The next free version id for a beat, "<n>a".."<n>z", skipping used ids. */
export function nextId(n, used) {
  for (const l of 'abcdefghijklmnopqrstuvwxyz') if (!used.has(`${n}${l}`)) return `${n}${l}`
  return null
}

/**
 * Merges the versions N scratch runs wrote into one beat: ids renumbered to the first free letters, a line seen twice kept once.
 * runs: arrays of versions (each from one run). Returns the new versions.
 */
export function mergeRuns(beatNo, existing, runs) {
  const used = new Set(existing.map((v) => v.id))
  const seen = new Set(existing.map((v) => v.text.toLowerCase()))
  const out = []
  for (const vs of runs) {
    for (const v of vs) {
      if (seen.has(v.text.toLowerCase())) continue
      const id = nextId(beatNo, used)
      if (!id) return out
      used.add(id)
      seen.add(v.text.toLowerCase())
      out.push({ ...v, id })
    }
  }
  return out
}

// ---- the blind real-vs-model check before --apply -------------------------------------------------------------------

export const BLIND_SYSTEM = 'You read short passages of spoken talk from YouTube videos. Some are transcripts of real people, some were written by a model. For each passage decide "real" or "model" from the wording and rhythm alone. Reply with only JSON: {"answers":[{"id":"the passage id","verdict":"real|model"}]}.'

/** A seeded shuffle (mulberry32). */
function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * The blind packet: a sample of our lines mixed with real passages, shuffled, ids that say nothing. ours: [{ label, text }];
 * real: [{ text }]. Returns { items: [{ id, text }], key: Map(id -> { group, label? }) }.
 */
export function blindPacket({ ours, real, sample = 8, seed = 1 }) {
  const r = rng(seed)
  const pick = (a, n) => [...a].sort(() => r() - 0.5).slice(0, n)
  const o = pick(ours, sample)
  const re = pick(real, Math.min(real.length, o.length))
  const all = pick([...o.map((x) => ({ ...x, group: 'ours' })), ...re.map((x) => ({ ...x, group: 'real' }))], o.length + re.length)
  const key = new Map()
  const items = all.map((x, i) => {
    const id = `Q${String(i + 1).padStart(2, '0')}`
    key.set(id, { group: x.group, label: x.label })
    return { id, text: x.text }
  })
  return { items, key }
}

export const blindText = (items) => items.map((i) => `## ${i.id}\n\n${i.text}\n`).join('\n')

/** The labels of ours the judge called "model", and the count of real ones it got right. */
export function blindScore(answer, key) {
  const said = new Map((answer?.answers ?? []).map((a) => [a.id, String(a.verdict).toLowerCase()]))
  const model = []
  let realRight = 0
  let realN = 0
  for (const [id, k] of key) {
    const v = said.get(id)
    if (k.group === 'ours' && v === 'model') model.push(k.label)
    if (k.group === 'real') {
      realN++
      if (v === 'real') realRight++
    }
  }
  return { model, realRight, realN }
}
