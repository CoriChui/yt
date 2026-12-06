// Posting one Reel: the caption check, the publishing limit, the container, the upload, the wait and the publish.
// Meta's docs, "Reels publishing": POST /<ig-id>/media (media_type=REELS, upload_type=resumable), then the file's bytes to the
// upload host (Instagram API with Facebook Login for Business / Unified Login only), then GET /<container>?fields=status_code until FINISHED, then POST /<ig-id>/media_publish.
import { uploadUrl } from './client.mjs'

export const CAPTION = { maxChars: 2200, maxHashtags: 30, maxMentions: 20 }

/** { errors, warnings } for a caption text. */
export function checkCaption(text) {
  const errors = []
  const warnings = []
  const chars = [...text].length
  if (chars > CAPTION.maxChars) errors.push(`the caption is ${chars} characters; Instagram takes ${CAPTION.maxChars} at most`)
  const tags = (text.match(/(?:^|\s)#[\p{L}\p{N}_]+/gu) ?? []).length
  if (tags > CAPTION.maxHashtags) errors.push(`the caption has ${tags} hashtags; Instagram takes ${CAPTION.maxHashtags} at most`)
  const mentions = (text.match(/(?:^|\s)@[\w.]+/g) ?? []).length
  if (mentions > CAPTION.maxMentions) errors.push(`the caption has ${mentions} @ tags; Instagram takes ${CAPTION.maxMentions} at most`)
  if (!text.trim()) warnings.push('the caption is empty')
  if (text.includes('—')) warnings.push('the caption has an em-dash; the channel avoids them')
  return { errors, warnings }
}

/** The container's form fields. thumb_offset is in milliseconds. */
export function containerForm({ caption, shareToFeed = false, coverAtSec, aiGenerated = false, videoUrl }) {
  const form = { media_type: 'REELS', caption, share_to_feed: String(Boolean(shareToFeed)) }
  if (videoUrl) form.video_url = videoUrl
  else form.upload_type = 'resumable'
  if (coverAtSec !== undefined && coverAtSec !== null) form.thumb_offset = String(Math.round(coverAtSec * 1000))
  if (aiGenerated) form.is_ai_generated = 'true'
  return form
}

/** { used, total, seconds } from /content_publishing_limit. */
export async function publishingLimit(client, igId) {
  const d = await client.graph(`${igId}/content_publishing_limit`, { params: { fields: 'quota_usage,config' } })
  const row = d.data?.[0]
  if (!row) throw new Error('Instagram sent no publishing limit')
  return { used: Number(row.quota_usage ?? 0), total: Number(row.config?.quota_total ?? 100), seconds: Number(row.config?.quota_duration ?? 86400) }
}

const sleepFor = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Sends the Reel. bytes: the file's contents (a Buffer), null with videoUrl. Returns { containerId, mediaId, permalink }.
 * poll: { intervalMs, timeoutMs }, sleep and now injectable. Every step is logged with log(line).
 */
export async function sendReel({ client, igId, form, bytes, videoUrl, poll = {}, sleep = sleepFor, now = () => Date.now(), log = () => {} }) {
  const intervalMs = poll.intervalMs ?? 5000
  const timeoutMs = poll.timeoutMs ?? 10 * 60 * 1000
  let made
  try {
    made = await client.graph(`${igId}/media`, { method: 'POST', form })
  } catch (e) {
    const hint = videoUrl ? '' : ' If Instagram refuses the local upload for this app, put the file at a public https address and run again with --video-url <address>.'
    throw new Error(`could not create the Reel container: ${e.message}${hint}`)
  }
  const containerId = made.id
  if (!containerId) throw new Error('Instagram sent no container id')
  log(`container ${containerId} created`)
  if (!videoUrl) {
    const target = typeof made.uri === 'string' && made.uri ? made.uri : uploadUrl(containerId)
    const r = await client.rupload(target, { bytes })
    if (r?.success !== true) throw new Error(`the upload did not report success (container ${containerId})`)
    log('file uploaded')
  }
  const start = now()
  for (;;) {
    const s = await client.graph(containerId, { params: { fields: 'status_code,status' } })
    if (s.status_code === 'FINISHED') break
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error(`Instagram could not process the video (${s.status_code}${s.status ? `: ${s.status}` : ''}); container ${containerId}`)
    if (now() - start > timeoutMs) throw new Error(`Instagram was still processing the video after ${Math.round(timeoutMs / 60000)} minutes (status ${s.status_code}); container ${containerId} stays valid for 24 hours, but yt cannot resume it: check the Instagram app, and run the post again only if nothing appeared`)
    await sleep(intervalMs)
  }
  log('video processed')
  const pub = await client.graph(`${igId}/media_publish`, { method: 'POST', form: { creation_id: containerId } })
  if (!pub.id) throw new Error(`Instagram sent no media id after publishing (container ${containerId})`)
  const info = await client.graph(pub.id, { params: { fields: 'permalink,media_product_type,timestamp' } })
  return { containerId, mediaId: pub.id, permalink: info.permalink ?? null, postedAt: info.timestamp ?? null }
}
