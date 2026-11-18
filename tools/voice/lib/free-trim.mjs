// Trim proposals for a free take, on the words of one take (take seconds). Pure: no files, no audio.
// Kinds, in priority (an overlap keeps the higher one): false-start, repeat, stall, dead-air. The owner's own fillers
// ("honestly", "I mean", "look", "like", "so") are never proposed. Nothing is cut here: a proposal is a list the owner answers.
import { normToken } from '../../audio/lib/whisper.mjs'

export const DEFAULTS = { deadAirSec: 1.2, keepGapSec: 0.5, edgeSec: 0.6, pauseSec: 0.5, falseStartMaxWords: 8, repeatMaxWords: 4 }
const STALLS = new Set(['um', 'uh', 'uhm', 'umm', 'uhh', 'er', 'erm', 'hmm', 'mm', 'mmm', 'ah'])
const PRIORITY = { 'false-start': 0, repeat: 1, stall: 2, 'dead-air': 3 }
const r3 = (x) => Math.round(x * 1000) / 1000
const said = (ws) => ws.map((w) => w.word).join(' ')

/**
 * words: [{ word, start, end }] of one take. opts: take (a name), takeSec (the take's length, for silence at the end), and any of
 * DEFAULTS. Returns [{ key, kind, take, start, end, text, why, status: 'proposed' }] in time order, no two overlapping.
 */
export function proposeTrims(words, opts = {}) {
  const o = { ...DEFAULTS, ...opts }
  const take = o.take ?? 'take'
  const n = words.map((w) => normToken(w.word))
  const found = []
  const add = (kind, start, end, text, why) => {
    if (end - start > 0.02) found.push({ kind, take, start: r3(start), end: r3(end), text, why })
  }

  // false start: a short run, a pause, then a run that begins with the same two words
  const runs = []
  words.forEach((w, i) => {
    if (i && w.start - words[i - 1].end >= o.pauseSec) runs.push([i])
    else if (i) runs[runs.length - 1].push(i)
    else runs.push([0])
  })
  for (let j = 0; j + 1 < runs.length; j++) {
    const a = runs[j]
    const b = runs[j + 1]
    if (a.length < 2 || a.length > o.falseStartMaxWords || b.length < 2) continue
    if (n[a[0]] && n[a[0]] === n[b[0]] && n[a[1]] === n[b[1]]) {
      add('false-start', words[a[0]].start, words[b[0]].start, said(a.map((i) => words[i])), 'the same start again after a pause')
    }
  }
  // repeat: the same 1 to 4 words twice in a row; the first goes
  for (let i = 0; i < words.length; i++) {
    for (let len = o.repeatMaxWords; len >= 1; len--) {
      if (i + 2 * len > words.length) continue
      let same = true
      for (let k = 0; k < len && same; k++) same = n[i + k] !== '' && n[i + k] === n[i + len + k]
      if (!same) continue
      add('repeat', words[i].start, words[i + len].start, said(words.slice(i, i + len)), `said twice in a row; the second stays`)
      break
    }
  }
  // stall
  words.forEach((w, i) => {
    if (STALLS.has(n[i])) add('stall', w.start, w.end, w.word, 'a stall')
  })
  // dead air between words, and at the edges of the take
  const half = o.keepGapSec / 2
  if (words.length) {
    const edge = o.keepGapSec / 2
    if (words[0].start > o.edgeSec) add('dead-air', 0, words[0].start - edge, '', `${words[0].start.toFixed(1)} s of silence before the first word`)
    const last = words[words.length - 1]
    if (Number.isFinite(o.takeSec) && o.takeSec - last.end > o.edgeSec) add('dead-air', last.end + edge, o.takeSec, '', `${(o.takeSec - last.end).toFixed(1)} s of silence after the last word`)
  }
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end
    if (gap > o.deadAirSec) add('dead-air', words[i - 1].end + half, words[i].start - half, '', `${gap.toFixed(1)} s of silence`)
  }

  // an overlap keeps the higher kind
  const taken = []
  for (const c of [...found].sort((a, b) => PRIORITY[a.kind] - PRIORITY[b.kind] || a.start - b.start)) {
    if (taken.some((t) => c.start < t.end - 1e-9 && c.end > t.start + 1e-9)) continue
    taken.push(c)
  }
  return taken
    .sort((a, b) => a.start - b.start)
    .map((c) => ({ key: `${c.take}|${c.kind}|${c.start}|${c.end}|${c.text}`, ...c, status: 'proposed' }))
}

/** Ids 1, 2, 3 in time order (takes in the order given). A new run renumbers; answers are matched by key, not id. */
export const numberTrims = (list) => list.map((t, i) => ({ ...t, id: i + 1 }))

/** The fresh proposals with the answers from an older list: same key keeps its status. A trim that changed is proposed again. */
export function carryAnswers(fresh, old) {
  const was = new Map((old ?? []).map((t) => [t.key, t.status]))
  return fresh.map((t) => ({ ...t, status: was.get(t.key) ?? 'proposed' }))
}
