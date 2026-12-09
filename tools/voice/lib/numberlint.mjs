// The number lint (docs/how-to/draft-the-voice.md, "What lint looks for"): the tells of a script that has numbers a person would
// not say so exactly. A speaker says "about four hundred rooms", not "four hundred twelve". Warnings only, never an error.
// Used by yt voice lint and, for its fix step, by yt voice factcheck.
const SMALL = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety'
const SCALE = 'hundred|thousand|million'
// "two hundred", "one thousand two hundred fifty", "twenty-five thousand": a number word run that has a scale word in it
const WORDS = new RegExp(`\\b(?:(?:${SMALL})(?:[ -](?:${SMALL}))?[ -](?:${SCALE})(?:[ -](?:and|${SMALL}|${SCALE}))*)\\b`, 'gi')
const DIGITS = /(?<![\d:.$])(?:\d{1,3}(?:,\d{3})+|\d{3,})(?![\d:])/g
const CLOCK = /(?<![\d:])\d{1,2}:\d{2}(?![\d:])/g
const DOLLAR = /\$\s?\d[\d,.]*/g
const SORRY = /\bsorry\b/gi
const HEDGE = /\b(?:about|like|around|almost|nearly|over|under|roughly|more than|less than)\s+$/
const YEAR_LEAD = /\b(?:in|since|by|of|until|from)\s+$/

const hedged = (before) => HEDGE.test(before.toLowerCase())

/** What is off in one line of voice: [{ id, text, detail }]. ids: big-number, clock-time, dollars, sorry. */
export function numberFindings(text) {
  const t = String(text ?? '').replace(/[’‘]/g, "'")
  const out = []
  const seen = []
  const take = (re, id, detail, skip) => {
    for (const m of t.matchAll(re)) {
      const at = m.index
      if (seen.some(([a, b]) => at < b && at + m[0].length > a)) continue
      seen.push([at, at + m[0].length])
      if (skip?.(m, at)) continue
      out.push({ id, text: m[0], detail: typeof detail === 'function' ? detail(m[0]) : detail, at })
    }
  }
  take(CLOCK, 'clock-time', (x) => `"${x}" is a game clock time; a speaker says it loosely ("a couple of minutes in")`)
  take(DOLLAR, 'dollars', (x) => `"${x}": no money in the voice`)
  take(WORDS, 'big-number', (x) => `"${x}" is an exact big number; say it rounded with about or like, or drop it`, (m, at) => hedged(t.slice(0, at)))
  take(DIGITS, 'big-number', (x) => `"${x}" is an exact big number; say it rounded with about or like, or drop it`, (m, at) => {
    const n = Number(m[0].replace(/,/g, ''))
    return hedged(t.slice(0, at)) || (n >= 1900 && n <= 2100 && !m[0].includes(',') && YEAR_LEAD.test(t.slice(0, at).toLowerCase()))
  })
  take(SORRY, 'sorry', () => '"sorry" as a self-correction is a tell; a speaker just says the right word')
  return out.sort((a, b) => a.at - b.at).map(({ at, ...rest }) => rest)
}
