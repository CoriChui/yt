// yt voice auto: the pieces that need no model and no disk, so tests can run them with the model calls mocked.
// Owner, 2026-12-15: "I want it to pick lines automatically without me". yt picks every line that is not the owner's, any time.
import { createHash } from 'node:crypto'

import { saidIn } from './draft.mjs'
import { ownerBeat } from './provenance.mjs'
import { withAutoSwap, withNightPick, withPick } from './pick.mjs'

export const AUTO_WORDS = 'I want it to pick lines automatically without me'
export const AUTO_WORDS_DATE = '2026-12-15'
export const SWAP_WORDS = 'Whatever fits better proved by subagents. Run at least 3 codex subagents that would judge by different rubric and decide.'
export const MARGIN = 1.0
/** The judges, in the order --judges N takes them. Each has its own rubric and scores every candidate 0-10, blind to the others. */
export const RUBRICS = {
  rules: 'The channel rules. Score each candidate against the voice-lines checklist and the owner word rules in the packet. The listed facts are what a line MAY say truthfully, never a checklist it must cover (owner: "the facts are truth, not wording"): a line that skips, shortens or merges facts is NOT a fail and loses no points for it. Only a fact marked must-say may fail for being missing. A narrator\'s own setup, suspense or reaction ("what happened next was not what I expected", "I did not see that coming") is NOT a fail and scores up when it fits what really happened (owner, 2026-12-15: "almost all Youtubers use it"); it fails only when the result was not unusual or it adds an event, number or quote. A candidate that breaks a strict rule (it states something the facts do not hold or changes a fact, an invented action, or what another person or an AI felt, direct speech, a link word, a number the picture does not show, "I" without the owner\'s message) gets a fail naming the rule.',
  picture: 'Line against picture. Does the line say what is on screen at that moment, clear at once with no decoding, and does it fit the room (words per second of the beat)? A line that names something not on screen, or cannot be said in the room, gets a fail. Do not judge style.',
  spoken: 'Spoken feel. Does it sound like a person talking to a friend: plain everyday words, phrasal verbs, a true funny observation of the picture over a technical explanation, a setup line or a narrator reaction that fits what happened, short sentences. A stiff, written or model-sounding line scores low. A line that is hard to follow when heard gets a fail. Score up lines that follow the outlier patterns: an opening that gives the premise in one breath plus a narrator reaction; only what the picture cannot show, short and concrete; a round\'s rules as a short numbered list with stakes; one fairness line where it fits; silence during action. Score down lines that describe what is visible and lines that read out a list of settings or specs.',
  facts: 'Facts only. Every claim, number and name in the line must come from the beat facts in the packet. An unlisted or changed claim gets a fail.',
  brevity: 'Brevity. The shortest line that still says the thing wins. Padding, wrap-ups and repeats score low. A line that says nothing about the beat gets a fail.',
}
export const RUBRIC_ORDER = Object.keys(RUBRICS)
export const BATCH = 10

/** Lint findings that do not stop a version (the rest drop it before the judge: too fast, direct speech, owner word rules, ...). */
export const SOFT_LINT = new Set(['bank-missing', 'bank-not-read', 'unknown-bank', 'old-pick-id', 'beat-gone', 'beat-missing', 'filler'])

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/** A hash of everything a beat's line depends on: the picture span, the facts, the room, the style, the owner's pick and the judges. */
export function inputHash(beat, { style = '', wps = 0, span = [], owner = '', judges = [] } = {}) {
  const part = (b) => ({ label: b.label, sec: Math.round(b.sec * 100) / 100, scene: b.scene ?? '', note: b.note ?? '', picture: b.picture ?? '', facts: (b.facts ?? []).map((f) => [f.id, f.text]) })
  return createHash('sha256').update(JSON.stringify({ beat: part(beat), span: span.map(part), style, wps: Math.round(wps * 1000) / 1000, owner, judges })).digest('hex').slice(0, 16)
}

/**
 * Which beats need a line, and why the others do not: { need: [label], skip: [{ label, why }] }.
 * A beat holding the owner's own words (an edited line, or their exact words), a silent beat, a beat another line runs over and a
 * beat in `cache` with the same hash and a recorded result are skipped. A plain owner pick is not skipped: it goes into the panel.
 */
