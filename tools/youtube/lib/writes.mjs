// The writes behind yt youtube set-*: each reads the video, checks the new value, and returns { lines, apply }. The
// lines are the exact change (old and new lines for text; file, type and size for a thumbnail or captions) and apply()
// makes it. Nothing is sent before apply(), and the CLI calls apply() only after the owner's typed yes (lib/confirm.mjs).
// videos.update replaces the whole part it is given, so the snippet or status goes back whole with one field changed.
// There is no upload here: the owner uploads in YouTube Studio.
import fs from 'node:fs'
import path from 'node:path'

import { UNITS } from './client.mjs'
import { CONTROL, getVideo, visible } from './reads.mjs'

const TITLE_MAX = 100
const DESCRIPTION_MAX_BYTES = 5000
const THUMB_MAX = 2 * 1024 * 1024
const CAPTION_MAX = 100 * 1024 * 1024
const REPLY_MAX = 10000
const cost = (...methods) => `cost: ${methods.reduce((s, m) => s + UNITS[m], 0)} quota units`
const sizeText = (b) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : b >= 1024 ? `${(b / 1024).toFixed(0)} KB` : `${b} bytes`)

/** Old vs new, line by line: "- " removed, "+ " added, "  " kept; a run of more than 3 kept lines is folded. */
export function lineDiff(oldText, newText) {
  const a = String(oldText).split('\n')
  const b = String(newText).split('\n')
  const lcs = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1])
  const raw = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { raw.push(`  ${a[i]}`); i++; j++ } else if (lcs[i + 1][j] >= lcs[i][j + 1]) raw.push(`- ${a[i++]}`)
    else raw.push(`+ ${b[j++]}`)
  }
  while (i < a.length) raw.push(`- ${a[i++]}`)
  while (j < b.length) raw.push(`+ ${b[j++]}`)
  const out = []
  for (let k = 0; k < raw.length;) {
    let e = k
    while (e < raw.length && raw[e].startsWith('  ')) e++
    const run = e - k
    if (run > 3) {
      if (k > 0) out.push(raw[k])
      out.push(`  ... ${run - (k > 0 ? 1 : 0) - (e < raw.length ? 1 : 0)} unchanged lines`)
      if (e < raw.length) out.push(raw[e - 1])
      k = e
    } else if (run > 0) {
      out.push(...raw.slice(k, e))
      k = e
    } else out.push(raw[k++])
  }
  return out
}

const SNIPPET_KEYS = ['title', 'description', 'categoryId', 'tags', 'defaultLanguage', 'defaultAudioLanguage']
const STATUS_KEYS = ['privacyStatus', 'embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids', 'containsSyntheticMedia']
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o?.[k] !== undefined).map((k) => [k, o[k]]))
// Studio's "Not applicable" video language reads back as zxx, but videos.update answers 400 invalidVideoMetadata
// when zxx is sent, even unchanged (2026-11-29). Leaving it out lets the write through; YouTube then fills the
// audio language from defaultLanguage.
const sendable = (s) => (s.defaultAudioLanguage === 'zxx' ? (({ defaultAudioLanguage, ...rest }) => rest)(s) : s)

export { visible }

const head = (v) => `video ${v.id} "${visible(v.snippet?.title)}"`

/** Refuses a control character (Windows line ends are taken as newlines first), naming the field and the code. */
function noControls(what, text, verb = 'has') {
  const m = CONTROL.exec(text)
  if (m) throw new Error(`the ${what} ${verb} a control character (code ${m[0].charCodeAt(0)}); take it out and run it again`)
}

function textRules(what, text) {
  noControls(what, text)
  if (/[<>]/.test(text)) throw new Error(`the ${what} has a < or >, which YouTube does not take`)
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const STALE = (id) => `video ${id} changed since the preview (someone edited it, maybe in YouTube Studio); nothing was sent. Run the command again to see the change against what is there now`

async function snippetPlan(c, id, field, value, diffLines) {
  const v = await getVideo(c, id, 'snippet')
  if (!v.snippet?.categoryId) throw new Error(`video ${id} came back with no category, so its snippet cannot be sent back whole`)
  const old = v.snippet[field] ?? ''
  if (String(old).trimEnd() === String(value).trimEnd()) throw new Error(`the ${field} is already that`)
  const before = sendable(pick(v.snippet, SNIPPET_KEYS))
  return {
    lines: [head(v), `${field}:`, ...diffLines(old, value).map(visible), cost('videos.update')],
    // read again after the yes: the snippet goes back whole, so a change made since would be overwritten
    async apply() {
      const now = await getVideo(c, id, 'snippet')
      if (!same(sendable(pick(now.snippet, SNIPPET_KEYS)), before)) throw new Error(STALE(id))
      return c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'snippet' }, body: { id, snippet: { ...before, [field]: value } } })
    },
  }
}

