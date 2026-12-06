// Posting: the container form, the wait for FINISHED, the publish, and the whole command with its checks, dry run, yes and record.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { instagramClient } from '../lib/client.mjs'
import { postCommand } from '../lib/command.mjs'
import { checkCaption, containerForm, publishingLimit, sendReel } from '../lib/post.mjs'
import { fakeFetch, fakeKeychain, form, G, ITEMS, json, noSecretIn, NOW, TOKEN } from './fakes.mjs'

const GOOD = { container: 'mov,mp4', sec: 30, bytes: 4, video: { codec: 'h264', width: 1080, height: 1920, fps: 30, pixFmt: 'yuv420p' }, audio: { codec: 'aac', hz: 48000, channels: 2 } }
const ME = { username: 'agentdevlog', media_count: 4, followers_count: 12 }
const LIMIT = (used = 3) => ({ data: [{ quota_usage: used, config: { quota_total: 100, quota_duration: 86400 } }] })

/** A fake Instagram that records what it was sent. statuses: the status_code replies in order. */
function server({ statuses = ['IN_PROGRESS', 'FINISHED'], limit = LIMIT(), createFails = false, up = { success: true } } = {}) {
  const seen = { forms: [], uploads: [] }
  const routes = {
    [`${G}me/assigned_instagram_accounts`]: () => json(200, { data: [{ id: '1784', username: 'agentdevlog' }] }),
    [`${G}1784`]: () => json(200, ME),
    [`${G}1784/content_publishing_limit`]: () => json(200, limit),
    [`${G}1784/media_publish`]: (u, init) => { seen.forms.push(form(init)); return json(200, { id: '9001' }) },
    [`${G}1784/media`]: (u, init) => {
      seen.forms.push(form(init))
      return createFails ? json(400, { error: { message: 'Param upload_type is not allowed', code: 100 } }) : json(200, { id: '555', uri: 'https://rupload.facebook.com/ig-api-upload/v27.0/555' })
    },
    'https://rupload.facebook.com/': (u, init) => { seen.uploads.push({ u, headers: init.headers, size: init.body.length }); return json(200, up) },
    [`${G}555`]: () => json(200, { status_code: statuses.length > 1 ? statuses.shift() : statuses[0] }),
    [`${G}9001`]: () => json(200, { permalink: 'https://www.instagram.com/reel/ABC/', timestamp: '2026-12-01T12:00:00+0000' }),
  }
  const fetch = fakeFetch(routes)
  const kc = fakeKeychain({ token: TOKEN })
  const client = instagramClient({ fetch, secret: kc.secret.bind(kc), store: kc.store.bind(kc), items: ITEMS, now: () => NOW })
  return { client, fetch, seen }
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'igp-'))
function files(dir, { short = false } = {}) {
  const out = path.join(dir, 'out')
  const folder = short ? path.join(out, 'shorts', 'hook') : dir
  fs.mkdirSync(folder, { recursive: true })
  const file = path.join(folder, 'short.mp4')
  fs.writeFileSync(file, 'data')
  const cap = path.join(dir, 'caption.txt')
  fs.writeFileSync(cap, 'I told AI to build a city #gta6\n')
  return { out, file, cap, folder }
}
const run = (over) => {
  const logs = []
  const p = postCommand({ probe: () => GOOD, moov: () => true, log: (l) => logs.push(l), now: () => new Date(NOW), sleep: async () => {}, isTTY: false, ...over })
  return { p, logs }
}

