// `yt motion suggest`: plain, deterministic picks from the catalog for one sentence about a shot. No model calls.
// A candidate scores by how many words of the sentence appear in its name (3 each), tags and id (2) and desc (1). Only
// candidates that score at least 2 are picked. At most one pick per category. Candidates that carry rule "warn" are never
// picked on their own, and nothing is picked that clashes with a pick already made. A "goes" pair with a pick adds to the
// score, and so does a scope of screen or both when --screen is on.
import { clashesOf } from './compose.mjs'
import { SCREEN_TAG, inScreen, unverifiedOf } from './catalog.mjs'

const STOP = new Set(('a an the and or of to in on at is are was were be been it its this that these those with for from by as into over under ' +
  'then than so we you i my our your his her their shot shows show says say what where when how while just very more most some any all one two ' +
  'there here out up down off about like can will would should could has have had not no yes do does did').split(' '))

/** Lower-case words of at least 3 letters, without filler, with a light stem (plural, -ing, -ed). */
export function words(text) {
  const out = []
  for (const w of String(text ?? '').toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (w.length < 3 || STOP.has(w)) continue
    out.push(stem(w))
  }
  return [...new Set(out)]
}
function stem(w) {
  for (const [suf, min] of [['ing', 5], ['ed', 5], ['es', 5], ['s', 4]]) {
    if (w.length >= min && w.endsWith(suf) && !w.endsWith('ss')) return w.slice(0, -suf.length)
  }
  return w
}

const WORD_SCORE = { name: 3, tags: 2, desc: 1 }
// one word in a description alone is too weak: a name or tag match, or two description words
const MIN_SCORE = 2
const GOES_BONUS = 1.5
const SCREEN_BONUS = 2.5
const HOUSE_BONUS = 0.25

/** The word-match score of one component for the shot's words, and the words that matched. */
export function matchScore(c, shotWords) {
  const fields = {
    name: new Set(words(`${c.name} ${c.id.replace(/-/g, ' ')}`)),
    // the screen tag is derived from scope; as a word it only counts for components made for screen recordings alone,
    // so a shot that says "screen" does not match every component scoped both
    tags: new Set(words([...(c.tags ?? []).filter((t) => t !== SCREEN_TAG), ...(c.scope === 'screen' ? [SCREEN_TAG] : [])].join(' '))),
    desc: new Set(words(c.desc)),
  }
  let score = 0
  const hit = []
  for (const w of shotWords) {
    const where = ['name', 'tags', 'desc'].find((f) => fields[f].has(w))
    if (where) {
      score += WORD_SCORE[where]
      hit.push(w)
    }
  }
  return { score, hit }
}

/** The closest alternatives for a shot. They can share a category because they are reviewed separately. */
export function findReferences({ components, entries, shotWords, screen }) {
  const matches = [...components, ...entries].map((item) => {
    const { score, hit } = matchScore(item, shotWords)
    return { item, score, hit, rank: score + (screen && inScreen(item) ? SCREEN_BONUS : 0) }
  }).filter(({ score }) => score >= MIN_SCORE)
  const multiWordMatches = matches.filter(({ hit }) => hit.length > 1)
  const ranked = (multiWordMatches.length ? multiWordMatches : matches).sort((a, b) => b.rank - a.rank)
  const byId = new Map(components.map((item) => [item.id, item]))
  const found = new Map()
  for (const { item } of ranked) {
    const displayed = byId.get(item.component) ?? item
    found.set(displayed.id, displayed)
    if (found.size === 3) break
  }
  return [...found.values()]
}

/**
 * Proposes a stack. input: { components, shot, screen?, pick?: [id] }. Returns { picks: [{ id, cat, why, source }], problems: [text] }.
 * Problems are refusals about --pick (an unknown id, a clash between picks); a rule warning on a pick is a note in its why, not a refusal.
 */
export function suggestStack({ components, shot, screen = false, pick = [] }) {
  const byId = new Map(components.map((c) => [c.id, c]))
  const problems = []
  const picked = []
  for (const id of [...new Set(pick)]) {
    const c = byId.get(id)
    if (!c) problems.push(`unknown id "${id}" (not in the library)`)
    else picked.push(c)
  }
  for (const cl of clashesOf(picked)) problems.push(`picks ${cl.a} and ${cl.b} clash: ${cl.why}`)
  if (problems.length) return { picks: [], problems }

  const shotWords = words(shot)
  const picks = picked.map((c) => {
    const m = matchScore(c, shotWords)
    const bits = [m.hit.length ? `matches "${m.hit.join('", "')}"` : 'your pick']
    if (c.rule === 'warn') bits.push(`rule warning: ${c.ruleNote ?? 'check the channel rules'}`)
    if (unverifiedOf(c).length) bits.push('some numbers unverified')
    return { id: c.id, cat: c.cat, why: `${bits.join('; ')}`, source: 'pick' }
  })
  const chosen = [...picked]
  const taken = new Set(picked.map((c) => c.cat))

  const candidates = components
    .filter((c) => c.rule !== 'warn' && !taken.has(c.cat))
    .map((c, order) => ({ c, order, ...matchScore(c, shotWords) }))
    .filter((x) => x.score >= MIN_SCORE)
  // greedy: each round takes the best candidate in a category not yet filled, counting goes pairs with what is chosen
  for (;;) {
    let best = null
    for (const x of candidates) {
      if (taken.has(x.c.cat)) continue
      if (clashesOf([...chosen, x.c]).some((cl) => cl.a === x.c.id || cl.b === x.c.id)) continue
      const pairs = chosen.filter((p) => p.goes?.includes(x.c.id) || x.c.goes?.includes(p.id))
      const isScreen = screen && inScreen(x.c)
      const total = x.score + pairs.length * GOES_BONUS + (isScreen ? SCREEN_BONUS : 0) + (x.c.house ? HOUSE_BONUS : 0)
      if (!best || total > best.total || (total === best.total && x.order < best.x.order)) best = { x, total, pairs, isScreen }
    }
    if (!best) break
    const { x, pairs, isScreen } = best
    const bits = [`matches "${x.hit.join('", "')}"`]
    if (pairs.length) bits.push(`goes with ${pairs.map((p) => p.id).join(', ')}`)
    if (isScreen) bits.push(x.c.scope === 'screen' ? 'made for screen recordings' : 'fits screen recordings and scenes')
    if (unverifiedOf(x.c).length) bits.push('some numbers unverified')
    picks.push({ id: x.c.id, cat: x.c.cat, why: bits.join('; '), source: 'auto' })
    chosen.push(x.c)
    taken.add(x.c.cat)
  }
  return { picks, problems }
}
