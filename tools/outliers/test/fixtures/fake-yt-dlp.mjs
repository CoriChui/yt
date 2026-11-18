#!/usr/bin/env node
// Stands in for yt-dlp in tests: canned JSON for a search, a channel listing
// and a video page. Channel c1 uploads get 10k views each, c2 uploads 25k.
import { appendFileSync } from 'node:fs'

const args = process.argv.slice(2)
const target = args[args.length - 1]
// FAKE_YTDLP_LOG: one line of arguments per call; FAKE_YTDLP_SLEEP: seconds to hang first
if (process.env.FAKE_YTDLP_LOG) appendFileSync(process.env.FAKE_YTDLP_LOG, JSON.stringify(args) + '\n')
if (process.env.FAKE_YTDLP_SLEEP) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, Number(process.env.FAKE_YTDLP_SLEEP) * 1000)
const out = v => process.stdout.write(JSON.stringify(v))

const search = target.match(/^ytsearch\d+:(.*)$/)
if (search) {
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