export function targetsOf({ draft, beats, only = null, cache = {}, hashes = new Map() }) {
  const byLabel = new Map(draft.beats.map((d) => [d.label, d]))
  const want = only ? new Set(only) : null
  const need = []
  const skip = []
  for (const b of beats) {
    if (want && !want.has(b.label)) continue
    const d = byLabel.get(b.label)
    if (d && ownerBeat(d)) skip.push({ label: b.label, why: "the owner's own words" })
    else if (b.silent) skip.push({ label: b.label, why: `silent on purpose (${b.silent})` })
    else if (b.covered) skip.push({ label: b.label, why: 'a line before it runs over it' })
    else if (hashes.get(b.label) && cache[b.label]?.hash === hashes.get(b.label) && (cache[b.label].none || cache[b.label].kept || (d?.night?.source === 'auto' && d.night.picked === cache[b.label].picked))) {
      skip.push({ label: b.label, why: 'cached: its inputs are unchanged since the last auto run' })
    } else need.push(b.label)
  }
  if (want) for (const l of want) if (!beats.some((b) => b.label === l)) skip.push({ label: l, why: 'no such beat in the cut' })
  return { need, skip }
}

const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length

/**
 * The panel decision for one beat. cands: [{ id, owner?: true, text }]. scores: Map(judge name -> Map(candidate id -> { score, fails, why })).
 * A candidate with a strict fail from any judge, a missing score or an open [...] is out. The winner has the highest mean (tie: the
 * higher minimum, then the shorter line, then the first id). The owner's candidate stays unless the winner's mean is higher by
 * `margin` and no judge scored the winner lower than the owner's.
 * Returns { id, mean, min, swap, panel } or { none: true, why }; panel holds every judge's score and reason.
 */
export function decide(cands, scores, { margin = MARGIN, votes = () => 0, behind = new Set() } = {}) {
  const judges = [...scores.keys()]
  if (!judges.length) return { none: true, why: 'no judge answered' }
  const row = (c) => {
    const per = judges.map((j) => ({ judge: j, ...(scores.get(j)?.get(c.id) ?? { score: null, fails: [], why: 'not scored' }) }))
    const ok = !/\[[^\]]+\]/.test(c.text) && per.every((x) => Number.isFinite(x.score) && !(x.fails ?? []).length)
    const sc = per.map((x) => x.score)
    // the owner's verdicts: a line near a liked one gains half a point, near a flat or funny-less reject loses half a point (owner, 2026-12-15)
    const v = Math.sign(votes(c.text) || 0) * 0.5
    return { ...c, per, ok, mean: ok ? mean(sc) + v : null, min: ok ? Math.min(...sc) : null, len: clean(c.text).length }
  }
  const rows = cands.map(row)
  const panel = Object.fromEntries(rows.map((r) => [r.id, { owner: r.owner === true, mean: r.mean, min: r.min, ok: r.ok, judges: r.per.map((x) => ({ judge: x.judge, score: x.score, ...((x.fails ?? []).length ? { fails: x.fails } : {}), why: x.why })) }]))
  // a version that failed the clone read-aloud check goes behind every other one (it stays a fallback)
  const live = rows.filter((r) => r.ok && !r.owner).sort((a, b) => behind.has(a.id) - behind.has(b.id) || b.mean - a.mean || b.min - a.min || a.len - b.len || a.id.localeCompare(b.id))
  const owner = rows.find((r) => r.owner)
  const top = live[0]
  if (owner) {
    if (!top) return { keep: true, id: owner.id, why: owner.ok ? 'no other version passed the panel' : 'the owner pick has a fail, and no other version passed', panel }
    if (!owner.ok) return { keep: true, id: owner.id, why: 'the owner pick has a fail; it waits for the owner, and a swap needs a clean owner score to compare with', panel }
    const clear = top.mean - owner.mean >= margin - 1e-9 && top.per.every((x, i) => x.score >= owner.per[i].score)
    if (!clear) return { keep: true, id: owner.id, why: `${top.id} (mean ${top.mean.toFixed(1)}) does not beat the owner pick (mean ${owner.mean.toFixed(1)}) by ${margin} with no judge lower`, panel }
    return { id: top.id, mean: top.mean, min: top.min, swap: true, over: owner.id, panel, ranked: live.map((r) => r.id) }
  }
  if (!top) return { none: true, why: rows.length ? 'every version has a strict fail, an open [...] or a missing score' : 'no versions', panel }
  return { id: top.id, mean: top.mean, min: top.min, tie: live.filter((r) => r.mean === top.mean && r.min === top.min).length > 1, panel, ranked: live.map((r) => r.id) }
}

/** The candidates of a beat: the versions that passed the lint gate, and the owner's pick as one more. */
export function candidatesOf(d, dropped = new Map()) {
  const out = (d?.versions ?? []).filter((v) => !dropped.has(v.id)).map((v) => ({ id: v.id, text: v.text }))
  if (d?.picked !== undefined) {
    const t = saidIn(d)
    const own = out.find((c) => c.id === d.picked)
    if (own) own.owner = true
    else if (t) out.push({ id: d.picked, text: t, owner: true })
  }
  return out
}