export async function planTitle(c, id, title) {
  const t = String(title ?? '').trim()
  if (!t) throw new Error('the title is empty')
  if (t.length > TITLE_MAX) throw new Error(`the title is ${t.length} characters; the limit is ${TITLE_MAX}`)
  textRules('title', t)
  return snippetPlan(c, id, 'title', t, (o, n) => [`- ${o}`, `+ ${n}`])
}

export async function planDescription(c, id, text) {
  const d = String(text ?? '').replace(/\r\n/g, '\n')
  const bytes = Buffer.byteLength(d, 'utf8')
  if (bytes > DESCRIPTION_MAX_BYTES) throw new Error(`the description is ${bytes} bytes; the limit is ${DESCRIPTION_MAX_BYTES}`)
  textRules('description', d)
  return snippetPlan(c, id, 'description', d, (o, n) => lineDiff(String(o).trimEnd(), n.trimEnd()))
}

function readFileFor(file, what) {
  const abs = path.resolve(file)
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) throw new Error(`no file ${abs} for the ${what}`)
  return { abs, bytes: fs.readFileSync(abs) }
}

const pngSize = (b) => (b.length >= 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR' ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : null)

export async function planThumbnail(c, id, file) {
  const ext = path.extname(String(file)).toLowerCase()
  const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }[ext]
  if (!type) throw new Error('the thumbnail must be a png or jpeg file')
  const { abs, bytes } = readFileFor(file, 'thumbnail')
  if (bytes.length > THUMB_MAX) throw new Error(`the thumbnail is ${sizeText(bytes.length)}; YouTube takes 2 MB at most`)
  const v = await getVideo(c, id, 'snippet')
  const dims = ext === '.png' ? pngSize(bytes) : null
  return {
    lines: [head(v), `thumbnail: ${visible(abs)} (${ext === '.png' ? 'png' : 'jpeg'}, ${sizeText(bytes.length)}${dims ? `, ${dims}` : ''})`, 'replaces the current thumbnail', cost('thumbnails.set')],
    apply: () => c.upload('thumbnails.set', 'thumbnails/set', { params: { videoId: id, uploadType: 'media' }, headers: { 'Content-Type': type }, body: bytes }),
  }
}