test('the caption check holds the three limits', () => {
  assert.deepEqual(checkCaption('hi #a #b @c').errors, [])
  assert.match(checkCaption('x'.repeat(2201)).errors[0], /2200/)
  assert.match(checkCaption(Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ')).errors[0], /31 hashtags.*30 at most/)
  assert.match(checkCaption(Array.from({ length: 21 }, (_, i) => `@u${i}`).join(' ')).errors[0], /21 @ tags.*20 at most/)
  assert.match(checkCaption('a — b').warnings[0], /em-dash/)
})

test('the container form: resumable by default, video_url on request, cover in ms, AI flag only when asked', () => {
  assert.deepEqual(containerForm({ caption: 'c' }), { media_type: 'REELS', caption: 'c', share_to_feed: 'false', upload_type: 'resumable' })
  assert.deepEqual(containerForm({ caption: 'c', shareToFeed: true, coverAtSec: 1.5, aiGenerated: true }), { media_type: 'REELS', caption: 'c', share_to_feed: 'true', upload_type: 'resumable', thumb_offset: '1500', is_ai_generated: 'true' })
  const u = containerForm({ caption: 'c', videoUrl: 'https://x.test/v.mp4' })
  assert.equal(u.video_url, 'https://x.test/v.mp4')
  assert.equal('upload_type' in u, false)
})

test('publishingLimit reads usage and total', async () => {
  const { client } = server()
  assert.deepEqual(await publishingLimit(client, '1784'), { used: 3, total: 100, seconds: 86400 })
})

test('sendReel creates, uploads, waits for FINISHED, publishes and gets the permalink', async () => {
  const { client, seen, fetch } = server()
  let slept = 0
  const r = await sendReel({ client, igId: '1784', form: containerForm({ caption: 'c' }), bytes: Buffer.from('abcd'), sleep: async () => { slept++ } })
  assert.deepEqual(r, { containerId: '555', mediaId: '9001', permalink: 'https://www.instagram.com/reel/ABC/', postedAt: '2026-12-01T12:00:00+0000' })
  assert.equal(slept, 1)
  assert.equal(seen.uploads[0].headers.offset, '0')
  assert.equal(seen.uploads[0].size, 4)
  assert.deepEqual(seen.forms[1], { creation_id: '555' })
  noSecretIn(JSON.stringify(fetch.calls.map((c) => c.url)))
})

test('sendReel stops on ERROR with the platform message, and on a timeout', async () => {
  const bad = server({ statuses: ['ERROR'] })
  await assert.rejects(sendReel({ client: bad.client, igId: '1784', form: {}, bytes: Buffer.from('a') }), /could not process the video \(ERROR\)/)
  let t = 0
  const slow = server({ statuses: ['IN_PROGRESS'] })
  await assert.rejects(sendReel({ client: slow.client, igId: '1784', form: {}, bytes: Buffer.from('a'), poll: { intervalMs: 1, timeoutMs: 10 }, sleep: async () => {}, now: () => (t += 6) }), /still processing/)
  assert.equal(slow.seen.forms.some((f) => f.creation_id), false)
})

test('a refused container says how to fall back to --video-url', async () => {
  const s = server({ createFails: true })
  await assert.rejects(sendReel({ client: s.client, igId: '1784', form: {}, bytes: Buffer.from('a') }), /--video-url/)
  assert.equal(s.seen.uploads.length, 0)
})

test('--dry-run checks everything, prints the plan and sends nothing', async () => {
  const dir = tmp()
  const f = files(dir)
  const s = server()
  const { p, logs } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap, dryRun: true, coverAt: 2 } })
  assert.deepEqual(await p, { sent: false })
  assert.match(logs.join('\n'), /dry run: nothing was sent/)
  assert.match(logs.join('\n'), /cover at 2.00 s/)
  assert.match(logs.join('\n'), /publishing limit: 3 of 100/)
  assert.equal(s.seen.forms.length, 0)
  assert.equal(s.seen.uploads.length, 0)
  assert.equal(fs.existsSync(path.join(f.out, 'instagram')), false)
})

test('a dry run still works when the login is missing, and says so', async () => {
  const f = files(tmp())
  const { client } = server()
  const broken = instagramClient({ fetch: fakeFetch({}), secret: () => { throw new Error('none') }, items: ITEMS })
  const { p, logs } = run({ client: broken, file: f.file, output: f.out, opts: { captionFile: f.cap, dryRun: true } })
  await p
  assert.match(logs.join('\n'), /could not check the account/)
  void client
})

