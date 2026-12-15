// The clone read-aloud check for yt voice auto: the top versions of a beat are read by the channel's voice clone, the
// reading is transcribed back, and three things are checked: the words come back as written (no garbled names), the
// reading fits the beat's room, and nothing stalls in the middle. The clone and the transcriber are passed in (mocked
// in tests). Readings are cached by a hash of the line, the voice and the model, so a line is paid for once.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

export const READ_MATCH = 0.85 // share of the written words that must come back, in order
export const STALL_SEC = 0.9 // a pause inside the line longer than this is a stall
export const SLACK = 1.0 // reading seconds allowed over the room

const words = (s) => String(s ?? '').toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean)

/** Length of the longest common run of words, in order (a plain LCS). */
function lcs(a, b) {
  let prev = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i++) {
    const cur = [0]
    for (let j = 1; j <= b.length; j++) cur[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1])
    prev = cur
  }
  return prev[b.length]
}

/** Names and numbers in the written line: a capital letter not at the start of a sentence, or a digit. */
function namesOf(text) {
  const out = []
  const t = String(text ?? '').replace(/\[[^\]]*\]/g, ' ')
  const re = /(^|[.!?]\s+)?([\p{Lu}][\p{L}\p{N}]*|\d[\p{N}.,]*)/gu
  for (const m of t.matchAll(re)) if (!m[1] || /^\d/.test(m[2])) out.push(...words(m[2]))
  return [...new Set(out)]
}

/**
 * The check on one reading. read: { sec, words: [{ word, start, end }] }. Returns { ok, fails: [..], match, sec }.
 * The first fail is the one to show.
 */
export function checkRead(text, read, { roomSec = null, matchMin = READ_MATCH, stallSec = STALL_SEC, slack = SLACK } = {}) {
  const fails = []
  const want = words(String(text ?? '').replace(/\[[^\]]*\]/g, ' '))
  const got = words((read.words ?? []).map((w) => w.word).join(' '))
  const match = want.length ? lcs(want, got) / want.length : 1
  if (match < matchMin) fails.push(`transcript: only ${Math.round(match * 100)}% of the words came back`)
  const heard = new Set(got)
  const lost = namesOf(text).filter((n) => !heard.has(n))
  if (lost.length) fails.push(`names: ${lost.join(', ')} not heard`)
  if (roomSec !== null && read.sec > roomSec + slack) fails.push(`length: ${read.sec.toFixed(1)}s read, room ${roomSec.toFixed(1)}s`)
  const w = read.words ?? []
  for (let i = 1; i < w.length; i++) {
    const gap = w[i].start - w[i - 1].end
    if (gap > stallSec) {
      fails.push(`stall: ${gap.toFixed(1)}s pause after "${w[i - 1].word}"`)
      break
    }
  }
  return { ok: !fails.length, fails, match, sec: read.sec }
}

/** The cache key of a reading. */
export const readKey = (text, { voiceId = '', model = '', tag = '' } = {}) => createHash('sha256').update(JSON.stringify([text, voiceId, model, tag])).digest('hex').slice(0, 20)

/**
 * A checker for lines: (text, { roomSec }) -> { ok, fails, match, sec, cached }.
 *   speak(text) -> wav bytes (the clone)        transcribe(file) -> [{ word, start, end }]
 *   dir: the cache folder, or null for none      reads are kept as <key>.json (the words and the length), never the audio
 */
export function readChecker({ speak, transcribe, dir = null, key = {}, tmp, opts = {} }) {
  return async (text, { roomSec = null } = {}) => {
    const file = dir ? path.join(dir, `${readKey(text, key)}.json`) : null
    let read = null
    let cached = false
    if (file && fs.existsSync(file)) {
      try { read = JSON.parse(fs.readFileSync(file, 'utf8')); cached = true } catch { read = null }
    }
    if (!read) {
      const bytes = await speak(text)
      const wav = path.join(tmp, `${readKey(text, key)}.wav`)
      fs.writeFileSync(wav, bytes)
      try {
        const w = await transcribe(wav)
        read = { sec: w.length ? w[w.length - 1].end : 0, words: w }
      } finally {
        fs.rmSync(wav, { force: true })
      }
      if (file) {
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(file, `${JSON.stringify(read)}\n`)
      }
    }
    return { ...checkRead(text, read, { roomSec, ...opts }), cached }
  }
}
