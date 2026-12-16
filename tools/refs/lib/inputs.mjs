// The three front doors of yt refs (owner --query, the pitch and its idea, --lane) folded into one queries.json document.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { DEFAULT_CHANNEL, currentReportPath } from '../../core/lib/channel.mjs'
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { readPitch as hookReadPitch } from '../../hook/lib/refs.mjs'

const fold = (q) => String(q).trim().replace(/\s+/g, ' ').toLowerCase()

const parseJson = (v) => {
  if (typeof v !== 'string') return v ?? null
  try { return JSON.parse(v) } catch { return null }
}

/** sha256 of the sorted q list and the format, first 12 hex. Order of the queries does not matter. */
export function queriesHash(queries, format) {
  const qs = queries.map((x) => x.q).sort()
  return crypto.createHash('sha256').update(JSON.stringify([qs, format])).digest('hex').slice(0, 12)
}

/** The items of one top-level block list in a sources.yaml (`key:` then `- item` lines). The scout's own parser is TypeScript with a yaml package this repo does not carry, and these files only hold plain lists. */
export function yamlList(text, key) {
  const out = []
  let inside = false
  for (const raw of text.split('\n')) {
    if (!inside) {
      if (new RegExp(`^${key}:\\s*(#.*)?$`).test(raw)) inside = true
      continue
    }
    if (!raw.trim() || /^\s*#/.test(raw)) continue
    const m = /^\s+-\s+(.*)$/.exec(raw)
    if (!m) break
    let v = m[1].trim()
    const quoted = /^(["'])(.*?)\1(\s+#.*)?$/.exec(v)
    v = quoted ? quoted[2] : v.replace(/\s+#.*$/, '')
    if (v) out.push(v)
  }
  return out
}

/** Default lane door: sweepQueries from channels/<id>/scout/sources.yaml. */
export function readLaneFromChannel({ config, foundationRoot = FOUNDATION_ROOT }) {
  const id = config.channel?.id ?? DEFAULT_CHANNEL
  const file = path.join(foundationRoot, 'channels', id, 'scout', 'sources.yaml')
  if (!fs.existsSync(file)) throw new Error(`yt refs: --lane needs ${file}, which does not exist`)
  return yamlList(fs.readFileSync(file, 'utf8'), 'sweepQueries')
}

/** Default idea door: idea.searches from evidence.json next to the idea report. Empty when there is none. */
export function readIdeaSearches({ root, config }) {
  const recorded = config.idea?.report
  if (!recorded) return []
  const report = currentReportPath(path.resolve(root ?? '.', recorded), config)
  const file = path.join(path.dirname(report), 'evidence.json')
  if (!fs.existsSync(file)) return []
  const searches = JSON.parse(fs.readFileSync(file, 'utf8'))?.idea?.searches
  return Array.isArray(searches) ? searches.filter((s) => typeof s === 'string') : []
}

/**
 * The queries doc. Order: owner, pitch packaging.query, idea searches, lane. Duplicates (case and space folded) are
 * dropped and the first `from` kept. The doc's non-enumerable `notes` lists what the caller should tell the owner.
 */
export function buildQueries({ root, config, owner = [], lane = false, format = 'long', readPitch = hookReadPitch, readIdea = readIdeaSearches, readLane = readLaneFromChannel }) {
  const notes = []
  const found = []
  for (const q of owner) found.push({ q, from: 'owner' })
  if (config.pitch?.id) {
    const packaging = parseJson(readPitch(config)?.packaging)
    if (typeof packaging?.query === 'string') found.push({ q: packaging.query, from: 'pitch' })
    for (const q of readIdea({ root, config }) ?? []) found.push({ q, from: 'idea' })
  }
  if (lane) {
    for (const q of readLane({ config })) found.push({ q, from: 'lane' })
    notes.push('--lane uses the sweep queries only; the pack\'s "Themes this week" are not saved to any file')
  }
  const seen = new Set()
  const queries = []
  for (const { q, from } of found) {
    const text = String(q).trim().replace(/\s+/g, ' ')
    const key = fold(text)
    if (!key || seen.has(key)) continue
    seen.add(key)
    queries.push({ q: text, from })
  }
  if (!queries.length) throw new Error('no queries: give --query, --lane, or run in a video folder with a pitch')
  const doc = { schema_version: 1, format, channel: config.channel?.id ?? DEFAULT_CHANNEL, queries, hash: queriesHash(queries, format) }
  Object.defineProperty(doc, 'notes', { value: notes, enumerable: false })
  return doc
}