test('a file or caption that breaks a limit is refused before any call', async () => {
  const f = files(tmp())
  const s = server()
  const { p } = run({ client: s.client, file: f.file, output: f.out, probe: () => ({ ...GOOD, video: { ...GOOD.video, width: 1920, height: 1080 } }), opts: { captionFile: f.cap, coverAt: 99 } })
  await assert.rejects(p, (e) => /9:16/.test(e.message) && /--cover-at 99/.test(e.message))
  assert.equal(s.fetch.calls.length, 0)
})

test('without --yes and without a terminal it refuses and posts nothing', async () => {
  const f = files(tmp())
  const s = server()
  const { p } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap } })
  await assert.rejects(p, /typed yes on a terminal.*Nothing was posted/)
  assert.equal(s.seen.forms.length, 0)
})

test('a typed no posts nothing', async () => {
  const f = files(tmp())
  const s = server()
  const { p, logs } = run({ client: s.client, file: f.file, output: f.out, isTTY: true, ask: async () => false, opts: { captionFile: f.cap } })
  assert.deepEqual(await p, { sent: false })
  assert.match(logs.join('\n'), /not posted/)
  assert.equal(s.seen.forms.length, 0)
})

test('--yes posts a Short, writes the record in its folder and prints the permalink; a second post needs --again', async () => {
  const f = files(tmp(), { short: true })
  fs.writeFileSync(path.join(f.folder, 'cut.json'), JSON.stringify({ beats: [{ id: 1 }, { id: 2, synthetic: true }] }))
  const s = server()
  const { p, logs } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true, shareToFeed: true } })
  const r = await p
  assert.equal(r.sent, true)
  const rec = JSON.parse(fs.readFileSync(path.join(f.folder, 'instagram.json'), 'utf8'))
  assert.deepEqual({ ...rec, at: undefined, file: undefined }, { at: undefined, file: undefined, account: 'agentdevlog', accountId: '1784', mediaId: '9001', containerId: '555', permalink: 'https://www.instagram.com/reel/ABC/', postedAt: '2026-12-01T12:00:00+0000', captionChars: 31, shareToFeed: true, aiGenerated: true, upload: 'resumable' })
  assert.match(logs.join('\n'), /posted: https:\/\/www.instagram.com\/reel\/ABC\//)
  assert.match(logs.join('\n'), /AI info: sent is_ai_generated=true/)
  assert.equal(s.seen.forms[0].is_ai_generated, 'true')
  assert.equal(s.seen.forms[0].share_to_feed, 'true')
  const again = run({ client: server().client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true } })
  await assert.rejects(again.p, /posted already.*--again/)
  const forced = run({ client: server().client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true, again: true } })
  assert.equal((await forced.p).sent, true)
})

test('a file outside a Short gets <output>/instagram/<name>.json and no AI flag', async () => {
  const f = files(tmp())
  const s = server()
  const { p, logs } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true } })
  await p
  assert.ok(fs.existsSync(path.join(f.out, 'instagram', 'short.json')))
  assert.equal('is_ai_generated' in s.seen.forms[0], false)
  assert.doesNotMatch(logs.join('\n'), /AI info/)
})

test('an used-up publishing limit stops before the container', async () => {
  const f = files(tmp())
  const s = server({ limit: LIMIT(100) })
  const { p } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true } })
  await assert.rejects(p, /publishing limit is used up: 100 of 100/)
  assert.equal(s.seen.forms.length, 0)
})

test('--video-url sends no file and no upload_type; the URL must be https', async () => {
  const f = files(tmp())
  const s = server({ statuses: ['FINISHED'] })
  const { p } = run({ client: s.client, file: f.file, output: f.out, opts: { captionFile: f.cap, yes: true, videoUrl: 'https://cdn.example/v.mp4' } })
  await p
  assert.equal(s.seen.forms[0].video_url, 'https://cdn.example/v.mp4')
  assert.equal(s.seen.uploads.length, 0)
  await assert.rejects(run({ client: s.client, file: f.file, opts: { captionFile: f.cap, videoUrl: 'http://x.test/v.mp4' } }).p, /https address/)
})
