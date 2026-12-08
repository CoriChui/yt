// The format and voice style of the video folder a command runs in.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ChannelError, channelId } from '../../core/lib/channel.mjs'
import { resolveProjectRoot } from '../../core/lib/project.mjs'

/** { format, voiceStyle } of the video folder, with a note for anything that cannot be read. A known root skips the lookup. */
export function videoContext(bank, notes, { root: known } = {}) {
  let root = known
  if (!root) {
    try {
      root = resolveProjectRoot({ cwd: process.cwd(), env: process.env })
    } catch (e) {
      notes.push(e.message)
      return {}
    }
  }
  if (!root) return {}
  let video
  try {
    video = JSON.parse(readFileSync(join(root, 'video.json'), 'utf8'))
  } catch (e) {
    notes.push(`video.json cannot be read (${e.message}), so no format filter`)
    return {}
  }
  const voiceStyle = video?.voice?.style || undefined
  let channel
  try {
    channel = channelId(video)
  } catch (e) {
    if (!(e instanceof ChannelError)) throw e
    notes.push(`${e.message}, so no format filter`)
    return { voiceStyle }
  }
  const format = bank.steps?.formats?.[channel]
  if (!format) notes.push(`channel "${channel}" has no format in rules/steps.json, so no format filter`)
  return { format, voiceStyle }
}
