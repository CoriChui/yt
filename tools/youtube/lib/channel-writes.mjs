// The channel writes behind yt youtube set-channel-description and set-banner. Each reads the login's channel, checks
// it is the channel's OWN_CHANNEL_ID, and returns { lines, apply } like lib/writes.mjs; the CLI calls apply() only after
// the owner's typed yes. channels.update deletes any brandingSettings field left out of the request, so the whole part
// goes back with one field changed, read again after the yes so an edit made in YouTube Studio is not overwritten.
// The profile picture and the made-for-kids setting have no working API: those stay in YouTube Studio.
import fs from 'node:fs'
import path from 'node:path'

import { UNITS } from './client.mjs'
import { CONTROL, visible } from './reads.mjs'

const DESCRIPTION_MAX = 1000
const BANNER_MAX = 6 * 1024 * 1024
const BANNER_MIN = [2048, 1152]
// the fields channels.update takes in brandingSettings.channel; the title is left out (it may only be sent unchanged)
const CHANNEL_KEYS = ['description', 'keywords', 'country', 'defaultLanguage', 'trackingAnalyticsAccountId', 'unsubscribedTrailer']
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]))
export const tail = (id) => `…${String(id).slice(-4)}`
const cost = (...methods) => `cost: ${methods.reduce((s, m) => s + UNITS[m], 0)} quota units`
export const sizeText = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : b >= 1024 ? `${(b / 1024).toFixed(0)} KB` : `${b} bytes`)

export async function readChannel(c, ownChannelId) {
  if (!ownChannelId) throw new Error('set OWN_CHANNEL_ID in channels/<id>/channel.env first')
  const d = await c.data('channels.list', 'channels', { params: { part: 'brandingSettings', mine: 'true' } })
  const ch = d.items?.[0]
  if (!ch) throw new Error('this login has no channel; run yt youtube login')
  if (ch.id !== ownChannelId) throw new Error(`the login is for channel ${tail(ch.id)}, but this channel is ${tail(ownChannelId)}: run yt youtube login --channel <id>`)
  return ch
}

/** What goes back: every writable channel field and the image part as YouTube returned them. */
const branding = (ch) => {
  const b = ch.brandingSettings ?? {}
  return { channel: pick(b.channel, CHANNEL_KEYS), ...(b.image ? { image: b.image } : {}) }
}

function plan(c, ownChannelId, ch, lines, change) {
  const before = branding(ch)
  return {
    lines: [`channel ${tail(ch.id)} "${visible(ch.brandingSettings?.channel?.title ?? '')}"`, ...lines],
    async apply() {
      const now = branding(await readChannel(c, ownChannelId))
      if (JSON.stringify(now) !== JSON.stringify(before)) throw new Error('the channel changed since the preview (maybe in YouTube Studio); nothing was sent. Run the command again to see the change against what is there now')
      const next = await change(before)
      return c.data('channels.update', 'channels', { method: 'PUT', params: { part: 'brandingSettings' }, body: { id: ch.id, brandingSettings: next } })
    },
  }
}

const diff = (o, n) => {
  const a = String(o).trimEnd().split('\n')
  const b = String(n).trimEnd().split('\n')
  return [...a.filter((l) => !b.includes(l)).map((l) => `- ${l}`), ...b.filter((l) => !a.includes(l)).map((l) => `+ ${l}`)]
}

export async function planChannelDescription(c, ownChannelId, text) {
  const d = String(text ?? '').replace(/\r\n/g, '\n')
  if (!ownChannelId) throw new Error('set OWN_CHANNEL_ID in channels/<id>/channel.env first')
  if ([...d].length > DESCRIPTION_MAX) throw new Error(`the description is ${[...d].length} characters; the limit is ${DESCRIPTION_MAX}`)
  const m = CONTROL.exec(d)
  if (m) throw new Error(`the description has a control character (code ${m[0].charCodeAt(0)}); take it out and run it again`)
  if (/[<>]/.test(d)) throw new Error('the description has a < or >, which YouTube does not take')
  const ch = await readChannel(c, ownChannelId)
  const old = ch.brandingSettings?.channel?.description ?? ''
  if (old.trimEnd() === d.trimEnd()) throw new Error('the description is already that')
  return plan(c, ownChannelId, ch, ['description:', ...diff(old, d).map(visible), cost('channels.list', 'channels.update')],
    async (b) => ({ ...b, channel: { ...b.channel, description: d } }))
}

function imageSize(b, ext) {
  if (ext === '.png') return b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR' ? [b.readUInt32BE(16), b.readUInt32BE(20)] : null
  // jpeg: walk the segments to the first start-of-frame marker
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]
    i += 2 + b.readUInt16BE(i + 2)
  }
  return null
}

export async function planBanner(c, ownChannelId, file) {
  const ext = path.extname(String(file)).toLowerCase()
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[ext]
  if (!type) throw new Error('the banner must be a png or jpeg file')
  const abs = path.resolve(file)
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`no file ${abs} for the banner`)
  const bytes = fs.readFileSync(abs)
  if (bytes.length > BANNER_MAX) throw new Error(`the banner is ${sizeText(bytes.length)}; YouTube takes 6 MB at most`)
  const dims = imageSize(bytes, ext)
  if (!dims) throw new Error(`could not read the size of ${abs}`)
  const [w, h] = dims
  if (w < BANNER_MIN[0] || h < BANNER_MIN[1]) throw new Error(`the banner is ${w}x${h}; YouTube needs at least 2048x1152 (2560x1440 is best)`)
  if (Math.abs(w / h - 16 / 9) > 0.01) throw new Error(`the banner is ${w}x${h}, not 16:9`)
  const ch = await readChannel(c, ownChannelId)
  return plan(c, ownChannelId, ch, [`banner: ${visible(abs)} (${ext === '.png' ? 'png' : 'jpeg'}, ${sizeText(bytes.length)}, ${w}x${h})`, 'replaces the current banner', cost('channels.list', 'channelBanners.insert', 'channels.update')],
    async (b) => {
      const r = await c.upload('channelBanners.insert', 'channelBanners/insert', { params: { uploadType: 'media' }, headers: { 'Content-Type': type }, body: bytes })
      if (!r?.url) throw new Error('YouTube took the banner image but sent back no url; nothing else was changed')
      return { ...b, image: { ...(b.image ?? {}), bannerExternalUrl: r.url } }
    })
}
