// The fair blind test (agents/spoken-judge.md): can a reader tell our talk from real talk? Every packet holds the style's held-out
// real passages, at most 2 stretches of ours from ONE source, and (when the style has them) a few stretches of scripted voice-overs
// read aloud as a calibration group. Every stretch on both sides is a random cut of the same length (60 words by default) run through
// one normalizer, so neither a start, an end, a case nor a punctuation mark says which side it is. Ours never come in a bunch: a
// judge that sees many stretches about one subject spots the cluster and every result is void. The judge answers "real" or "model"
// per stretch. A script builds the packets and counts the answers: the share judged real per group (ours per source, real,
// calibration) and per judge model. It is a score, not a gate.
import { normalizeTalk } from './passages.mjs'

export const PER_PACKET = 2
export const WANT_OURS = 10
export const WORDS = 60
export const MIN_REAL = 3
export const CAL_PER_PACKET = 8
const wordsOf = (t) => (t ? t.split(' ').length : 0)

/** A seeded random number generator (mulberry32), so a packet is the same twice. */
function rng(seed) {
  let a = (Number(seed) || 0) + 0x6d2b79f5
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const shuffled = (xs, rand) => {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

/** One random cut of `len` words from normalized text (a string), or null when it is shorter. */
function cutOf(text, len, rand) {
  const ws = text.split(' ')
  if (ws.length < len) return null
  const from = Math.floor(rand() * (ws.length - len + 1))
  return ws.slice(from, from + len).join(' ')
}

/**
 * Up to `want` random cuts of `len` words from one source of ours, none overlapping, spread over the whole talk (the talk is split
 * into `want` slices and each gets one cut at a random place): [{ labels, text }]. lines: [{ label, text }] in order.
 */
export function ourCuts(lines, { len = WORDS, want = WANT_OURS, rand }) {
  const ws = []
  const at = []
  for (const l of lines) for (const w of normalizeTalk(l.text).split(' ').filter(Boolean)) {
    ws.push(w)
    at.push(l.label)
  }
  const k = Math.min(want, Math.floor(ws.length / len))
  const out = []
  for (let i = 0; i < k; i++) {
    const lo = Math.floor((i * ws.length) / k)
    const hi = Math.floor(((i + 1) * ws.length) / k) - len
    const from = lo + Math.floor(rand() * (hi - lo + 1))
    out.push({ labels: [...new Set(at.slice(from, from + len))], text: ws.slice(from, from + len).join(' ') })
  }
  return out
}

/**
 * The packets: { packets: [{ id, source, items: [{ id, text }] }], key: { packets: [{ id, source, items: [{ id, group, labels?, text?, passage? }] }] } }.
 * sources: [{ name, lines: [{ label, text }] }]; real: the style's passages (only held-out ones that are not the owner's are used);
 * calibration: passages of scripted talk (all are used, as many as fit a packet) or []; n: stretches of ours per source; len: words
 * of every stretch; seed: another round, another mix.
 */
export function judgePack({ sources, real, calibration = [], n = WANT_OURS, len = WORDS, seed = 1 }) {
  const rand = rng(seed)
  const pool = real.filter((p) => p.holdout && !p.owner && wordsOf(normalizeTalk(p.text)) >= len)
  if (pool.length < MIN_REAL) throw new Error(`the bank has ${pool.length} held-out passages of ${len} words or more, ${MIN_REAL} needed: yt voice measure passages marks them`)
  const cal = calibration.map((p) => ({ id: p.id, text: normalizeTalk(p.text) })).filter((p) => wordsOf(p.text) >= len)
  const packets = []
  for (const src of sources) {
    const mine = ourCuts(src.lines, { len, want: n, rand })
    if (!mine.length) throw new Error(`"${src.name}" is too short to judge: under ${len} words`)
    for (let i = 0; i < mine.length; i += PER_PACKET) {
      const items = [
        ...mine.slice(i, i + PER_PACKET).map((c) => ({ group: 'ours', labels: c.labels, text: c.text })),
        ...pool.map((p) => ({ group: 'real', passage: p.id, text: cutOf(normalizeTalk(p.text), len, rand) })),
        ...shuffled(cal, rand).slice(0, CAL_PER_PACKET).map((p) => ({ group: 'calibration', passage: p.id, text: cutOf(p.text, len, rand) })),
      ]
      const id = `P${String(packets.length + 1).padStart(2, '0')}`
      packets.push({ id, source: src.name, items: shuffled(items, rand).map((x, j) => ({ id: `J${String(j + 1).padStart(2, '0')}`, ...x })) })
    }
  }
  return {
    packets: packets.map((p) => ({ id: p.id, source: p.source, items: p.items.map(({ id, text }) => ({ id, text })) })),
    key: { packets: packets.map((p) => ({ id: p.id, source: p.source, items: p.items.map(({ id, group, labels, passage, text }) => ({ id, group, ...(group === 'ours' ? { labels, text } : { passage }) })) })) },
  }
}

/** The packet as the judge reads it: an id and the text, nothing else. */
export const packetText = (items) => items.map((i) => `## ${i.id}\n\n${i.text}\n`).join('\n')

/** What is wrong with a judge's answer ({ model?, items: [{ id, verdict, reason }] }) against one packet of the key: a list of plain lines. */
export function answerProblems(packet, answer) {
  const out = []
  const known = new Set(packet.items.map((i) => i.id))
  const seen = new Set()
  for (const a of Array.isArray(answer?.items) ? answer.items : []) {
    if (!known.has(a?.id)) {
      out.push(`${a?.id} is not in the packet`)
      continue
    }
    if (seen.has(a.id)) out.push(`${a.id} is answered twice`)
    seen.add(a.id)
    if (a.verdict !== 'real' && a.verdict !== 'model') out.push(`${a.id}: verdict is "real" or "model"`)
    if (!String(a.reason ?? '').trim()) out.push(`${a.id}: a reason is needed`)
  }
  for (const i of packet.items) if (!seen.has(i.id)) out.push(`${i.id} has no verdict`)
  return out.sort((a, b) => (/no verdict/.test(a) ? 0 : 1) - (/no verdict/.test(b) ? 0 : 1))
}

const round1 = (x) => Math.round(x * 1000) / 10

/**
 * The score. answers: [{ packet: 'P01', model: 'sonnet', items }]. Throws on an answer with problems or for a packet not in the key.
 * Returns { models: { model: { 'ours: <source>': { n, real, share }, real: ..., calibration: ... } }, flagged: [{ model, packet, source, labels, text, reason }],
 * unanswered: { model: [packet ids] } }. share: percent judged real. flagged: each of ours a judge took for model-written.
 */
export function judgeScore(key, answers) {
  const byId = new Map(key.packets.map((p) => [p.id, p]))
  const models = {}
  const flagged = []
  const done = {}
  for (const a of answers) {
    const p = byId.get(a.packet)
    if (!p) throw new Error(`the answer for ${a.packet} has no packet in the key`)
    const bad = answerProblems(p, a)
    if (bad.length) throw new Error(`the judge's answer for ${a.packet} has problems: ${bad.slice(0, 6).join('; ')}`)
    const m = (models[a.model] ??= {})
    ;(done[a.model] ??= new Set()).add(a.packet)
    const said = new Map(a.items.map((x) => [x.id, x]))
    for (const i of p.items) {
      const v = said.get(i.id)
      const g = (m[i.group === 'ours' ? `ours: ${p.source}` : i.group] ??= { n: 0, real: 0 })
      g.n++
      if (v.verdict === 'real') g.real++
      else if (i.group === 'ours') flagged.push({ model: a.model, packet: p.id, source: p.source, labels: i.labels, text: i.text, reason: v.reason.trim() })
    }
  }
  for (const m of Object.values(models)) for (const g of Object.values(m)) g.share = round1(g.real / g.n)
  const unanswered = {}
  for (const [name, set] of Object.entries(done)) {
    const missing = key.packets.map((p) => p.id).filter((id) => !set.has(id))
    if (missing.length) unanswered[name] = missing
  }
  return { models, flagged, unanswered }
}

/** The lines of a score for the chat: per model, the share judged real per group. */
export function scoreLines(r) {
  const out = []
  for (const [model, groups] of Object.entries(r.models)) {
    out.push(`${model}: share judged real`)
    const names = Object.keys(groups).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    for (const g of names) out.push(`  ${g.padEnd(24)} ${String(groups[g].real).padStart(3)} of ${String(groups[g].n).padEnd(3)} ${groups[g].share}%`)
  }
  return out
}
const rank = (g) => (g.startsWith('ours') ? 0 : g === 'real' ? 1 : 2)

/** Our lines for a version letter ("a", "b"): that version of every beat that has one, in cut order. beats: sheetBeats. */
export function versionLines(draft, beats, letter) {
  const at = new Map(beats.map((b) => [b.label, b.beat]))
  return draft.beats
    .filter((d) => at.has(d.label))
    .map((d) => ({ label: d.label, beat: at.get(d.label), text: d.versions.find((v) => v.id.endsWith(letter))?.text }))
    .filter((l) => l.text)
    .sort((a, b) => a.beat - b.beat)
}

/** Lines from a plain text file of ours: "[label] text" per line, or any other line as its own; footer lines like "word count:" are dropped. */
export function linesFromText(text) {
  return String(text)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:word count|fix rounds):/i.test(l))
    .map((l, i) => {
      const m = l.match(/^\[([^\]]+)\]\s*(.+)$/)
      return { label: m ? m[1] : `line ${i + 1}`, text: m ? m[2] : l }
    })
}

/** Scripted talk from a plain text file: passages split on blank lines, as the bank's shape ({ id, text }). */
export const calibrationFromText = (text) => String(text).split(/\n\s*\n/).map((t) => t.trim()).filter(Boolean).map((t, i) => ({ id: `c${String(i + 1).padStart(3, '0')}`, text: t }))
