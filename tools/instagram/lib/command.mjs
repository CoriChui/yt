// yt instagram post: every check, the plan, the owner's yes, the send, the record. Nothing is sent before the checks pass;
// --dry-run stops after the plan. Everything outside (client, probe, confirm, clock) is injected for the tests.
import fs from 'node:fs'
import path from 'node:path'

import { confirm } from '../../youtube/lib/confirm.mjs'
import { check, moovFirst, probe as ffprobe } from './media.mjs'
import { checkCaption, containerForm, publishingLimit, sendReel } from './post.mjs'
import { accountId } from './reads.mjs'
import { readRecord, recordFolder, shortIsSynthetic, writeRecord } from './record.mjs'

export const NO_TTY = 'this posts to the live Instagram account, so it asks for a typed yes on a terminal, and there is none here: add --yes to post without asking, or --dry-run to see the plan without sending'
export const AI_NOTE = 'AI info: sent is_ai_generated=true. Open the Reel in the Instagram app and check that the "AI info" label shows; if it does not, set it there (... > Manage > AI label).'

/**
 * opts: { captionFile, coverAt, shareToFeed, videoUrl, aiGenerated (true/false/undefined = from the Short's cut), dryRun, yes, again }.
 * output: the video's output folder, or null outside a video folder.
 */
export async function postCommand({
  client, file, opts, output = null, probe = ffprobe, moov = moovFirst, ask = confirm, isTTY = process.stdin.isTTY,
  send = sendReel, log = console.log, now = () => new Date(), sleep, poll,
}) {
  if (!file) throw new Error('post needs the video file')
  if (!fs.existsSync(file)) throw new Error(`no file ${path.resolve(file)}`)
  if (!opts.captionFile) throw new Error('post needs --caption-file <text file>')
  if (!fs.existsSync(opts.captionFile)) throw new Error(`no caption file ${path.resolve(opts.captionFile)}`)
  if (opts.videoUrl && !/^https:\/\/[^\s]+$/.test(opts.videoUrl)) throw new Error('--video-url must be an https address')
  const caption = fs.readFileSync(opts.captionFile, 'utf8').replace(/\s+$/, '')
  const c = checkCaption(caption)
  const info = probe(file)
  const m = check(info, { moovAtFront: moov(file) })
  const problems = [...c.errors, ...m.errors]
  const warnings = [...c.warnings, ...m.warnings]
  if (opts.coverAt !== undefined && (!Number.isFinite(opts.coverAt) || opts.coverAt < 0 || opts.coverAt >= info.sec)) problems.push(`--cover-at ${opts.coverAt} is outside the video (0 to ${info.sec.toFixed(1)} s)`)
  warnings.forEach((w) => log(`warning: ${w}`))
  if (problems.length) throw new Error(`the file or caption would not post:\n${problems.map((p) => `  - ${p}`).join('\n')}`)

  const where = output ? recordFolder(output, file) : { dir: path.dirname(path.resolve(file)), short: null, record: `${path.resolve(file).replace(/\.[^.]+$/, '')}.instagram.json` }
  const earlier = readRecord(where.record)
  if (earlier?.mediaId && !opts.again) throw new Error(`${path.basename(where.record)} says this was posted already (${earlier.permalink ?? earlier.mediaId}); add --again to post it a second time`)
  const synthetic = opts.aiGenerated ?? (where.short ? shortIsSynthetic(where.dir) : false)
  const form = containerForm({ caption, shareToFeed: opts.shareToFeed, coverAtSec: opts.coverAt, aiGenerated: synthetic, videoUrl: opts.videoUrl })

  let who = null
  let limit = null
  try {
    who = await accountId(client)
    limit = await publishingLimit(client, who.id)
  } catch (e) {
    if (!opts.dryRun) throw e
    log(`warning: could not check the account and the publishing limit (${e.message})`)
  }
  if (limit && limit.used >= limit.total) throw new Error(`the publishing limit is used up: ${limit.used} of ${limit.total} posts in ${limit.seconds / 3600} hours`)

  const mb = (info.bytes / 1048576).toFixed(1)
  log(`post ${path.basename(file)} as a Reel${who ? ` on @${who.username}` : ''}`)
  log(`  video: ${info.video.width}x${info.video.height}, ${info.video.fps.toFixed(0)} fps, ${info.sec.toFixed(1)} s, ${mb} MB (${info.video.codec}${info.audio ? `/${info.audio.codec}` : ', no audio'}); checks passed`)
  log(`  caption: ${[...caption].length} characters, from ${path.basename(opts.captionFile)}`)
  log(`  also on the main feed: ${form.share_to_feed}${form.thumb_offset ? `; cover at ${(Number(form.thumb_offset) / 1000).toFixed(2)} s` : '; cover: first frame'}${synthetic ? '; AI info: on' : ''}`)
  log(`  upload: ${opts.videoUrl ? `Instagram fetches ${opts.videoUrl}` : 'the file goes to rupload.facebook.com (resumable upload)'}`)
  if (limit) log(`  publishing limit: ${limit.used} of ${limit.total} used in the last ${limit.seconds / 3600} hours`)
  if (opts.dryRun) {
    log('dry run: nothing was sent')
    return { sent: false }
  }
  if (!opts.yes) {
    if (!isTTY) throw new Error(`${NO_TTY}. Nothing was posted.`)
    if (!(await ask({ question: `Post this Reel to Instagram @${who.username}? [y/N] ` }))) {
      log('not posted')
      return { sent: false }
    }
  }
  const r = await send({ client, igId: who.id, form, bytes: opts.videoUrl ? null : fs.readFileSync(file), videoUrl: opts.videoUrl, log: (l) => log(`  ${l}`), poll, ...(sleep ? { sleep } : {}) })
  const record = {
    at: now().toISOString(), file: path.resolve(file), account: who.username, accountId: who.id, mediaId: r.mediaId, containerId: r.containerId,
    permalink: r.permalink, postedAt: r.postedAt, captionChars: [...caption].length, shareToFeed: form.share_to_feed === 'true', aiGenerated: synthetic,
    upload: opts.videoUrl ? 'video_url' : 'resumable',
  }
  writeRecord(where.record, record)
  log(`posted: ${r.permalink ?? r.mediaId}`)
  log(`wrote ${where.record}`)
  if (synthetic) log(AI_NOTE)
  return { sent: true, record }
}
