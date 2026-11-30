// The writes: each reads the video first, shows the exact change, sends nothing until apply() runs (after the owner's
// typed yes), and sends back the whole snippet or status so nothing else on the video changes.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { youtubeClient } from '../lib/client.mjs'
import { confirm } from '../lib/confirm.mjs'
import { lineDiff, planCaptions, planDescription, planPrivacy, planReply, planThumbnail, planTitle } from '../lib/writes.mjs'
import { fakeFetch, fakeSecret, json, tmpLedger } from './fakes.mjs'

const D = 'https://www.googleapis.com/youtube/v3/'
const U = 'https://www.googleapis.com/upload/youtube/v3/'
const SNIPPET = { title: 'Old title', description: 'Line one\nLine two\n', categoryId: '28', tags: ['nes'], defaultLanguage: 'en', channelTitle: 'x', publishedAt: '2026-11-10T00:00:00Z', thumbnails: {} }
const STATUS = (privacyStatus, extra = {}) => ({ privacyStatus, embeddable: true, license: 'youtube', publicStatsViewable: true, selfDeclaredMadeForKids: false, containsSyntheticMedia: true, uploadStatus: 'processed', ...extra })

function setup(video = {}, more = {}) {
  const v = { id: 'v1', snippet: SNIPPET, status: STATUS('unlisted'), ...video }
  const fetch = fakeFetch({ [`${D}videos`]: (url, init) => json(200, init.method === 'PUT' ? JSON.parse(init.body) : { items: [v] }), ...more })
  const ledger = tmpLedger()
  return { c: youtubeClient({ fetch, secret: fakeSecret(), ledger }), fetch, ledger }
}
const writes = (fetch) => fetch.calls.filter((x) => ['PUT', 'POST'].includes(x.init.method) && !x.url.startsWith('https://oauth2'))

test('lineDiff marks removed and added lines and folds long unchanged runs', () => {
  assert.deepEqual(lineDiff('a\nb\nc', 'a\nB\nc'), ['  a', '- b', '+ B', '  c'])
  const same = Array.from({ length: 10 }, (_, i) => `s${i}`)
  const out = lineDiff([...same, 'x'].join('\n'), [...same, 'y'].join('\n'))
  assert.ok(out.includes('  ... 9 unchanged lines'))
  assert.deepEqual(out.slice(-2), ['- x', '+ y'])
})

test('set-title shows old and new, sends nothing until apply, then the whole snippet with only the title changed', async () => {
  const { c, fetch } = setup()
  const plan = await planTitle(c, 'v1', 'New title')
  assert.deepEqual(plan.lines, ['video v1 "Old title"', 'title:', '- Old title', '+ New title', 'cost: 50 quota units'])
  assert.equal(writes(fetch).length, 0)
  await plan.apply()
  const put = writes(fetch)[0]
  assert.equal(put.init.method, 'PUT')
  assert.equal(new URL(put.url).searchParams.get('part'), 'snippet')
  assert.deepEqual(JSON.parse(put.init.body), { id: 'v1', snippet: { title: 'New title', description: 'Line one\nLine two\n', categoryId: '28', tags: ['nes'], defaultLanguage: 'en' } })
})

// YouTube returns "Not applicable" (Studio's video language for a wordless video) as zxx but answers 400
// invalidVideoMetadata when zxx is sent back, even unchanged (seen 2026-11-29 on the story channel's ep1)
test('set-title leaves out a zxx audio language, which YouTube sends but will not take back', async () => {
  const { c, fetch } = setup({ snippet: { ...SNIPPET, defaultAudioLanguage: 'zxx' } })
  await (await planTitle(c, 'v1', 'New title')).apply()
  assert.equal(JSON.parse(writes(fetch)[0].init.body).snippet.defaultAudioLanguage, undefined)
})

test('set-title refuses an empty, too long, unchanged or angle-bracket title', async () => {
  const { c } = setup()
  await assert.rejects(planTitle(c, 'v1', '  '), /empty/)
  await assert.rejects(planTitle(c, 'v1', 'x'.repeat(101)), /101 characters; the limit is 100/)
  await assert.rejects(planTitle(c, 'v1', 'a <b>'), /< or >/)
  await assert.rejects(planTitle(c, 'v1', 'Old title'), /already/)
})

