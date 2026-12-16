// yt refs find: collect candidates, write the finder's brief, check its concept scores, pick the set.
// The CLI never starts the agent. It writes a brief and stops; run again, it reads concept.json.
import fs from 'node:fs'
import path from 'node:path'

import { fetchFeed as realFetchFeed } from './rss.mjs'
import { listingOf as realListingOf, rankKey } from './baseline.mjs'
import { buildQueries, queriesHash } from './inputs.mjs'
import { refsConfig, sharedDir, studyDir, studyKey } from './paths.mjs'
import { existingRows as realExistingRows, makeRunSearch, provenCandidates } from './proven.mjs'
import { readRecord, writeRecord } from './records.mjs'
import { makeSearch, trendingCandidates } from './trending.mjs'

const HOUR = 3600 * 1000
const fold = (q) => String(q).trim().replace(/\s+/g, ' ').toLowerCase()
const round1 = (n) => (n === null || n === undefined ? null : Math.round(n * 10) / 10)

// A drop that only says "the finder scored it low" is not a drop: the finder's own score decides, so a rerun with a new
// concept.json can bring the row back.
const isConceptDrop = (d) => typeof d === 'string' && /^concept/.test(d)
const liveDrop = (c) => (c.drop && !isConceptDrop(c.drop) ? c.drop : null)

/** Rows that still need a concept score: no real drop. */
export const needsScore = (c) => !liveDrop(c)

function formatOk(c, format) {
  if (!Number.isFinite(c.duration)) return true
  return format === 'shorts' ? c.duration <= 180 : c.duration >= 61
}

const REASON_MAX = 200

/**
 * The finder's answer checked against the candidates. rows: concept.json as read. candidates: every candidate row.
 * good: Map id -> {score, reason}. bad: one line per problem (unknown id, score outside 0..3, empty reason, a duplicate,
 * a candidate that needs a score and has none). Good rows are kept whatever else is bad.
 */
export function checkConcept(rows, candidates) {
  const known = new Set(candidates.map((c) => c.id))
  const good = new Map()
  const bad = []
  for (const [i, r] of (Array.isArray(rows) ? rows : []).entries()) {
    const id = r?.id
    if (typeof id !== 'string' || !known.has(id)) {
      bad.push(`row ${i + 1}: unknown id ${JSON.stringify(id)}`)
      continue
    }
    if (![0, 1, 2, 3].includes(r.score)) {
      bad.push(`${id}: score ${JSON.stringify(r.score)} is not 0, 1, 2 or 3`)
      continue
    }
    if (typeof r.reason !== 'string' || !r.reason.trim()) {
      bad.push(`${id}: reason is empty`)
      continue
    }
    if (r.reason.length > REASON_MAX) {
      bad.push(`${id}: reason is over ${REASON_MAX} characters (one short sentence in your own words, not a pasted description)`)
      continue
    }
    if (good.has(id)) {
      if (good.get(id).score !== r.score) bad.push(`${id}: scored twice with different scores`)
      continue
    }
    good.set(id, { score: r.score, reason: r.reason })
  }
  for (const c of candidates) if (needsScore(c) && !good.has(c.id) && !bad.some((b) => b.startsWith(`${c.id}:`))) bad.push(`${c.id}: no score`)
  return { good, bad }
}

/**
 * The set: proven (concept kept, multiple at least minMultiple, format right, at most perChannel a channel, best multiple
 * first, cut to keep[1], at least recentShare of them younger than recentDays) and trending (concept kept). Controls are
 * added by pickControls. opts.now: for the age of a trending row.
 */
