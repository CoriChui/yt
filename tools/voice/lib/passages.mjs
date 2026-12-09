// The passage bank (docs/how-to/draft-the-voice.md): real stretches of continuous talk, 20 to 60 seconds, each with its source and
// the situation it was said in. A phrase says how a person words one thing; a passage shows how talk runs: the asides, the
// reactions, a sentence that leans on the one before. The writer reads some to write a whole monologue; a held-out set is kept
// from the writer for the blind judge (lib/judge.mjs). Cut by script from caption files, so the pick is the same twice.
// Like the phrase bank it lives outside the repo (its quotes name vendors), next to bank.json.
import { existsSync, readFileSync } from 'node:fs'

import { validate } from '../../core/lib/validate.mjs'
import { parseVtt, readCaption } from './captions.mjs'
import { tokens } from './measure.mjs'

export const SITUATIONS = ['setup', 'build', 'failure', 'turn', 'comeback', 'verdict', 'ending']
/** How many of 50 passages each situation gets; a smaller bank gets its share. */
const WEIGHT = { setup: 6, build: 8, failure: 9, turn: 7, comeback: 6, verdict: 7, ending: 7 }
const WORDS = {
  failure: /\b(?:broke|broken|bug|bugs|crash(?:ed|es)?|fail(?:ed|s|ure)?|wrong|stuck|error|terrible|awful|doesn't work|didn't work|not working|nothing happened|disaster)\b/g,
  comeback: /\b(?:finally|it works|works now|fixed|got it|it worked|there we go|working now)\b/g,
  turn: /\b(?:but then|turns? out|however|suddenly|instead|wait|plot twist|it turned out)\b/g,
  verdict: /\b(?:overall|honestly|in the end|not bad|pretty good|looks good|looks bad|is it fun|so yeah|i think it'?s)\b/g,
}
const FIRST = new Set(['i', "i'm", "i've", "i'll", "i'd", 'my', 'me'])
const hits = (text, re) => (String(text).toLowerCase().replace(/[’‘]/g, "'").match(re) ?? []).length
const mmss = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`
const round1 = (x) => Math.round(x * 10) / 10

/** The situation a stretch of talk was said in: its place in the video first (the opening, the last stretch), then its words. */
export function situationOf(text, { startSec, totalSec }) {
  if (totalSec > 0 && startSec >= totalSec * 0.88) return 'ending'
  if (startSec < 90) return 'setup'
  for (const s of ['failure', 'comeback', 'turn', 'verdict']) if (hits(text, WORDS[s]) >= 2) return s
  return 'build'
}

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ')
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ')
/** A whole number as words: 1112 is "one thousand one hundred twelve". Over a million it is read digit by digit. */
export function numberWords(value) {
  const n = Number(value)
  if (!Number.isSafeInteger(n) || n < 0) return String(value)
  if (n < 20) return ONES[n]
  if (n < 100) return TENS[Math.floor(n / 10) - 2] + (n % 10 ? ` ${ONES[n % 10]}` : '')
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberWords(n % 100)}` : ''}`
  if (n < 1e6) return `${numberWords(Math.floor(n / 1000))} thousand${n % 1000 ? ` ${numberWords(n % 1000)}` : ''}`
  return String(n).split('').map((d) => ONES[Number(d)]).join(' ')
}

/**
 * Our lines and real captions made to look alike, the one normalizer for both sides of the blind judge: lower case, no
 * punctuation, [bracketed] sounds out, $ amounts, clock times and digits as words, "chat gpt" as "chatgpt", um and uh removed.
 */
export function normalizeTalk(t) {
  return String(t ?? '')
    .replace(/[’‘]/g, "'")
    .replace(/\[[^\]]*\]/g, ' ')
    .toLowerCase()
    .replace(/\$\s?(\d[\d,]*)/g, '$1 dollars')
    .replace(/(\d),(\d{3})/g, '$1$2')
    .replace(/(\d+):(\d\d)\b/g, (_, m, s) => ` ${numberWords(m)} ${numberWords(s)} `)
    .replace(/\d+/g, (d) => ` ${numberWords(d)} `)
    .replace(/chat[ -]gpt/g, 'chatgpt')
    .replace(/gpt-/g, 'gpt ')
    .replace(/[^a-z' ]+/g, ' ')
    .replace(/\b(?:um+|uh+|uhm|erm)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Every run of cues that follow each other (a pause of 3 s or less) and last minSec to maxSec, about `target` s each, one after
 * the other through each video: [{ channel, video, startSec, sec, t, text, words, situation, score }]. score: first person per word.
 */
export function cutPassages(files, { target = 35, minSec = 20, maxSec = 60, read = readCaption } = {}) {
  const out = []
  for (const f of files) {
    const cues = parseVtt(read(f))
    if (!cues.length) continue
    const total = cues.at(-1).end
    let i = 0
    while (i < cues.length) {
      let j = i
      while (j + 1 < cues.length && cues[j].end - cues[i].start < target && cues[j + 1].start - cues[j].end <= 3) j++
      const startSec = cues[i].start
      const sec = cues[j].end - startSec
      const text = cues.slice(i, j + 1).map((c) => c.text).join(' ').replace(/\s+/g, ' ').trim()
      const ws = tokens(text)
      if (sec >= minSec && sec <= maxSec && ws.length >= 40) {
        out.push({ channel: f.channel, video: f.id, startSec, sec: round1(sec), t: mmss(startSec), text, words: ws.length, situation: situationOf(text, { startSec, totalSec: total }), score: ws.filter((w) => FIRST.has(w)).length / ws.length })
      }
      i = j + 1
    }
  }
  return out
}

/** How many passages each situation gets out of n, the weights scaled, the remainder to the biggest. */
function quotas(n) {
  const sum = Object.values(WEIGHT).reduce((a, b) => a + b, 0)
  const q = Object.fromEntries(SITUATIONS.map((s) => [s, Math.floor((WEIGHT[s] * n) / sum)]))
  let left = n - Object.values(q).reduce((a, b) => a + b, 0)
  for (const s of [...SITUATIONS].sort((a, b) => WEIGHT[b] - WEIGHT[a])) if (left-- > 0) q[s]++
  return q
}

/** Picks `want` from the candidates, one channel after another so no channel dominates; within a channel the most personal talk. */
function spread(cands, want, taken) {
  const by = new Map()
  for (const c of cands) by.set(c.channel, [...(by.get(c.channel) ?? []), c])
  for (const list of by.values()) list.sort((a, b) => b.score - a.score || a.video.localeCompare(b.video) || a.startSec - b.startSec)
  const out = []
  while (out.length < want) {
    const open = [...by.entries()].filter(([, l]) => l.length)
    if (!open.length) break
    open.sort((a, b) => (taken.get(a[0]) ?? 0) - (taken.get(b[0]) ?? 0) || a[0].localeCompare(b[0]))
    const [channel, list] = open[0]
    out.push(list.shift())
    taken.set(channel, (taken.get(channel) ?? 0) + 1)
  }
  return out
}

/**
 * The passage bank: { version: 1, passages } of n passages (default 50) cut from the caption files, spread over the channels and
 * the situations. About a third are held out for the judge. owner: the owner's own spoken sample as one more passage.
 */
export function buildPassages(files, { n = 50, owner = null, read = readCaption, ...cut } = {}) {
  const cands = cutPassages(files, { read, ...cut })
  const taken = new Map()
  const chosen = []
  const q = quotas(n)
  for (const s of SITUATIONS) chosen.push(...spread(cands.filter((c) => c.situation === s), q[s], taken))
  // a situation the captions don't have enough of: the nearest talk makes up the number
  if (chosen.length < n) {
    const used = new Set(chosen)
    chosen.push(...spread(cands.filter((c) => !used.has(c)), n - chosen.length, taken))
  }
  const order = (c) => SITUATIONS.indexOf(c.situation)
  chosen.sort((a, b) => order(a) - order(b) || a.channel.localeCompare(b.channel) || a.video.localeCompare(b.video) || a.startSec - b.startSec)
  const seen = new Map()
  const passages = chosen.map((c) => {
    const k = seen.get(c.situation) ?? 0
    seen.set(c.situation, k + 1)
    const size = chosen.filter((x) => x.situation === c.situation).length
    const { score, startSec, ...rest } = c
    return { ...rest, sec: c.sec, url: `https://www.youtube.com/watch?v=${c.video}&t=${Math.floor(startSec)}s`, ...(size >= 2 && k % 3 === 1 ? { holdout: true } : {}) }
  })
  if (owner) {
    const text = String(owner).replace(/\s+/g, ' ').trim()
    const words = tokens(text).length
    passages.push({ situation: 'setup', channel: 'owner', sec: round1(words / 2.5), words, text, owner: true })
  }
  return { version: 1, passages: passages.map((p, i) => ({ id: `p${String(i + 1).padStart(3, '0')}`, ...p })) }
}

