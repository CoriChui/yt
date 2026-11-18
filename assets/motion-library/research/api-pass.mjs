// Research pass for the motion library: searches YouTube through the Data API for new motion
// design videos and skips every video already in seen-videos.tsv, then adds the new ones to it.
// Usage: node api-pass.mjs <out.json> <queries.json> [pass-name]
//   queries.json is a list of [language, query] pairs. Each search costs 100 quota units.
// The key is read from the Keychain into memory only. Every call is logged in the scout's quota_log and in the project's shared quota ledger.
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { addUnits, ledgerDir, projectId } from '../../../tools/youtube/lib/quota.mjs'

const HERE = new URL('.', import.meta.url).pathname
const DB = HERE + '../../../scout/data/scout.db'
const OUT = process.argv[2]
const key = execFileSync('security', ['find-generic-password', '-s', 'youtube-api-key', '-a', 'agentdevlog', '-w'], { encoding: 'utf8' }).trim()

const QUERIES = JSON.parse(readFileSync(process.argv[3], 'utf8'))
const SEEN_FILE = HERE + 'seen-videos.tsv'
const SEEN = new Set(readFileSync(SEEN_FILE, 'utf8').split('\n').slice(1).map(l => l.split('\t')[0]).filter(Boolean))
const PASS = process.argv[4] ?? 'api-pass'

const pacificDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date())
const LEDGER = ledgerDir(projectId({ service: 'youtube-api-key', account: 'agentdevlog' })) // the project's shared count, the same one the scout and yt youtube add to
function logQuota(method, units) {
  addUnits(LEDGER, method, units)
  execFileSync('sqlite3', [DB, `insert into quota_log(at,pacific_day,method,units) values('${new Date().toISOString()}','${pacificDay()}','${method}',${units})`])
}
let spent = 0
async function api(path, params, method, units) {
  const u = new URL(`https://www.googleapis.com/youtube/v3/${path}`)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  u.searchParams.set('key', key)
  const r = await fetch(u)
  logQuota(method, units); spent += units
  const j = await r.json()
  if (j.error) throw new Error(`${method}: ${j.error.errors?.[0]?.reason ?? j.error.status}`)
  return j
}

const hits = new Map()
for (const [lang, q] of QUERIES) {
  const j = await api('search', { part: 'snippet', q, type: 'video', maxResults: '50', publishedAfter: '2025-05-01T00:00:00Z', relevanceLanguage: lang, order: 'viewCount' }, 'search.list', 100)
  for (const it of j.items) {
    const id = it.id.videoId
    if (!hits.has(id) && !SEEN.has(id)) hits.set(id, { id, lang, query: q, title: it.snippet.title, channelId: it.snippet.channelId, channel: it.snippet.channelTitle, published: it.snippet.publishedAt.slice(0, 10) })
  }
}
const ids = [...hits.keys()]
for (let i = 0; i < ids.length; i += 50) {
  const j = await api('videos', { part: 'statistics,contentDetails,snippet', id: ids.slice(i, i + 50).join(',') }, 'videos.list', 1)
  for (const v of j.items) Object.assign(hits.get(v.id), { views: Number(v.statistics.viewCount ?? 0), likes: Number(v.statistics.likeCount ?? 0), comments: Number(v.statistics.commentCount ?? 0), duration: v.contentDetails.duration, description: (v.snippet.description ?? '').slice(0, 600), tags: (v.snippet.tags ?? []).slice(0, 12) })
}
const chIds = [...new Set([...hits.values()].map(h => h.channelId))]
const subs = new Map()
for (let i = 0; i < chIds.length; i += 50) {
  const j = await api('channels', { part: 'statistics', id: chIds.slice(i, i + 50).join(',') }, 'channels.list', 1)
  for (const c of j.items) subs.set(c.id, { subs: Number(c.statistics.subscriberCount ?? 0), channelVideos: Number(c.statistics.videoCount ?? 0) })
}
const rows = [...hits.values()].map(h => {
  const s = subs.get(h.channelId) ?? { subs: 0 }
  return { ...h, ...s, ratio: Math.round((h.views / Math.max(s.subs, 1000)) * 100) / 100, url: `https://youtu.be/${h.id}` }
}).sort((a, b) => b.ratio - a.ratio)
writeFileSync(OUT, JSON.stringify({ spent, count: rows.length, rows }, null, 1))
appendFileSync(SEEN_FILE, rows.map(r => [r.id, pacificDay(), PASS, r.lang, r.query, r.views].join('\t')).join('\n') + (rows.length ? '\n' : ''))
console.log(`videos ${rows.length}, channels ${chIds.length}, units ${spent}`)
