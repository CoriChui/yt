// A first-pass test of title claims against outlier scores. The rows are other channels' winners only, so this
// can show a lead and never prove a rule. Pure: the CLI reads the files and writes the report.
import { median } from './score.mjs'

const FIRST_PERSON_WORDS = /^(my|me|we|our)$/i

/** What a title looks like: length, a digit, first person, Title Case. */
export function titleFeatures(title) {
  const text = String(title ?? '').trim()
  const tokens = text.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/g) ?? []
  const firstPerson = tokens.some(t => {
    const n = t.replace('’', "'")
    return n === 'I' || n === "I'm" || n === "I've" || FIRST_PERSON_WORDS.test(n)
  })
  const long = tokens.filter(t => t.replace(/['’]/g, '').length >= 4)
  const allCaps = text !== text.toLowerCase() && text === text.toUpperCase()
  return {
    chars: text.length,
    words: text.split(/\s+/).filter(Boolean).length,
    hasNumber: /\d/.test(text),
    firstPerson,
    titleCase: !allCaps && long.length > 0 && long.every(t => /^[A-Z]/.test(t)),
  }
}

const BUCKETS = [
  ['up to 40', c => c <= 40],
  ['41 to 60', c => c > 40 && c <= 60],
  ['over 60', c => c > 60],
]

/** rows: [{ id, title, score }]. Deduped by id; the median score with and without each feature, and by length bucket. */
export function titleTest(rows) {
  const seen = new Set()
  const unique = []
  for (const r of rows) {
    if (!r || seen.has(r.id) || !Number.isFinite(r.score)) continue
    seen.add(r.id)
    unique.push({ ...titleFeatures(r.title), score: r.score })
  }
  const split = (key) => {
    const w = unique.filter(r => r[key])
    const wo = unique.filter(r => !r[key])
    return { with: { n: w.length, median: median(w.map(r => r.score)) }, without: { n: wo.length, median: median(wo.map(r => r.score)) } }
  }
  return {
    n: unique.length,
    features: { hasNumber: split('hasNumber'), firstPerson: split('firstPerson'), titleCase: split('titleCase') },
    length: BUCKETS.map(([bucket, f]) => {
      const mine = unique.filter(r => f(r.chars))
      return { bucket, n: mine.length, median: median(mine.map(r => r.score)) }
    }),
  }
}

const m = v => (v === null || v === undefined ? 'none' : `${+v.toFixed(2)}x`)

/** The report. Counts and medians only: no title and no channel is named. */
export function renderTitleTest(result, { date, folders }) {
  const name = { hasNumber: 'a number in the title', firstPerson: 'first person (I, my, we)', titleCase: 'Title Case' }
  const lines = [
    '# Title test on outlier rows',
    '',
    `Run on ${date}: ${result.n} unique titles from ${folders} searches. The score is views over the channel's usual views, and the table shows the median.`,
    '',
    'Read it as a lead and never as proof. Three caveats:',
    '',
    '- These are winners only. Every row is an outlier, so the test compares winners with winners and cannot say what makes a title lose.',
    '- One search per folder, so the rows lean to the topics we searched.',
    '- The rows hold titles only, because thumbnails are not stored, so no thumbnail claim can be checked here.',
    '',
    '## Features',
    '',
    '| Feature | With: titles | With: median | Without: titles | Without: median |',
    '|---|---|---|---|---|',
  ]
  for (const [k, label] of Object.entries(name)) {
    const f = result.features[k]
    lines.push(`| ${label} | ${f.with.n} | ${m(f.with.median)} | ${f.without.n} | ${m(f.without.median)} |`)
  }
  lines.push('', '## Length', '', '| Characters | Titles | Median |', '|---|---|---|')
  for (const b of result.length) lines.push(`| ${b.bucket} | ${b.n} | ${m(b.median)} |`)
  lines.push('', 'The hypotheses these feed are in `hypotheses.md` (R69, R123 and the title rules).', '')
  return lines.join('\n')
}