export function pickSet(candidates, concept, cfg, format = 'long', { now = Date.now() } = {}) {
  const p = cfg.proven
  const kept = (c) => cfg.concept.keepScores.includes(concept.get(c.id)?.score)
  const key = (c) => rankKey(c.multiple, p.rankCap)
  const better = (a, b) => key(b) - key(a) || (a.age_days ?? Infinity) - (b.age_days ?? Infinity)

  const eligible = candidates
    .filter((c) => c.lane === 'proven' && !liveDrop(c) && kept(c) && Number.isFinite(c.multiple) && c.multiple >= p.minMultiple && formatOk(c, format))
    .sort(better)
  const perChannel = new Map()
  const pool = []
  for (const c of eligible) {
    const n = perChannel.get(c.channel_id) ?? 0
    if (n >= p.perChannel) continue
    perChannel.set(c.channel_id, n + 1)
    pool.push(c)
  }
  const list = pool.slice(0, p.keep[1])
  const spare = pool.slice(p.keep[1]).filter((c) => isRecent(c, p))
  while (recentCount(list, p) < p.recentShare * list.length && spare.length) {
    let at = -1
    for (let i = list.length - 1; i >= 0; i--) if (!isRecent(list[i], p)) { at = i; break }
    if (at < 0) break
    list.splice(at, 1, spare.shift())
  }
  list.sort(better)

  const trending = candidates
    .filter((c) => c.lane === 'trending' && !liveDrop(c) && kept(c) && formatOk(c, format))
    .map((c) => ({
      id: c.id, channel_id: c.channel_id, velocity: round1(c.velocity), ratio: round1(c.multiple),
      age_hours: c.published_at ? Math.round((now - Date.parse(c.published_at)) / HOUR) : null,
    }))
  return {
    schema_version: 1,
    made_at: new Date(now).toISOString(),
    format,
    proven: list.map((c) => ({ id: c.id, channel_id: c.channel_id, multiple: round1(c.multiple), age_days: c.age_days, concept: concept.get(c.id).score })),
    trending,
    controls: [],
    short: list.length < p.keep[0] ? `${list.length} kept of ${p.keep[0]}; every number shows its real n` : null,
  }
}

const isRecent = (c, p) => Number.isFinite(c.age_days) && c.age_days < p.recentDays
const recentCount = (list, p) => list.filter((c) => isRecent(c, p)).length

/**
 * Controls: per proven channel, controls.perChannel ordinary videos (listing entries nearest the channel's median views),
 * not hits, same format. listingOf(channelId) gives a listing or null. baselines: Map channel_id -> baseline median (from
 * the candidates); without one the median of the listing's older entries stands in.
 */
export function pickControls(set, listingOf, cfg, { baselines = new Map(), log = () => {} } = {}) {
  const hits = new Set(set.proven.map((p) => p.id))
  const of = new Map()
  for (const p of set.proven) if (!of.has(p.channel_id)) of.set(p.channel_id, p.id)
  const out = []
  const used = new Set()
  for (const [channelId, hitId] of of) {
    const listing = listingOf(channelId)
    const entries = (listing?.entries ?? []).filter((e) => Number.isFinite(e.view_count) && e.view_count > 0 && !hits.has(e.id) && !used.has(e.id) && e.id !== hitId)
      .filter((e) => (set.format === 'shorts' ? true : Number.isFinite(e.duration) && e.duration >= 61))
    if (!entries.length) {
      log(`no listing for channel ${channelId}: no controls for ${hitId}`)
      continue
    }
    const med = baselines.get(channelId) ?? medianOf((entries.length > 5 ? entries.slice(5) : entries).map((e) => e.view_count))
    const near = entries.map((e, i) => ({ e, i, d: Math.abs(Math.log(e.view_count / med)) })).sort((a, b) => a.d - b.d || a.i - b.i)
    for (const { e } of near.slice(0, cfg.controls.perChannel)) {
      used.add(e.id)
      out.push({ id: e.id, channel_id: channelId, of: hitId })
    }
  }
  return out
}

function medianOf(xs) {
  const s = [...xs].sort((a, b) => a - b)
  if (!s.length) return 1
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

const SCALE = 'the finder scores each candidate 0 to 3 from title, description, duration and the thumbnail the search already saved: 3 same concept, 2 close (same format, different subject or the reverse), 1 keywords only, 0 unrelated.'

const readJsonSafe = (file) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
}