test('set-description shows a line diff and keeps the title', async () => {
  const { c, fetch } = setup()
  const plan = await planDescription(c, 'v1', 'Line one\nLine 2\n')
  assert.deepEqual(plan.lines.slice(1, 5), ['description:', '  Line one', '- Line two', '+ Line 2'])
  await plan.apply()
  assert.equal(JSON.parse(writes(fetch)[0].init.body).snippet.title, 'Old title')
  await assert.rejects(planDescription(c, 'v1', 'é'.repeat(2501)), /5002 bytes; the limit is 5000/)
})

test('set-thumbnail shows file, type, size and picture size, and sends the bytes with their type', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytt-'))
  const png = Buffer.alloc(64)
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(png, 0)
  png.write('IHDR', 12)
  png.writeUInt32BE(1280, 16)
  png.writeUInt32BE(720, 20)
  const file = path.join(dir, 'thumb.png')
  fs.writeFileSync(file, png)
  const { c, fetch } = setup({}, { [`${U}thumbnails/set`]: () => json(200, { items: [] }) })
  const plan = await planThumbnail(c, 'v1', file)
  assert.ok(plan.lines.includes(`thumbnail: ${file} (png, 64 bytes, 1280x720)`), plan.lines.join('\n'))
  await plan.apply()
  const post = writes(fetch)[0]
  assert.equal(post.url, `${U}thumbnails/set?videoId=v1&uploadType=media`)
  assert.equal(post.init.headers['Content-Type'], 'image/png')
  assert.equal(Buffer.compare(post.init.body, png), 0)
  fs.writeFileSync(path.join(dir, 'big.jpg'), Buffer.alloc(2 * 1024 * 1024 + 1))
  await assert.rejects(planThumbnail(c, 'v1', path.join(dir, 'big.jpg')), /2 MB/)
  fs.writeFileSync(path.join(dir, 't.gif'), 'x')
  await assert.rejects(planThumbnail(c, 'v1', path.join(dir, 't.gif')), /png or jpeg/)
  await assert.rejects(planThumbnail(c, 'v1', path.join(dir, 'none.png')), /no file/)
})

const SRT = '1\n00:00:00,000 --> 00:00:02,000\nHello\n\n2\n00:00:02,000 --> 00:00:04,000\nThere\n'

