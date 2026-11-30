import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { youtubeClient } from '../lib/client.mjs'
import { packagedUpload } from '../lib/packaged.mjs'
import { planUpload } from '../lib/upload.mjs'
import { fakeFetch, fakeSecret, json, noSecretIn, tmpLedger } from './fakes.mjs'

const API = 'https://www.googleapis.com/youtube/v3'
const START = 'https://www.googleapis.com/upload/youtube/v3/videos'
const SESSION = `${START}?upload_id=SESSION-SECRET`
const OWN = 'UCown0000000000000000rW_w'
const res = (status, body, headers = {}) => ({ ...json(status, body), headers: { get: (k) => headers[k.toLowerCase()] ?? null } })

function setup({ size = 700, put, privacy = 'private', location = SESSION, channel = OWN, after } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ytu-'))
  const file = path.join(dir, 'final.mp4')
  fs.writeFileSync(file, Buffer.from(Array.from({ length: size }, (_, i) => i % 251)))
  const got = []
  let reads = 0
  const fetch = fakeFetch({
    [`${API}/channels`]: () => json(200, { items: [{ id: channel, brandingSettings: { channel: { title: 'Agent Devlog' } } }] }),
    [`${API}/videos`]: (u, init) => (init.method === 'PUT' ? json(200, {}) : json(200, { items: [{ id: 'vid00000001', status: { privacyStatus: reads++ && after ? after : privacy } }] })),
    [START]: (u, init) => {
      if (init.method === 'PUT') {
        got.push({ range: init.headers['Content-Range'], body: init.body })
        return put ? put(got.length, init) : res(200, { id: 'vid00000001' })
      }
      return res(200, {}, { location })
    },
  })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: tmpLedger() })
  const uploadsFile = path.join(dir, 'uploads.json')
  const plan = (over = {}) => planUpload(c, OWN, { file, st: fs.statSync(file), title: 'My title', description: 'Line\n', synthetic: 'yes', uploadsFile, ...over })
  return { c, file, fetch, got, plan, uploadsFile }
}

test('the upload is always Private and carries the packaging\'s title, description and altered-content answer', async () => {
  const s = setup()
  const plan = await s.plan()
  assert.match(plan.lines.join('\n'), /upload as Private/)
  assert.equal(s.fetch.calls.filter((x) => x.url.startsWith(START)).length, 0, 'the preview sends nothing')
  assert.deepEqual(await plan.apply(), { video: 'vid00000001', privacy: 'private' })
  const open = s.fetch.calls.find((x) => x.url.startsWith(START) && x.init.method === 'POST')
  assert.deepEqual(JSON.parse(open.init.body), { snippet: { title: 'My title', description: 'Line' }, status: { privacyStatus: 'private', containsSyntheticMedia: true } })
  assert.match(open.url, /uploadType=resumable/)
  assert.match(open.url, /part=snippet%2Cstatus/)
  assert.equal(JSON.parse(fs.readFileSync(s.uploadsFile, 'utf8'))[0].video, 'vid00000001')
})

test('a video that comes back not private is set to private, and an upload that stays public fails loudly', async () => {
  const s = setup({ privacy: 'public', after: 'private' })
  await (await s.plan()).apply()
  const put = s.fetch.calls.find((x) => x.url.startsWith(`${API}/videos`) && x.init.method === 'PUT')
  assert.equal(JSON.parse(put.init.body).status.privacyStatus, 'private')
  const t = setup({ privacy: 'public' })
  await assert.rejects((await t.plan()).apply(), /not private.*NOW/)
  assert.equal(JSON.parse(fs.readFileSync(t.uploadsFile, 'utf8')).length, 1, 'still on record')
})

test('the same file is refused a second time without --again; a changed file sends nothing', async () => {
  const s = setup()
  await (await s.plan()).apply()
  await assert.rejects(s.plan(), /already up as vid00000001.*--again/)
  const p = await s.plan({ again: true })
  fs.appendFileSync(s.file, 'x')
  const n = s.got.length
  await assert.rejects(p.apply(), /changed since the preview/)
  assert.equal(s.got.length, n)
})

