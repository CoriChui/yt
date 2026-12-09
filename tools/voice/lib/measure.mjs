// The narrator measures behind a voice style, counted by script over caption files (lib/captions.mjs): how fast each
// narrator talks, how long their sentences run, how much they say "I", how they open; and the lexicon, the small words per
// 1,000 and the n-grams most channels share, against a talk of ours. Auto-captions drop and invent words, so a count is a
// hint (about plus or minus 10 percent), and a jump-cut video's speed is the speed of the edit, not of the speaker.
import { captionText, parseVtt, readCaption } from './captions.mjs'

/** The marker groups a style's lexicon counts. A marker of several words is counted as that run of words. */
export const MARKERS = {
  person: ['i', "i'm", "i've", 'my', 'me', 'we', 'you'],
  tense: ['was', 'were', 'had', 'did', 'got', 'made', 'decided', 'realized', 'thought', 'it was', 'i wanted to', 'i decided to'],
  softeners: ['kind of', 'a little bit', 'actually', 'really', 'pretty', 'just', 'i think', 'a bunch of', 'basically', 'probably'],
  connectors: ['so', 'but', 'and then', 'because', 'then', 'which', 'so i', 'turns out', 'so now', "let's"],
  talk: ['i mean', 'you know'],
  pointing: ['this is', "that's", 'here', 'look', 'you can see', 'right here'],
  progress: ['day', 'first', 'next', 'finally', 'now', 'at this point', 'for now'],
}
const FIRST_PERSON = new Set(['i', "i'm", "i've", "i'll", "i'd", 'my', 'me', 'myself'])
const STOP = new Set("the a an and or but of to in on at for with is it that this i you we he she they was be are so just like um uh my me it's i'm".split(' '))