/** The bank from its file, checked. Throws one clear line. */
export function loadPassages(file) {
  if (!existsSync(file)) throw new Error(`no passage bank at ${file}`)
  let bank
  try {
    bank = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`could not read the passage bank ${file}: ${e.message}`)
  }
  const bad = validate('voice-passages', bank)
  if (bad.length) throw new Error(bad.slice(0, 4).join('\n').replace(/^voice-passages\.json/gm, file))
  return bank.passages
}

/** How many passages per situation: { situation: { all, held } }, held-out ones counted apart. */
export function passageCounts(list) {
  const out = {}
  for (const p of list) {
    const c = (out[p.situation] ??= { all: 0, held: 0 })
    c.all++
    if (p.holdout) c.held++
  }
  return out
}

/** What the writer reads: the passages that are not held out, one situation if asked. Throws on a situation nobody has. */
export function passagesText(list, { situation = null } = {}) {
  if (situation && !list.some((p) => p.situation === situation)) throw new Error(`no situation "${situation}" in the passages: ${[...new Set(list.map((p) => p.situation))].join(', ')}`)
  const shown = list.filter((p) => !p.holdout && (!situation || p.situation === situation))
  const counts = passageCounts(list)
  const head = Object.entries(counts).map(([s, c]) => `${s} ${c.all - c.held}`).join(', ')
  return [
    `${shown.length} passages${situation ? ` for ${situation}` : ''} (the writer's set; ${list.filter((p) => p.holdout).length} more are held out for the judge). By situation: ${head}`,
    ...shown.map((p) => `\n${p.id} [${p.situation}] ${p.owner ? "the owner's own take" : `${p.channel} ${p.t ?? ''}`.trim()}${p.sec ? `, ${Math.round(p.sec)} s, ${p.words} words` : ''}\n${p.text}`),
  ].join('\n')
}