/**
 * The whole decision, with every model step passed in (mocked in tests).
 *   write(labels, draft) -> a draft with versions for those beats
 *   lint(draft) -> Map(label -> Map(versionId -> why))
 *   judge(draft, items) -> { scores: Map(judge -> Map("label#id" -> { score, fails, why })), file, models }   items: [{ label, cands }]
 * Returns { draft, rows, cache, timing }.
 */
export async function autoRun({ draft, beats, only = null, cache = {}, hashes = new Map(), write, lint, judge, writer = null, margin = MARGIN, topUp = 1, readAloud = null, votes = () => 0, now = () => new Date().toISOString(), clock = () => Date.now() }) {
  const t0 = clock()
  const timing = {}
  const { need, skip } = targetsOf({ draft, beats, only, cache, hashes })
  const rows = skip.map((s) => ({ label: s.label, skipped: true, why: s.why }))
  let cur = structuredClone(draft)
  // a beat with fewer than `topUp` versions gets more written (explicit --beats: up to --versions); default only a beat with none
  const wordless = need.filter((l) => (cur.beats.find((d) => d.label === l)?.versions.length ?? 0) < Math.max(1, topUp))
  if (wordless.length) {
    const t = clock()
    cur = await write(wordless, cur)
    timing.writer = clock() - t
  }
  const dropped = lint(cur)
  const items = need.map((label) => ({ label, cands: candidatesOf(cur.beats.find((d) => d.label === label), dropped.get(label)) })).filter((i) => i.cands.length)
  let scored = { scores: new Map(), file: null, models: null }
  if (items.length) {
    const t = clock()
    scored = await judge(cur, items)
    timing.judge = clock() - t
  }
  const nextCache = { ...cache }
  const scoresOf = (label, cands) => new Map([...scored.scores].map(([j, m]) => [j, new Map(cands.map((c) => [c.id, m.get(`${label}#${c.id}`)]).filter(([, v]) => v))]))
  for (const label of need) {
    const cands = items.find((i) => i.label === label)?.cands ?? []
    const sc = cands.length ? scoresOf(label, cands) : null
    let r = cands.length ? decide(cands, sc, { margin, votes }) : { none: true, why: 'no versions written or every version dropped by lint' }
    if (readAloud && r.ranked?.length) {
      const rr = await readAloudStep(r, cands, label, beats, readAloud)
      if (rr.behind.size) r = decide(cands, sc, { margin, votes, behind: rr.behind })
      r.read = rr.read
    }
    const h = hashes.get(label)
    if (r.none || r.keep) {
      rows.push({ label, picked: null, kept: r.keep ? r.id : undefined, why: r.why })
      if (h) nextCache[label] = { hash: h, ...(r.keep ? { kept: r.id } : { none: true }), why: r.why, at: now() }
      continue
    }
    const pick = { label, picked: r.id, words: r.swap ? SWAP_WORDS : AUTO_WORDS, source: 'auto', score: Math.round(r.mean * 100) / 100, writer, judge: scored.models, judgeFile: scored.file, hash: h, panel: r.panel, at: now(), why: r.swap ? `panel proved ${r.id} better than the owner's ${r.over}` : undefined }
    try {
      cur = r.swap ? withAutoSwap(cur, pick, beats) : withNightPick(cur, pick, beats)
    } catch (e) {
      rows.push({ label, picked: null, why: e.message })
      continue
    }
    rows.push({ label, picked: r.id, score: pick.score, tie: r.tie, swap: r.swap ? r.over : undefined, read: r.read })
    if (h) nextCache[label] = { hash: h, picked: r.id, score: pick.score, at: now() }
  }
  timing.total = clock() - t0
  return { draft: cur, rows, cache: nextCache, timing }
}

/**
 * The clone read-aloud check on a beat's top two versions (never the owner's own pick). A version that fails goes behind the
 * other. Returns { behind: Set(ids), read: { id: { ok, fails } } }. A reading that cannot be made (no key, no network) is
 * recorded as an error and does not move anything.
 */
