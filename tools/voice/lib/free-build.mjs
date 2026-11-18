// Cuts free takes at the approved trims and keeps the maps between the three clocks: the take's (seconds from its start), the
// trimmed voice's, and the picture's at record time (the take's offset plus its own time). Pure: samples in, samples out.
const RATE = 48000
const r3 = (x) => Math.round(x * 1000) / 1000

/** The stretches of [0, dur] left after the cuts (merged where they overlap), as [[from, to]]. */
export function keepIntervals(dur, cuts) {
  const sorted = cuts.map((c) => [Math.max(0, c.start), Math.min(dur, c.end)]).filter((c) => c[1] > c[0]).sort((a, b) => a[0] - b[0])
  const merged = []
  for (const c of sorted) {
    if (merged.length && c[0] <= merged[merged.length - 1][1]) merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], c[1])
    else merged.push([...c])
  }
  const keep = []
  let at = 0
  for (const [a, b] of merged) {
    if (a > at) keep.push([at, a])
    at = b
  }
  if (at < dur) keep.push([at, dur])
  return keep
}

/** Words into phrases: a phrase ends at sentence punctuation, a gap of gapSec or more, or maxWords words. */
export function phrasesOf(words, { gapSec = 0.6, maxWords = 25 } = {}) {
  const out = []
  let cur = []
  words.forEach((w, i) => {
    cur.push(w)
    const next = words[i + 1]
    if (!next || /[.?!…]["')\]]*$/.test(w.word) || next.start - w.end >= gapSec || cur.length >= maxWords) {
      out.push(cur)
      cur = []
    }
  })
  return out
}

/**
 * takes: [{ file, offset, samples, words: [{ word, start, end }] }] (offset: the picture second the take began at). trims: the
 * list from trims.json; only status 'approved' cuts. Returns { samples, words, phrases, takes, sec }.
 * words: [{ word, start, end, pictureAt, take }] on the trimmed clock. phrases: [{ n, text, voiceStart, voiceEnd, pictureStart,
 * pictureEnd, take }]. Throws a plain sentence when two takes cover the same picture.
 */
export function buildFree(takes, trims, { fadeSec = 0.006, gapSec = 0.6, maxWords = 25 } = {}) {
  const ordered = [...takes].sort((a, b) => a.offset - b.offset)
  for (let i = 1; i < ordered.length; i++) {
    const prev = ordered[i - 1]
    if (ordered[i].offset < prev.offset + prev.samples.length / RATE - 0.05) {
      throw new Error(`${prev.file} and ${ordered[i].file} cover the same picture (${prev.offset.toFixed(1)} s to ${(prev.offset + prev.samples.length / RATE).toFixed(1)} s); choose the takes with --takes`)
    }
  }
  const fade = Math.round(fadeSec * RATE)
  const pieces = []
  const words = []
  const phrases = []
  const outTakes = []
  let at = 0 // samples written so far
  for (const t of ordered) {
    const dur = t.samples.length / RATE
    const keep = keepIntervals(dur, trims.filter((x) => x.status === 'approved' && x.take === t.file))
    const voiceStart = at / RATE
    const starts = [] // the trimmed-clock sample where each kept stretch begins
    for (const [a, b] of keep) {
      const from = Math.round(a * RATE)
      const to = Math.min(t.samples.length, Math.round(b * RATE))
      const piece = t.samples.slice(from, to)
      const f = Math.min(fade, Math.floor(piece.length / 2))
      if (a > 0) for (let k = 0; k < f; k++) piece[k] *= k / f
      if (b < dur - 1e-9) for (let k = 0; k < f; k++) piece[piece.length - 1 - k] *= k / f
      starts.push(at)
      pieces.push(piece)
      at += piece.length
    }
    const inKeep = (sec) => keep.findIndex(([a, b]) => sec >= a && sec <= b)
    const mine = []
    for (const w of t.words) {
      const k = inKeep((w.start + w.end) / 2)
      if (k < 0) continue // said inside a cut
      const clock = (sec) => starts[k] / RATE + Math.min(Math.max(sec, keep[k][0]), keep[k][1]) - keep[k][0]
      mine.push({ word: w.word, start: r3(clock(w.start)), end: r3(clock(w.end)), pictureAt: r3(t.offset + w.start), take: t.file, _pe: r3(t.offset + w.end) })
    }
    for (const run of phrasesOf(mine, { gapSec, maxWords })) {
      phrases.push({ n: phrases.length + 1, text: run.map((w) => w.word).join(' '), voiceStart: run[0].start, voiceEnd: run[run.length - 1].end, pictureStart: run[0].pictureAt, pictureEnd: run[run.length - 1]._pe, take: t.file })
    }
    words.push(...mine.map(({ _pe, ...w }) => w))
    outTakes.push({ file: t.file, offset: t.offset, voiceStart: r3(voiceStart), voiceEnd: r3(at / RATE) })
  }
  const samples = new Float32Array(at)
  let pos = 0
  for (const p of pieces) {
    samples.set(p, pos)
    pos += p.length
  }
  return { samples, words, phrases, takes: outTakes, sec: r3(at / RATE) }
}