/** id -> {description, thumb}, from the search folders of these hashes and the rows the hook step or the idea left. */
function extrasFor({ config, hashes, existing }) {
  const extras = new Map()
  const see = (rows, thumbDirs) => {
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!r?.id) continue
      const have = extras.get(r.id) ?? {}
      if (!have.description && typeof r.description === 'string' && r.description.trim()) have.description = r.description
      if (!have.thumb) for (const d of thumbDirs) { const f = path.join(d, `${r.id}.jpg`); if (fs.existsSync(f)) { have.thumb = f; break } }
      extras.set(r.id, have)
    }
  }
  for (const h of hashes) {
    const dir = path.join(sharedDir(config), 'search', h)
    see(readJsonSafe(path.join(dir, 'outliers.json')), [path.join(dir, 'thumbs')])
  }
  see(existing.rows, existing.cacheDirs.map((d) => path.join(path.dirname(d), 'thumbs')))
  return extras
}

function briefText({ queriesDoc, terms, rows, extras, studyFolder, round }) {
  const out = []
  out.push(`# Concept check${round ? `, extra round ${round}` : ''}`, '')
  out.push('You are the refs finder. Score each candidate below against the concept. Do not message other sessions.', '')
  out.push('## The concept', '', 'It is what these queries describe (owner, pitch, idea and lane). Score every candidate against it.', '')
  for (const q of queriesDoc.queries.filter((x) => x.from !== 'finder')) out.push(`- ${q.q} (${q.from})`)
  const search = terms ?? queriesDoc.queries.filter((x) => x.from === 'finder')
  if (search.length) {
    out.push('', round ? 'These candidates came from these new search terms (search terms only, not the concept):' : 'Search terms the finder added earlier (search terms only, not the concept):', '')
    for (const q of search) out.push(`- ${q.q}`)
  }
  out.push('', '## The scale', '', SCALE, '')
  out.push('## Answers', '')
  out.push(`- Write ${path.join(studyFolder, 'concept.json')}: a JSON array of {"id", "score" (0, 1, 2 or 3), "reason"} with one row for every candidate below${round ? ' (keep the rows already there and add these)' : ''}. The reason is your own words, one short sentence, never a quote from a title or description.`)
  out.push(`- Optional, only when fewer than 20 are likely to score 2 or 3: ${path.join(studyFolder, 'more-queries.json')}, a JSON array of new search query strings.`)
  out.push('- Write nothing else. Look at each thumbnail file listed.', '')
  out.push(`## Candidates (${rows.length})`, '')
  for (const c of rows) {
    const x = extras.get(c.id) ?? {}
    const desc = x.description ? String(x.description).replace(/\s+/g, ' ').trim().slice(0, 300) : 'no description'
    out.push(`### ${c.id}`, `- title: ${c.title}`, `- channel: ${c.channel}`, `- duration: ${Number.isFinite(c.duration) ? `${c.duration} s` : 'unknown'}`, `- description: ${desc}`, `- thumbnail: ${x.thumb ?? 'none saved'}`, '')
  }
  return `${out.join('\n')}\n`
}

const briefPath = ({ config, root, out }, round) => path.join(sharedDir(config), 'briefs', studyKey({ root, out }), round ? `finder-${round}.md` : 'finder.md')

function writeBrief(ctx, { queriesDoc, terms, rows, hashes, existing, round }) {
  const file = briefPath(ctx, round)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const extras = extrasFor({ config: ctx.config, hashes, existing })
  fs.writeFileSync(file, briefText({ queriesDoc, terms, rows, extras, studyFolder: studyDir(ctx), round }))
  return file
}

// Every proven row needs a multiple of at least minMultiple, so the finder is not asked about the rest.
function markLow(rows, cfg) {
  for (const c of rows) if (c.lane === 'proven' && !c.drop && !(c.multiple >= cfg.proven.minMultiple)) c.drop = `multiple under ${cfg.proven.minMultiple}`
}

function mergeRows(have, found) {
  const byId = new Map(have.map((r) => [r.id, r]))
  const added = []
  for (const c of found) {
    const old = byId.get(c.id)
    if (old) old.queries = [...new Set([...(old.queries ?? []), ...(c.queries ?? [])])]
    else { byId.set(c.id, c); added.push(c); have.push(c) }
  }
  return added
}

