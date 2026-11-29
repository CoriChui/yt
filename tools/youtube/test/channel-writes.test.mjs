// The channel writes: set-channel-description and set-banner read the channel first, show the exact change, send
// nothing until apply(), and send brandingSettings back whole (channels.update deletes any field left out).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { youtubeClient } from '../lib/client.mjs'
import { planBanner, planChannelDescription } from '../lib/channel-writes.mjs'
import { fakeFetch, fakeSecret, json, tmpLedger } from './fakes.mjs'

const D = 'https://www.googleapis.com/youtube/v3/'
const U = 'https://www.googleapis.com/upload/youtube/v3/'
const OWN = 'UCown0000000000000000rW_w'
const BRANDING = { channel: { title: 'Happy Nothingness', description: 'Old line\n', keywords: 'cartoon dot', country: 'US', defaultLanguage: 'en' }, image: { bannerExternalUrl: 'https://yt3.example/old' } }

function setup({ id = OWN, branding = BRANDING } = {}) {
  let current = structuredClone(branding)
  const fetch = fakeFetch({
    [`${D}channels`]: (url, init) => {
      if (init.method === 'PUT') { current = JSON.parse(init.body).brandingSettings; return json(200, JSON.parse(init.body)) }
      return json(200, { items: [{ id, brandingSettings: current }] })
    },
    [`${U}channelBanners/insert`]: () => json(200, { url: 'https://yt3.example/new' }),
  })
  const c = youtubeClient({ fetch, secret: fakeSecret(), ledger: tmpLedger() })
  return { c, fetch, edit: (b) => { current = b } }
}
const sent = (fetch) => fetch.calls.filter((x) => ['PUT', 'POST'].includes(x.init.method) && !x.url.startsWith('https://oauth2'))

function png(w, h, extra = 0) {
  const b = Buffer.alloc(33 + extra)
  b.writeUInt32BE(0x89504e47, 0)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(w, 16)
  b.writeUInt32BE(h, 20)
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ytb-')), 'banner.png')
  fs.writeFileSync(f, b)
  return f
}

test('set-channel-description shows a line diff, sends nothing before apply, then keeps every other branding field', async () => {
  const { c, fetch } = setup()
  const plan = await planChannelDescription(c, OWN, 'New line\n')
  assert.deepEqual(plan.lines, ['channel …rW_w "Happy Nothingness"', 'description:', '- Old line', '+ New line', 'cost: 51 quota units'])
  assert.equal(sent(fetch).length, 0)
  await plan.apply()
  const put = sent(fetch)[0]
  assert.equal(new URL(put.url).searchParams.get('part'), 'brandingSettings')
  const body = JSON.parse(put.init.body)
  assert.equal(body.id, OWN)
  assert.deepEqual(body.brandingSettings.channel, { description: 'New line\n', keywords: 'cartoon dot', country: 'US', defaultLanguage: 'en' })
  assert.deepEqual(body.brandingSettings.image, { bannerExternalUrl: 'https://yt3.example/old' })
})

test('set-channel-description refuses another channel, too long, unchanged or angle-bracket text', async () => {
  await assert.rejects(planChannelDescription(setup({ id: 'UCother000000000000000abcd' }).c, OWN, 'x'), /…abcd.*…rW_w/)
  const { c } = setup()
  await assert.rejects(planChannelDescription(c, OWN, 'x'.repeat(1001)), /1001 characters; the limit is 1000/)
  await assert.rejects(planChannelDescription(c, OWN, 'Old line'), /already/)
  await assert.rejects(planChannelDescription(c, OWN, 'a <b>'), /< or >/)
  await assert.rejects(planChannelDescription(c, null, 'x'), /OWN_CHANNEL_ID/)
})

test('set-channel-description stops when the channel changed between the preview and the yes', async () => {
  const { c, fetch, edit } = setup()
  const plan = await planChannelDescription(c, OWN, 'New line')
  edit({ ...BRANDING, channel: { ...BRANDING.channel, keywords: 'changed in studio' } })
  await assert.rejects(plan.apply(), /changed since the preview/)
  assert.equal(sent(fetch).length, 0)
})

test('set-banner uploads the image after the yes, then sets it as the banner and keeps the description', async () => {
  const { c, fetch } = setup()
  const plan = await planBanner(c, OWN, png(2560, 1440))
  assert.match(plan.lines[1], /^banner: .*banner\.png \(png, 33 bytes, 2560x1440\)$/)
  assert.equal(plan.lines.at(-1), 'cost: 101 quota units')
  assert.equal(sent(fetch).length, 0)
  await plan.apply()
  const [up, put] = sent(fetch)
  assert.ok(up.url.startsWith(`${U}channelBanners/insert`))
  assert.equal(up.init.headers['Content-Type'], 'image/png')
  const body = JSON.parse(put.init.body)
  assert.deepEqual(body.brandingSettings.image, { bannerExternalUrl: 'https://yt3.example/new' })
  assert.equal(body.brandingSettings.channel.description, 'Old line\n')
})

test('set-banner refuses a wrong type, a too small or not 16:9 image, and a file over 6 MB', async () => {
  const { c } = setup()
  await assert.rejects(planBanner(c, OWN, 'banner.gif'), /png or jpeg/)
  await assert.rejects(planBanner(c, OWN, png(1920, 1080)), /at least 2048x1152/)
  await assert.rejects(planBanner(c, OWN, png(2560, 1600)), /16:9/)
  await assert.rejects(planBanner(c, OWN, png(2560, 1440, 6 * 1024 * 1024)), /6 MB/)
})
