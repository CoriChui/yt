#!/usr/bin/env node
// Stands in for yt-dlp in tests: canned JSON for a search, a channel listing
// and a video page. Channel c1 uploads get 10k views each, c2 uploads 25k.
import { appendFileSync, readFileSync } from 'node:fs'

const args = process.argv.slice(2)
const target = args[args.length - 1]
// FAKE_YTDLP_LOG: one line of arguments per call; FAKE_YTDLP_SLEEP: seconds to hang first
if (process.env.FAKE_YTDLP_LOG) appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(args) + '\n')
if (process.env.FAKE_YTDLP_SLEEP) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_YTDLP_SLEEP) * 1000)
const out = v => process.stdout.write(JSON.stringify(v))
// a plain search (ytsearchN:) or a window search (the results page with an upload-date filter)
const isSearch = t => /^ytsearch\d+:/.test(t) || t.startsWith('https://www.youtube.com/results?')

// FAKE_WORLD: a JSON file { search, channels: { id: { followers, uploads } }, videos: { id: detail } } that the
// parity tests also use to answer the API, so both data paths see the same YouTube.
if (process.env.FAKE_WORLD) {
  const world = JSON.parse(readFileSync(process.env.FAKE_WORLD, 'utf8'))
  const tag = target.match(/\/hashtag\/([^/]+)\/shorts$/)?.[1]
  if (tag) out({ entries: (world.hashtags?.[tag] ?? []).map(h => ({ id: h.id })) }) // a hashtag page: ids only
  else if (isSearch(target) && process.env.FAKE_YTDLP_BLOCK_SEARCH) {
    process.stderr.write('ERROR: [youtube] x: HTTP Error 429: Too Many Requests\n')
    process.exit(1)
  } else if (isSearch(target)) out({ entries: world.search })
  else if (target.endsWith('/videos')) {
    const id = target.match(/channel\/([^/]+)/)?.[1]
    const c = world.channels[id]
    // the Videos tab has no Shorts
    out({ channel: c.title, channel_follower_count: c.followers, entries: c.uploads.filter(u => !u.short).map(u => ({ id: u.id, title: u.title, view_count: u.view_count, duration: u.duration })) })
  } else if (target.includes('watch?v=') && process.env.FAKE_YTDLP_BLOCK) {
    process.stderr.write('ERROR: [youtube] x: Sign in to confirm you\u2019re not a bot. See https://example.test/faq for more\n')
    process.exit(1)
  } else if (target.includes('watch?v=')) {
    const id = target.split('=')[1]
    const h = Object.values(world.hashtags ?? {}).flat().find(x => x.id === id)
    out(world.videos[id] ?? (h ? { ...h, upload_date: '20260101' } : {}))
  }
  else process.exit(1)
  // exit only after stdout has flushed: a big world (130 hits) is cut at the pipe size otherwise
  process.stdout.write('', () => process.exit(0))
  await new Promise(() => {})
}

if (isSearch(target)) {
  out({ entries: [
    { id: 'vid1', title: 'First result', channel: 'One', channel_id: 'c1', view_count: 100000, duration: 600 },
    { id: 'vid2', title: 'Second result', channel: 'Two', channel_id: 'c2', view_count: 50000, duration: 600 },
    { id: 'short1', title: 'A short', channel: 'One', channel_id: 'c1', view_count: 900000, duration: 40 },
  ] })
} else if (target.endsWith('/videos')) {
  const id = target.match(/channel\/([^/]+)/)?.[1]
  const views = id === 'c1' ? 10000 : 25000
  out({ channel: id, channel_follower_count: 1000, entries: Array.from({ length: 12 }, (_, i) => ({ id: `${id}-${i}`, title: `u${i}`, view_count: views, duration: 600 })) })
} else if (target.includes('watch?v=') && process.env.FAKE_YTDLP_BLOCK) {
  // what YouTube answers when it asks a client to prove it is not a bot
  process.stderr.write(`ERROR: [youtube] ${target.split('=')[1]}: Sign in to confirm you\u2019re not a bot. Use --cookies-from-browser or --cookies for the authentication. See https://example.test/faq for more\n`)
  process.exit(1)
} else if (target.includes('watch?v=')) {
  out({ upload_date: '20260101', like_count: 5, chapters: [], description: 'd' })
} else {
  process.exit(1)
}