function multipart(meta, bytes) {
  const boundary = `yt-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  return { headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body }
}

export async function planCaptions(c, id, file, { language = 'en', name = '' } = {}) {
  const ext = path.extname(String(file)).toLowerCase().slice(1)
  if (!['srt', 'vtt', 'sbv'].includes(ext)) throw new Error('the captions must be an srt, vtt or sbv file')
  if (!/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(language)) throw new Error(`"${language}" is not a language code (en, en-US)`)
  const { abs, bytes: raw } = readFileFor(file, 'captions')
  if (!raw.length) throw new Error(`${abs} is empty`)
  const text = raw.toString('utf8').replace(/^\ufeff/, '').replace(/\r\n/g, '\n')
  noControls('captions', text, 'have')
  const bytes = Buffer.from(text, 'utf8')
  if (bytes.length > CAPTION_MAX) throw new Error(`${abs} is over 100 MB`)
  const cues = (bytes.toString('utf8').match(/-->/g) ?? []).length
  const v = await getVideo(c, id, 'snippet')
  const tracks = (await c.data('captions.list', 'captions', { params: { part: 'snippet', videoId: id } })).items ?? []
  const same = tracks.find((t) => t.snippet?.trackKind !== 'asr' && t.snippet?.language === language && (t.snippet?.name ?? '') === name)
  const lines = [head(v), `captions: ${visible(abs)} (${ext}, ${sizeText(raw.length)}, ${cues} cue${cues === 1 ? '' : 's'})`]
  if (same) {
    lines.push(`replaces the ${language} track ${same.id}${name ? ` "${name}"` : ''}`, cost('captions.update'))
    const mp = multipart({ id: same.id, snippet: { isDraft: false } }, bytes)
    return { lines, apply: () => c.upload('captions.update', 'captions', { method: 'PUT', params: { part: 'snippet', uploadType: 'multipart' }, ...mp }) }
  }
  lines.push(`adds a new ${language} track${name ? ` "${name}"` : ''}`, cost('captions.insert'))
  const mp = multipart({ snippet: { videoId: id, language, name, isDraft: false } }, bytes)
  return { lines, apply: () => c.upload('captions.insert', 'captions', { method: 'POST', params: { part: 'snippet', uploadType: 'multipart' }, ...mp }) }
}

const PRIVACY = ['private', 'unlisted', 'public']

export async function planPrivacy(c, id, target) {
  if (!PRIVACY.includes(target)) throw new Error('privacy must be private, unlisted or public, typed in full')
  const v = await getVideo(c, id, 'snippet,status')
  const now = v.status?.privacyStatus
  if (now === 'public') throw new Error(`video ${id} is public now; this tool only changes a private or unlisted video, so change it in YouTube Studio`)
  if (!['private', 'unlisted'].includes(now)) throw new Error(`video ${id} has privacy "${now ?? 'unknown'}"; this tool only changes a private or unlisted video`)
  if (v.status?.publishAt) throw new Error(`video ${id} is scheduled for ${v.status.publishAt}; change a scheduled video in YouTube Studio`)
  if (now === target) throw new Error(`video ${id} is already ${target}`)
  const lines = [head(v), `privacy: ${now} -> ${target}`]
  if (target === 'public') lines.push('this publishes the video: anyone can find and watch it')
  lines.push(cost('videos.update'))
  const before = { ...pick(v.status, STATUS_KEYS), publishAt: v.status?.publishAt ?? null }
  return {
    lines,
    async apply() {
      const again = await getVideo(c, id, 'status')
      if (!same({ ...pick(again.status, STATUS_KEYS), publishAt: again.status?.publishAt ?? null }, before)) throw new Error(STALE(id))
      return c.data('videos.update', 'videos', { method: 'PUT', params: { part: 'status' }, body: { id, status: { ...pick(v.status, STATUS_KEYS), privacyStatus: target } } })
    },
  }
}

/** The start of a viewer's comment for the change shown: one line, 200 characters at most. */
const quote = (t) => {
  const one = String(t ?? '').replace(/\s+/g, ' ').trim()
  return visible(one.length > 200 ? `${one.slice(0, 199)}…` : one)
}

/**
 * A reply under a top-level comment on one of the channel's own videos (ownChannelId). It reads the thread first and
 * shows who and what it answers, then the reply. A reply id (parent.suffix) is refused: YouTube threads replies under
 * the top-level comment only.
 */
export async function planReply(c, commentId, text, { ownChannelId } = {}) {
  const id = String(commentId ?? '')
  if (id.includes('.')) throw new Error(`${id} is a reply; reply under its thread instead, comment ${id.split('.')[0]}`)
  if (!ownChannelId) throw new Error("the channel's own id is not set (OWN_CHANNEL_ID in its channel.env), so the tool cannot check the comment is on this channel's video")
  const t = String(text ?? '').replace(/\r\n/g, '\n').trim()
  if (!t) throw new Error('the reply is empty')
  if ([...t].length > REPLY_MAX) throw new Error(`the reply is ${[...t].length} characters; the limit is ${REPLY_MAX}`)
  noControls('reply', t)
  const d = await c.data('commentThreads.list', 'commentThreads', { params: { part: 'snippet', id, textFormat: 'plainText' } })
  const thread = d.items?.[0]
  if (!thread) throw new Error(`no comment thread ${id}; yt youtube comments <videoId> lists the comment ids`)
  if (thread.snippet?.channelId !== ownChannelId) throw new Error(`comment ${id} is not on this channel's video; replies go only under the channel's own videos`)
  const top = thread.snippet?.topLevelComment?.snippet ?? {}
  const v = await getVideo(c, thread.snippet.videoId, 'snippet')
  return {
    lines: [head(v), `reply to comment ${id} by ${visible(top.authorDisplayName)}:`, `  ${quote(top.textOriginal ?? top.textDisplay)}`, 'reply:', ...t.split('\n').map((l) => `+ ${visible(l)}`), 'it is public as soon as it is sent', cost('comments.insert')],
    apply: () => c.data('comments.insert', 'comments', { method: 'POST', params: { part: 'snippet' }, body: { snippet: { parentId: id, textOriginal: t } } }),
  }
}