/**
 * One run of yt refs find. args: {query: [], lane, format, refresh}. deps: seams for tests (readPitch, readIdea, readLane,
 * existingRows, runSearch, search, fetchFeed, listingOf, now, warn). Returns {state: 'brief'|'set'|'more', lines}.
 */
export async function findRun({ root, out, config, args = {}, deps = {} }) {
  const ctx = { root, out, config }
  const cfg = refsConfig(config)
  const now = deps.now ?? Date.now()
  const format = args.format ?? 'long'
  if (!['long', 'shorts'].includes(format)) throw new Error(`--format must be long or shorts, not "${format}"`)
  const dir = studyDir(ctx)
  const file = (n) => path.join(dir, n)
  const lines = []
  const fetchFeed = deps.fetchFeed ?? ((id, f) => realFetchFeed(id, f))
  const listingOf = deps.listingOf ?? realListingOf

  // Queries: the three doors, then the finder's own from earlier rounds.
  const owner = args.query ?? []
  const inputs = { root, config, owner, lane: Boolean(args.lane), format, ...(deps.readPitch ? { readPitch: deps.readPitch } : {}), ...(deps.readIdea ? { readIdea: deps.readIdea } : {}), ...(deps.readLane ? { readLane: deps.readLane } : {}) }
  let built
  try {
    built = buildQueries(inputs)
  } catch (e) {
    if (!owner.length) throw e
    lines.push(`warning: could not read the pitch or idea (${e.message}); going on with the --query queries`)
    built = buildQueries({ ...inputs, readPitch: () => null, readIdea: () => [] })
  }
  lines.push(...built.notes)
  const old = readRecord(file('queries.json'), { kind: 'queries' })
  const queries = [...built.queries]
  if (old?.format === format) {
    const seen = new Set(queries.map((x) => fold(x.q)))
    for (const x of old.queries ?? []) if (x.from === 'finder' && !seen.has(fold(x.q))) { seen.add(fold(x.q)); queries.push(x) }
  }
  const queriesDoc = { schema_version: 1, format, channel: built.channel, queries, hash: queriesHash(queries, format) }
  writeRecord(file('queries.json'), queriesDoc)

  const existing = (deps.existingRows ?? realExistingRows)({ root, config })
  const dirsOf = () => existing.cacheDirs
  let cand = readRecord(file('candidates.json'), { kind: 'candidates' })

  if (args.refresh || !cand || cand.queries_hash !== queriesDoc.hash) {
    const runSearch = deps.runSearch ?? makeRunSearch({ config })
    const search = deps.search ?? makeSearch({ config, log: (l) => lines.push(l) })
    const proven = await provenCandidates({ queriesDoc, root, config, existing: existing.rows, cacheDirs: dirsOf(), runSearch, fetchFeed, listingOf, now })
    const trending = await trendingCandidates({ queriesDoc, config, search, fetchFeed, now, log: (l) => lines.push(l) })
    const rows = []
    mergeRows(rows, proven)
    mergeRows(rows, trending)
    markLow(rows, cfg)
    cand = { schema_version: 1, queries_hash: queriesDoc.hash, made_at: new Date(now).toISOString(), rounds: 0, rows }
    writeRecord(file('candidates.json'), cand)
    const toScore = rows.filter(needsScore)
    const brief = writeBrief(ctx, { queriesDoc, rows: toScore, hashes: [queriesDoc.hash], existing, round: 0 })
    const n = (lane) => rows.filter((c) => c.lane === lane && !c.drop).length
    lines.push(`${rows.length} candidates: ${n('proven')} proven and ${n('trending')} trending kept, ${rows.length - toScore.length} dropped`)
    lines.push(`start yt:refs-finder with ${brief}; then run yt refs find again`)
    return { state: 'brief', lines }
  }

  const baselines = new Map()
  for (const c of cand.rows) if (c.baseline?.median && !baselines.has(c.channel_id)) baselines.set(c.channel_id, c.baseline.median)
  for (;;) {
    let brief = briefPath(ctx, cand.rounds)
    for (let r = cand.rounds; r > 0 && !fs.existsSync(brief); r--) brief = briefPath(ctx, r - 1)
    const rows = readRecord(file('concept.json'), { kind: 'concept' })
    if (rows === null) {
      lines.push('no concept.json yet', `start yt:refs-finder with ${brief}; then run yt refs find again`)
      return { state: 'brief', lines }
    }
    if (!Array.isArray(rows)) throw new Error(`${file('concept.json')} must be a JSON array of {id, score, reason}`)
    const { good, bad } = checkConcept(rows, cand.rows)
    if (bad.length) {
      lines.push(...bad.map((b) => `concept.json: ${b}`), `fix these rows in ${file('concept.json')} (the good rows stay), or start yt:refs-finder with ${brief}; then run yt refs find again`)
      return { state: 'brief', lines }
    }
    const set = pickSet(cand.rows, good, cfg, format, { now })
    const need = set.proven.length < cfg.proven.keep[0]
    if (need && cand.rounds < cfg.concept.extraRounds) {
      const more = readRecord(file('more-queries.json'), { kind: 'more-queries' })
      if (more !== null && (!Array.isArray(more) || more.some((q) => typeof q !== 'string' || !q.trim()))) throw new Error(`${file('more-queries.json')} must be a JSON array of query strings`)
      const have = new Set(queriesDoc.queries.map((x) => fold(x.q)))
      const fresh = []
      for (const q of more ?? []) { if (!have.has(fold(q))) { have.add(fold(q)); fresh.push(String(q).trim().replace(/\s+/g, ' ')) } }
      if (fresh.length) {
        const newDoc = { schema_version: 1, format, channel: queriesDoc.channel, queries: fresh.map((q) => ({ q, from: 'finder' })), hash: queriesHash(fresh.map((q) => ({ q })), format) }
        const runSearch = deps.runSearch ?? makeRunSearch({ config })
        const search = deps.search ?? makeSearch({ config, log: (l) => lines.push(l) })
        const proven = await provenCandidates({ queriesDoc: newDoc, root, config, existing: [], cacheDirs: dirsOf(), runSearch, fetchFeed, listingOf, now })
        const trending = await trendingCandidates({ queriesDoc: newDoc, config, search, fetchFeed, now, log: (l) => lines.push(l) })
        const added = mergeRows(cand.rows, [...proven, ...trending])
        markLow(added, cfg)
        queriesDoc.queries.push(...newDoc.queries)
        queriesDoc.hash = queriesHash(queriesDoc.queries, format)
        cand.rounds += 1
        cand.queries_hash = queriesDoc.hash
        writeRecord(file('queries.json'), queriesDoc)
        writeRecord(file('candidates.json'), cand)
        const toScore = added.filter(needsScore)
        lines.push(`round ${cand.rounds}: ${fresh.length} new queries, ${added.length} new candidates, ${toScore.length} to score`)
        if (toScore.length) {
          const next = writeBrief(ctx, { queriesDoc, terms: newDoc.queries, rows: toScore, hashes: [newDoc.hash], existing, round: cand.rounds })
          lines.push(`start yt:refs-finder with ${next}; then run yt refs find again`)
          return { state: 'more', lines }
        }
        lines.push('no new rows to score, so no brief was written for this round')
        continue
      }
    }
    set.controls = pickControls(set, (id) => listingOf({ config, channelId: id, format, cacheDirs: dirsOf() }), cfg, { baselines, log: (l) => lines.push(l) })
    writeRecord(file('set.json'), set)
    lines.push(`set.json: ${set.proven.length} proven, ${set.trending.length} trending, ${set.controls.length} controls`)
    if (set.short) {
      lines.push(set.short)
      if (cand.rounds < cfg.concept.extraRounds) lines.push(`to look further, write ${file('more-queries.json')} (a JSON array of new queries) and run yt refs find again`)
    }
    return { state: 'set', lines }
  }
}