const round1 = (x) => Math.round(x * 10) / 10
const per1000 = (n, words) => (words ? round1((1000 * n) / words) : 0)
export const tokens = (t) => String(t ?? '').toLowerCase().replace(/[’‘]/g, "'").match(/[a-z0-9]+(?:'[a-z]+)*/g) ?? []
const grams = (ws, n) => {
  const out = []
  for (let i = 0; i + n <= ws.length; i++) out.push(ws.slice(i, i + n).join(' '))
  return out
}
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const countPhrase = (ws, phrase) => {
  const p = phrase.split(' ')
  let n = 0
  for (let i = 0; i + p.length <= ws.length; i++) if (p.every((w, k) => ws[i + k] === w)) n++
  return n
}

/** The sentences of a punctuated text, at most n. */
const sentencesOf = (text, n) => (String(text).match(/[^.!?]+[.!?]+/g) ?? []).map((s) => s.trim()).filter(Boolean).slice(0, n)

/**
 * One caption: { words, sec, wpm, marks, marksPer100, punctuated, wordsPerSentence, firstPerson, we, firstSentences, opening }.
 * Sentence numbers need punctuation: a file with 3 marks or fewer per 100 words gives null for them.
 */
export function videoPace(vtt) {
  const cues = parseVtt(vtt)
  const text = cues.map((c) => c.text).join(' ')
  const ws = tokens(text)
  const words = ws.length
  const sec = cues.length ? cues.at(-1).end - cues[0].start : 0
  const marks = (text.match(/[.,!?]/g) ?? []).length
  const ends = (text.match(/[.!?]+/g) ?? []).length
  const marksPer100 = words ? round1((100 * marks) / words) : 0
  const punctuated = marksPer100 > 3
  return {
    words, sec: round1(sec), wpm: sec > 0 ? Math.round((words * 60) / sec) : null, marks, marksPer100, punctuated,
    wordsPerSentence: punctuated && ends ? round1(words / ends) : null,
    firstPerson: per1000(ws.filter((w) => FIRST_PERSON.has(w)).length, words),
    we: per1000(ws.filter((w) => ['we', "we're", "we've", "we'll", 'us', 'our'].includes(w)).length, words),
    firstSentences: punctuated ? sentencesOf(text, 2) : null,
    opening: text.split(/\s+/).slice(0, 30).join(' '),
  }
}

const avg = (xs) => {
  const v = xs.filter((x) => typeof x === 'number')
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}

/** Every caption, per channel and for the field. files: captionFiles. range: [min, max] wpm to name the channels inside it. */
export function pace(files, { range = null, read = readCaption } = {}) {
  const videos = files.map((f) => ({ channel: f.channel, id: f.id, ...videoPace(read(f)) }))
  const names = [...new Set(videos.map((v) => v.channel))]
  const channels = names.map((channel) => {
    const vs = videos.filter((v) => v.channel === channel)
    const a = (k) => avg(vs.map((v) => v[k]))
    const r = (x, f) => (x === null ? null : f(x))
    return { channel, videos: vs.length, words: vs.reduce((s, v) => s + v.words, 0), wpm: r(a('wpm'), Math.round), wordsPerSentence: r(a('wordsPerSentence'), round1), firstPerson: r(a('firstPerson'), round1) }
  })
  const wpms = channels.map((c) => c.wpm).filter((x) => x !== null)
  const field = {
    channels: channels.length, videos: videos.length, words: videos.reduce((s, v) => s + v.words, 0),
    medianWpm: wpms.length ? Math.round(median(wpms)) : null, minWpm: wpms.length ? Math.min(...wpms) : null, maxWpm: wpms.length ? Math.max(...wpms) : null,
    medianWordsPerSentence: median(channels.map((c) => c.wordsPerSentence).filter((x) => x !== null)),
    ...(range ? { range, inRange: channels.filter((c) => c.wpm !== null && c.wpm >= range[0] && c.wpm <= range[1]).map((c) => c.channel) } : {}),
  }
  return { field, channels, videos }
}

export function paceText(r) {
  const f = r.field
  const out = [`${f.channels} channels, ${f.videos} videos, ${f.words} words`, '']
  for (const c of r.channels) out.push(`${c.channel.padEnd(16)} ${String(c.videos).padStart(2)} videos  ${c.wpm ?? '-'} wpm  ${c.wordsPerSentence ?? '-'} words a sentence  I ${c.firstPerson} per 1,000`)
  out.push('', `median channel ${f.medianWpm} wpm (${f.minWpm} to ${f.maxWpm})${f.range ? `; inside ${f.range.join('-')}: ${f.inRange.join(', ') || 'none'}` : ''}`)
  if (f.medianWordsPerSentence !== null) out.push(`median channel sentence ${round1(f.medianWordsPerSentence)} words (punctuated files only)`)
  out.push('', 'openings:')
  for (const v of r.videos) out.push(`  ${v.channel} ${v.id}: ${v.firstSentences ? v.firstSentences.join(' ') : `${v.opening} (no punctuation)`}`)
  return out.join('\n')
}

function markersOf(ws) {
  const out = {}
  for (const [g, list] of Object.entries(MARKERS)) out[g] = Object.fromEntries(list.map((m) => [m, per1000(countPhrase(ws, m), ws.length)]))
  return out
}

/**
 * The lexicon: { field: { channels, videos, words }, markers, markerChannels, ngrams: { 2: [...], 3: [...] }, talk? }.
 * ngrams are those minChannels or more channels use (default: half of them), not made of stop words alone, top `top` each.
 * field: a saved lexicon (a style's lexicon.json) instead of captions. talk: our text, counted the same way.
 */
export function lexicon(files, { minChannels, top = 40, talk = null, field = null, read = readCaption } = {}) {
  let r
  if (field) r = { field: field.field, markers: field.markers, markerChannels: field.markerChannels ?? {}, ngrams: field.ngrams ?? {} }
  else {
    const chan = new Map()
    for (const f of files) chan.set(f.channel, [...(chan.get(f.channel) ?? []), tokens(captionText(read(f)))])
    const all = [...chan.values()].flat()
    const words = all.reduce((s, ws) => s + ws.length, 0)
    const flat = all.flat()
    const min = minChannels ?? Math.max(1, Math.ceil(chan.size / 2))
    const markerChannels = {}
    for (const [g, list] of Object.entries(MARKERS)) markerChannels[g] = Object.fromEntries(list.map((m) => [m, [...chan.values()].filter((vids) => vids.some((ws) => countPhrase(ws, m))).length]))
    const ngrams = {}
    for (const n of [2, 3]) {
      const df = new Map()
      const tf = new Map()
      for (const vids of chan.values()) {
        const seen = new Set()
        for (const ws of vids) for (const g of grams(ws, n)) {
          tf.set(g, (tf.get(g) ?? 0) + 1)
          seen.add(g)
        }
        for (const g of seen) df.set(g, (df.get(g) ?? 0) + 1)
      }
      ngrams[n] = [...df].filter(([g, d]) => d >= min && !g.split(' ').every((w) => STOP.has(w)))
        .sort((a, b) => b[1] - a[1] || tf.get(b[0]) - tf.get(a[0]) || a[0].localeCompare(b[0]))
        .slice(0, top).map(([gram, channels]) => ({ gram, channels, per1000: per1000(tf.get(gram), words) }))
    }
    r = { field: { channels: chan.size, videos: files.length, words }, markers: markersOf(flat), markerChannels, ngrams }
  }
  if (talk !== null) {
    const ws = tokens(talk)
    const ng = {}
    for (const n of Object.keys(r.ngrams)) ng[n] = Object.fromEntries(r.ngrams[n].map((g) => [g.gram, per1000(countPhrase(ws, g.gram), ws.length)]))
    r.talk = { words: ws.length, markers: markersOf(ws), ngrams: ng }
  }
  return r
}

export function lexiconText(r) {
  const out = [`${r.field.channels} channels, ${r.field.videos} videos, ${r.field.words} words${r.talk ? `; talk ${r.talk.words} words` : ''}`, '', `markers per 1,000 words: field${r.talk ? ' | talk' : ''}${Object.keys(r.markerChannels).length ? ', then channels that use it' : ''}`]
  const num = (x) => x.toFixed(1).padStart(6)
  for (const [g, m] of Object.entries(r.markers)) {
    out.push(`${g}:`)
    for (const [k, v] of Object.entries(m)) {
      const ch = r.markerChannels?.[g]?.[k]
      out.push(`  ${k.padEnd(14)} ${num(v)}${r.talk ? ` | ${num(r.talk.markers[g]?.[k] ?? 0)}` : ''}${ch !== undefined ? `  ${ch}` : ''}`)
    }
  }
  for (const [n, list] of Object.entries(r.ngrams)) {
    out.push('', `${n}-grams by channels that use them (per 1,000 words${r.talk ? ' | talk' : ''}):`)
    for (const g of list) out.push(`  ${g.gram.padEnd(24)} ${String(g.channels).padStart(3)} ${num(g.per1000)}${r.talk ? ` | ${num(r.talk.ngrams[n]?.[g.gram] ?? 0)}` : ''}`)
  }
  return out.join('\n')
}

const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`

/** A caption's words in order: [{ raw, w, at }]: the word as written, its token, its cue's start. */
function timedWords(vtt) {
  const out = []
  for (const c of parseVtt(vtt)) for (const raw of c.text.split(/[\s-]+/)) {
    const w = tokens(raw)[0]
    if (w) out.push({ raw, w, at: c.start })
  }
  return out
}

/**
 * Candidate phrases counted over the captions, for mining a bank: [{ phrase, channels, hits, examples }] in the order given.
 * examples: up to `max` hits, one channel at a time, each { channel, id, t, url, quote } with `around` words either side.
 */
export function phrases(files, list, { around = 12, max = 3, read = readCaption } = {}) {
  const vids = files.map((f) => ({ ...f, words: timedWords(read(f)) }))
  return list.map((phrase) => {
    const p = tokens(phrase)
    const found = []
    if (p.length) for (const v of vids) {
      for (let i = 0; i + p.length <= v.words.length; i++) {
        if (!p.every((w, k) => v.words[i + k].w === w)) continue
        const at = v.words[i].at
        found.push({ channel: v.channel, id: v.id, t: mmss(at), url: `https://www.youtube.com/watch?v=${v.id}&t=${Math.floor(at)}s`, quote: v.words.slice(Math.max(0, i - around), i + p.length + around).map((x) => x.raw).join(' ') })
      }
    }
    const chans = [...new Set(found.map((f) => f.channel))]
    const examples = []
    for (let round = 0; examples.length < max && examples.length < found.length; round++) {
      const before = examples.length
      for (const c of chans) {
        const hit = found.filter((f) => f.channel === c)[round]
        if (hit && examples.length < max) examples.push(hit)
      }
      if (examples.length === before) break
    }
    return { phrase, channels: chans.length, hits: found.length, examples }
  })
}

export function phrasesText(list) {
  return list.map((p) => [`${p.phrase}  ${p.channels} channels, ${p.hits} hits`, ...p.examples.map((e) => `  ${e.channel} ${e.id} ${e.t}: ${e.quote}`)].join('\n')).join('\n')
}