test('set-captions adds a track when none matches, as one multipart upload', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytcap-'))
  const file = path.join(dir, 'v.srt')
  fs.writeFileSync(file, SRT)
  const { c, fetch } = setup({}, {
    [`${D}captions`]: () => json(200, { items: [{ id: 'cap-fr', snippet: { language: 'fr', name: '', trackKind: 'standard' } }] }),
    [`${U}captions`]: () => json(200, { id: 'cap-new' }),
  })
  const plan = await planCaptions(c, 'v1', file, { language: 'en' })
  assert.ok(plan.lines.includes(`captions: ${file} (srt, ${SRT.length} bytes, 2 cues)`), plan.lines.join('\n'))
  assert.ok(plan.lines.some((l) => /adds a new en track/.test(l)))
  assert.ok(plan.lines.includes('cost: 400 quota units'))
  await plan.apply()
  const post = writes(fetch)[0]
  assert.equal(post.init.method, 'POST')
  assert.equal(post.url, `${U}captions?part=snippet&uploadType=multipart`)
  const boundary = /boundary=(\S+)/.exec(post.init.headers['Content-Type'])[1]
  const body = post.init.body.toString()
  assert.ok(body.includes(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"snippet":{"videoId":"v1","language":"en","name":"","isDraft":false}}`))
  assert.ok(body.includes(SRT))
  assert.ok(body.endsWith(`--${boundary}--\r\n`))
})

test('set-captions replaces the matching track with an update', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytcap-'))
  const file = path.join(dir, 'v.srt')
  fs.writeFileSync(file, SRT)
  const { c, fetch } = setup({}, {
    [`${D}captions`]: () => json(200, { items: [{ id: 'cap-en', snippet: { language: 'en', name: '', trackKind: 'standard' } }] }),
    [`${U}captions`]: () => json(200, { id: 'cap-en' }),
  })
  const plan = await planCaptions(c, 'v1', file, { language: 'en' })
  assert.ok(plan.lines.some((l) => /replaces the en track cap-en/.test(l)))
  assert.ok(plan.lines.includes('cost: 450 quota units'))
  await plan.apply()
  const put = writes(fetch)[0]
  assert.equal(put.init.method, 'PUT')
  assert.ok(put.init.body.toString().includes('{"id":"cap-en","snippet":{"isDraft":false}}'))
  fs.writeFileSync(path.join(dir, 'x.txt'), SRT)
  await assert.rejects(planCaptions(c, 'v1', path.join(dir, 'x.txt'), {}), /srt, vtt or sbv/)
})

test('set-privacy goes only from private or unlisted, keeps the other status fields, and says when it publishes', async () => {
  const { c, fetch } = setup()
  const plan = await planPrivacy(c, 'v1', 'public')
  assert.ok(plan.lines.includes('privacy: unlisted -> public'))
  assert.ok(plan.lines.some((l) => /publishes the video/.test(l)))
  await plan.apply()
  assert.deepEqual(JSON.parse(writes(fetch)[0].init.body), { id: 'v1', status: { privacyStatus: 'public', embeddable: true, license: 'youtube', publicStatsViewable: true, selfDeclaredMadeForKids: false, containsSyntheticMedia: true } })
  await assert.rejects(planPrivacy(setup({ status: STATUS('public') }).c, 'v1', 'private'), /public now.*YouTube Studio/)
  await assert.rejects(planPrivacy(setup({ status: STATUS('private', { publishAt: '2026-12-01T00:00:00Z' }) }).c, 'v1', 'unlisted'), /scheduled/)
  await assert.rejects(planPrivacy(c, 'v1', 'unlisted'), /already unlisted/)
  await assert.rejects(planPrivacy(c, 'v1', 'open'), /private, unlisted or public/)
})

test('confirm refuses without a terminal, takes y or yes, and anything else is a no', async () => {
  await assert.rejects(confirm({ stdin: Object.assign(new PassThrough(), { isTTY: false }), stdout: new PassThrough() }), /terminal/)
  for (const [answer, want] of [['y\n', true], ['YES\n', true], ['n\n', false], ['\n', false], ['sure\n', false]]) {
    const stdin = Object.assign(new PassThrough(), { isTTY: true })
    const out = new PassThrough()
    const p = confirm({ stdin, stdout: out, question: 'Change it?' })
    stdin.end(answer)
    assert.equal(await p, want, answer)
  }
})

test('control characters in a title, description or caption file are refused, naming the field and the code', async () => {
  const { c } = setup()
  await assert.rejects(planTitle(c, 'v1', 'New \u001b[2J title'), /title has a control character \(code 27\)/)
  await assert.rejects(planDescription(c, 'v1', 'one\rtwo'), /description has a control character \(code 13\)/)
  await assert.rejects(planDescription(c, 'v1', 'one\u009btwo'), /code 155/)
  // a Windows line end is fine, and tabs and newlines are fine
  const ok = await planDescription(c, 'v1', 'Line one\r\nLine\ttwo\r\n')
  assert.ok(ok.lines.includes('+ Line\ttwo'))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytcap-'))
  const file = path.join(dir, 'v.srt')
  fs.writeFileSync(file, '1\n00:00:00,000 --> 00:00:01,000\nHi \u001b]0;x\u0007\n')
  const cap = setup({}, { [`${D}captions`]: () => json(200, { items: [] }) })
  await assert.rejects(planCaptions(cap.c, 'v1', file, {}), /captions have a control character \(code 27\)/)
})

test('text YouTube sends back is shown with its control characters made visible', async () => {
  const { c } = setup({ snippet: { ...SNIPPET, title: 'Old\u001b[31m red' } })
  const plan = await planTitle(c, 'v1', 'New title')
  assert.ok(plan.lines.includes('- Old\\x1b[31m red'), plan.lines.join('\n'))
})

test('after the yes, a video changed since the preview is not overwritten', async () => {
  let edited = false
  const v = { id: 'v1', snippet: SNIPPET, status: STATUS('unlisted') }
  const fetch = fakeFetch({ [`${D}videos`]: (url, init) => {
    if (init.method === 'PUT') return json(200, {})
    return json(200, { items: [edited ? { ...v, snippet: { ...SNIPPET, tags: ['nes', 'studio'] }, status: STATUS('unlisted', { embeddable: false }) } : v] })
  } })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: tmpLedger() })
  const title = await planTitle(c, 'v1', 'New title')
  const privacy = await planPrivacy(c, 'v1', 'public')
  edited = true
  await assert.rejects(title.apply(), /changed since the preview.*nothing was sent/)
  await assert.rejects(privacy.apply(), /changed since the preview.*nothing was sent/)
  assert.equal(writes(fetch).length, 0)
})

const THREAD = (channelId = 'UCown') => ({ items: [{ id: 'UgxTop123456', snippet: { channelId, videoId: 'v1', topLevelComment: { snippet: { authorDisplayName: '@fan', textOriginal: 'Good first vid\nKeep it up' } } } }] })
const replySetup = (thread = THREAD()) => setup({}, {
  [`${D}commentThreads`]: () => json(200, thread),
  [`${D}comments`]: (url, init) => json(200, { id: 'UgxTop123456.r1', ...JSON.parse(init.body) }),
})

test('reply shows the video, who it answers and the reply, sends nothing until apply, then one comments.insert', async () => {
  const { c, fetch } = replySetup()
  const plan = await planReply(c, 'UgxTop123456', 'Thanks!\nRoom 6 is next', { ownChannelId: 'UCown' })
  assert.deepEqual(plan.lines, ['video v1 "Old title"', 'reply to comment UgxTop123456 by @fan:', '  Good first vid Keep it up', 'reply:', '+ Thanks!', '+ Room 6 is next', 'it is public as soon as it is sent', 'cost: 50 quota units'])
  assert.equal(writes(fetch).length, 0)
  await plan.apply()
  const post = writes(fetch)
  assert.equal(post.length, 1)
  assert.equal(new URL(post[0].url).pathname, '/youtube/v3/comments')
  assert.equal(new URL(post[0].url).searchParams.get('part'), 'snippet')
  assert.deepEqual(JSON.parse(post[0].init.body), { snippet: { parentId: 'UgxTop123456', textOriginal: 'Thanks!\nRoom 6 is next' } })
})

test('reply refuses a reply id, an empty, too long or control-character text, another channel and a missing thread', async () => {
  const { c } = replySetup()
  const own = { ownChannelId: 'UCown' }
  await assert.rejects(planReply(c, 'UgxTop123456.r1', 'hi', own), /is a reply; reply under its thread instead, comment UgxTop123456/)
  await assert.rejects(planReply(c, 'UgxTop123456', '  ', own), /empty/)
  await assert.rejects(planReply(c, 'UgxTop123456', 'x'.repeat(10001), own), /10001 characters; the limit is 10000/)
  await assert.rejects(planReply(c, 'UgxTop123456', 'a\u001b[2Jb', own), /control character/)
  await assert.rejects(planReply(c, 'UgxTop123456', 'hi', {}), /own id is not set/)
  await assert.rejects(planReply(replySetup(THREAD('UCother')).c, 'UgxTop123456', 'hi', own), /not on this channel's video/)
  await assert.rejects(planReply(replySetup({ items: [] }).c, 'UgxTop123456', 'hi', own), /no comment thread UgxTop123456/)
})

test("a viewer's comment is quoted on one line, cut at 200 characters, with control characters made visible", async () => {
  const t = THREAD()
  t.items[0].snippet.topLevelComment.snippet.textOriginal = `\u001b[2J${'y'.repeat(300)}`
  const plan = await planReply(replySetup(t).c, 'UgxTop123456', 'hi', { ownChannelId: 'UCown' })
  assert.ok(plan.lines[2].startsWith('  \\x1b[2Jyyy'))
  assert.ok(plan.lines[2].endsWith('…'))
})
