// yt youtube upload-private: one new video, always Private (owner 2026-11-30: agents may upload as Private). The file is
// the export yt export check passed, unchanged since; the title, the description and the altered-content answer are the
// ones yt packaging check passed. privacyStatus is fixed here: YouTube makes an upload public when it is left out, and
// since 2026-11-02 it no longer locks uploads from an unverified project. After the upload the video is read back, and
// anything but private is set to private at once. Going public is the owner's, with set-privacy or in YouTube Studio.
import fs from 'node:fs'
import path from 'node:path'

import { CONTROL, getVideo, visible } from './reads.mjs'
import { readChannel, sizeText, tail } from './channel-writes.mjs'

export const PRIVATE = 'private'
const TYPES = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v' }

const sameFile = (a, st) => a.size === st.size && Math.abs(a.mtimeMs - st.mtimeMs) < 1000

/** Uploads made before from this output folder: [{ at, file, size, mtimeMs, video }]. */
export function readUploads(file) {
  if (!fs.existsSync(file)) return []
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (!Array.isArray(d)) throw new Error('not a list')
    return d
  } catch (e) {
    throw new Error(`could not read ${file} (${e.message}), so a second upload of the same file can't be ruled out`)
  }
}

/**
 * The upload as { lines, apply }. export: { file, st }. title, description, synthetic ("yes" or "no") from packaging.
 * uploadsFile: where finished uploads are listed; the same file is refused a second time unless `again`.
 */
export async function planUpload(c, ownChannelId, { file, st, title, description, synthetic, uploadsFile, again = false, onProgress }) {
  const type = TYPES[path.extname(file).toLowerCase()]
  if (!type) throw new Error(`${file} is not an mp4, m4v or mov file`)
  if (!st.size) throw new Error(`${file} is empty`)
  const t = String(title ?? '').trim()
  if (!t) throw new Error('the packaging has no title')
  const d = String(description ?? '').replace(/\r\n/g, '\n').trim()
  for (const [what, text] of [['title', t], ['description', d]]) {
    if (CONTROL.test(text)) throw new Error(`the ${what} has a control character; take it out and run it again`)
    if (/[<>]/.test(text)) throw new Error(`the ${what} has a < or >, which YouTube does not take`)
  }
  if (!['yes', 'no'].includes(synthetic)) throw new Error('the packaging has no yes or no for the altered or synthetic content question')
  const before = readUploads(uploadsFile).find((u) => sameFile(u, st))
  if (before && !again) throw new Error(`this file is already up as ${before.video} (${before.at}); add --again to upload it a second time`)
  const ch = await readChannel(c, ownChannelId)
  const meta = { snippet: { title: t, description: d }, status: { privacyStatus: PRIVATE, containsSyntheticMedia: synthetic === 'yes' } }
  const plan = {
    lines: [
      `channel ${tail(ch.id)} "${visible(ch.brandingSettings?.channel?.title ?? '')}"`,
      `upload as Private: ${visible(file)} (${sizeText(st.size)}, ${st.mtime.toISOString()})`,
      `title: ${visible(t)}`,
      `description: ${d.split('\n').length} lines, ${d.length} characters`,
      `altered or synthetic content: ${synthetic}`,
      'cost: 1 of the 100 uploads a day',
    ],
    result: null,
    async apply() {
      const now = fs.statSync(file)
      if (!sameFile(now, st)) throw new Error(`${file} changed since the preview; nothing was sent`)
      const v = await c.uploadVideo({ params: { part: 'snippet,status' }, meta, file, type, onProgress })
      if (!v?.id) throw new Error('YouTube took the file but sent no video id; look in YouTube Studio before trying again')
      // on record before anything else can fail, so the same file is not sent twice
      fs.mkdirSync(path.dirname(uploadsFile), { recursive: true })
      fs.writeFileSync(uploadsFile, JSON.stringify([...readUploads(uploadsFile), { at: new Date().toISOString(), file, size: st.size, mtimeMs: st.mtimeMs, video: v.id }], null, 2) + '\n')
      const status = v.status?.privacyStatus ? v.status : (await getVideo(c, v.id, 'status')).status ?? {}
      if (status.privacyStatus !== PRIVATE) {
        await c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'status' }, body: { id: v.id, status: { privacyStatus: PRIVATE, containsSyntheticMedia: synthetic === 'yes' } } })
        const then = (await getVideo(c, v.id, 'status')).status?.privacyStatus
        if (then !== PRIVATE) throw new Error(`video ${v.id} is ${then ?? 'unknown'}, not private: set it to private in YouTube Studio NOW`)
      }
      plan.result = { video: v.id, privacy: PRIVATE, ...(status.containsSyntheticMedia !== undefined ? { synthetic: status.containsSyntheticMedia } : {}) }
      return plan.result
    },
  }
  return plan
}