async function readAloudStep(r, cands, label, beats, readAloud) {
  const i = beats.findIndex((b) => b.label === label)
  let roomSec = beats[i]?.sec ?? null
  for (let k = i + 1; roomSec !== null && beats[k]?.covered; k++) roomSec += beats[k].sec
  const behind = new Set()
  const read = {}
  for (const id of r.ranked.slice(0, 2)) {
    const c = cands.find((x) => x.id === id)
    if (!c || c.owner) continue
    try {
      const x = await readAloud(c.text, { roomSec })
      read[id] = { ok: x.ok, fails: x.fails, cached: x.cached }
      if (!x.ok) behind.add(id)
    } catch (e) {
      read[id] = { error: e.message }
    }
  }
  return { behind, read }
}

/** The short table, one line per beat, and the timing line. */
export function tableOf(rows, timing = {}, { at = (l) => l } = {}) {
  const lines = rows.map((r) => {
    if (r.skipped) return `${at(r.label)}  skipped: ${r.why}`
    if (r.kept) return `${at(r.label)}  kept the owner pick ${r.kept}: ${r.why}`
    if (!r.picked) return `${at(r.label)}  no pick: ${r.why}`
    const rd = Object.entries(r.read ?? {}).filter(([, x]) => x.fails?.length || x.error).map(([id, x]) => `${id}: ${x.error ? `read not made (${x.error})` : x.fails[0]}`)
    return `${at(r.label)}  ${r.picked}  panel mean ${r.score}${r.tie ? ' (tie)' : ''}${rd.length ? `; read-aloud ${rd.join('; ')}` : ''}${r.swap ? `, replaces the owner pick ${r.swap} (undo: yt voice auto --undo-auto ${r.label})` : ''}`
  })
  const s = (ms) => (ms === undefined ? null : `${(ms / 1000).toFixed(1)} s`)
  const t = [timing.writer !== undefined && `writer ${s(timing.writer)}`, timing.judge !== undefined && `judge ${s(timing.judge)}`, `total ${s(timing.total ?? 0)}`].filter(Boolean)
  lines.push(`timing: ${t.join(', ')}`)
  return lines.join('\n')
}

/** Apply the auto and night picks to a cut list: the line on its beat, a voiceSpan for a line that runs on. Returns { cut, changed }. */
export function applyToCut(cut, lines) {
  const out = structuredClone(cut)
  const changed = []
  for (const l of lines) {
    const b = out.beats.find((x) => x.label === l.label)
    if (!b) continue
    if (b.voice === l.voice && (b.voiceSpan ?? 0) === (l.voiceSpan ?? 0)) continue
    b.voice = l.voice
    if (l.voiceSpan) b.voiceSpan = l.voiceSpan
    else delete b.voiceSpan
    changed.push(l.label)
  }
  return { cut: out, changed }
}

/**
 * The blind check before --apply (owner, 2026-12-15): a sample of the new lines is read next to real talk by a model that does not
 * know which is which. A line it calls "model" gets one more rewrite (a fresh write, the lint and the panel, no cache). Whatever it
 * still calls "model" after that is reported, not hidden. blind(lines: [{ label, text }], { all }) -> { model: [label], realRight, realN }
 * or null when the check could not run. The other callbacks are autoRun's.
 */
const lineOf = (d) => (d ? saidIn(d) ?? d.versions.find((v) => v.id === d.night?.picked)?.text : undefined)

export async function blindRound({ draft, beats, rows, blind, write, lint, judge, hashes, margin, votes, writer, now }) {
  const lines = rows.filter((x) => x.picked).map((x) => ({ label: x.label, text: lineOf(draft.beats.find((d) => d.label === x.label)) })).filter((l) => l.text)
  if (!lines.length) return { draft, rows, blind: null, rewritten: [], still: [] }
  const first = await blind(lines, { all: false })
  if (!first) return { draft, rows, blind: null, rewritten: [], still: [] }
  const flagged = first.model.filter((l) => l)
  if (!flagged.length) return { draft, rows, blind: first, rewritten: [], still: [] }
  let cur = structuredClone(draft)
  for (const label of flagged) {
    cur = withPick(cur, { label, picked: null }, beats)
    cur.beats.find((d) => d.label === label).versions = []
  }
  const redo = await autoRun({ draft: cur, beats, only: flagged, cache: {}, hashes, write, lint, judge, writer, margin, votes, now })
  const redone = new Set(flagged)
  const next = [...rows.filter((x) => !redone.has(x.label)), ...redo.rows.filter((x) => redone.has(x.label))]
  const again = redo.rows.filter((x) => x.picked).map((x) => ({ label: x.label, text: lineOf(redo.draft.beats.find((d) => d.label === x.label)) })).filter((l) => l.text)
  const second = again.length ? await blind(again, { all: true }) : null
  return { draft: redo.draft, rows: next, cache: redo.cache, blind: first, rewritten: flagged, still: second?.model ?? [] }
}