test('another channel\'s login, a missing answer and bad text are refused before anything is sent', async () => {
  await assert.rejects(setup({ channel: 'UCelse000000000000000wxyz' }).plan())
  const s = setup()
  await assert.rejects(s.plan({ synthetic: undefined }), /altered or synthetic/)
  await assert.rejects(s.plan({ title: '' }), /no title/)
  await assert.rejects(s.plan({ description: 'a <b>' }), /< or >/)
  await assert.rejects(s.plan({ title: 'a\u001b[2J' }), /control character/)
  fs.writeFileSync(s.uploadsFile, '{broken')
  await assert.rejects(s.plan(), /can't be ruled out/)
})

test('pieces go up in order and a broken one is picked up where YouTube says it stopped', async () => {
  const size = 700
  const s = setup({
    size,
    put: (n) => {
      if (n === 1) return res(308, {}, { range: 'bytes=0-255' })
      if (n === 2) throw new Error('socket hang up')
      if (n === 3) return res(308, {}, { range: 'bytes=0-299' })
      if (n === 4) return res(503, {})
      if (n === 5) return res(308, {}, { range: 'bytes=0-555' })
      return res(200, { id: 'vid00000001' })
    },
  })
  const v = await s.c.uploadVideo({ meta: {}, file: s.file, type: 'video/mp4', piece: 256, sleep: async () => {} })
  assert.equal(v.id, 'vid00000001')
  assert.deepEqual(s.got.map((g) => g.range), ['bytes 0-255/700', 'bytes 256-511/700', 'bytes */700', 'bytes 300-555/700', 'bytes */700', 'bytes 556-699/700'])
  assert.deepEqual(Buffer.from(s.got[5].body), fs.readFileSync(s.file).subarray(556))
})

test('an upload that keeps failing stops, and the session address and login never reach the message', async () => {
  const s = setup({ put: () => { throw new Error(`fetch failed ${SESSION}`) } })
  await assert.rejects(s.c.uploadVideo({ meta: {}, file: s.file, type: 'video/mp4', piece: 256, sleep: async () => {} }), (e) => {
    assert.doesNotMatch(e.message, /SESSION-SECRET/)
    noSecretIn(e.message)
    return /broke off/.test(e.message)
  })
  assert.ok(s.got.length <= 6)
  const stuck = setup({ put: () => res(308, {}) })
  await assert.rejects(stuck.c.uploadVideo({ meta: {}, file: stuck.file, type: 'video/mp4', piece: 256, sleep: async () => {} }), /not finished/)
})

test('the login is sent only to a googleapis.com upload address', async () => {
  for (const location of ['https://evil.example/upload/youtube/v3/videos', 'http://www.googleapis.com/upload/youtube/v3', '']) {
    const s = setup({ location })
    await assert.rejects(s.c.uploadVideo({ meta: {}, file: s.file, type: 'video/mp4' }), /nothing was uploaded/)
    assert.equal(s.got.length, 0)
  }
})

test('a packaging check that fails stops the upload before anything else is read', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ytp-'))
  const runCheck = () => ({ status: 1, stdout: 'ERROR title: empty\n' })
  assert.throws(() => packagedUpload({ root, config: {}, runCheck }), /packaging check did not pass.*title: empty/)
  assert.throws(() => packagedUpload({ root, config: {}, list: 'elsewhere/cut.json', runCheck }), /not a Short/)
})

test('a clean packaging with no export check on record is refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ytp-'))
  fs.writeFileSync(path.join(root, 'cut.json'), JSON.stringify({ beats: [] }))
  const config = { paths: { output: path.join(root, 'out') }, export: { dir: 'export' } }
  assert.throws(() => packagedUpload({ root, config, runCheck: () => ({ status: 0 }) }), /no export check on record/)
})
