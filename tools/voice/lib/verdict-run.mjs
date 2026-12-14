// The disk side of the owner's verdicts: where the files are, a beat or a line turned into its text, and the entries a pick adds.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs'
import { saidIn } from './draft.mjs'
import { addVerdict, entryOf, norm, readVerdicts } from './verdicts.mjs'

/** { video, channel }: the verdict file in the video root and the one of its channel. */
export const verdictFiles = (root, config) => ({
  video: join(root, 'voice-verdicts.json'),
  channel: config?.channel?.id ? join(FOUNDATION_ROOT, 'channels', config.channel.id, 'voice-verdicts.json') : null,
})

/** Every entry the video and its channel hold. */
export const allVerdicts = (root, config) => {
  const f = verdictFiles(root, config)
  return readVerdicts(f.video, f.channel)
}

/** The text a beat or a line argument means: the cut's line for a beat label, else its pick, else the argument as the line itself. */
export function textOf(arg, { cut, draft }) {
  const b = cut?.beats?.find((x) => x.label === arg)
  if (b?.voice) return { text: b.voice, beat: b.label }
  const d = draft?.beats?.find((x) => x.label === arg)
  if (d) {
    const t = saidIn(d)
    if (t) return { text: t, beat: d.label }
    throw new Error(`"${arg}" has no line in the cut and no pick`)
  }
  if (/\s/.test(arg.trim())) return { text: arg, beat: null }
  throw new Error(`no beat "${arg}" in the cut or the draft; give a beat label or the line in quotes`)
}

/** Writes an entry to the video file and the channel file. Returns the entry. */
export function record(root, config, fields) {
  const e = entryOf(fields)
  const f = verdictFiles(root, config)
  addVerdict(f.video, e)
  if (f.channel && existsSync(dirname(f.channel))) addVerdict(f.channel, { ...e, scope: 'channel' })
  return e
}

/**
 * What an owner pick on the page adds: the picked line is liked; the line it replaced (an owner pick with other text) is a plain
 * reject. before/after are the drafts around the pick.
 */
export function pickVerdicts(before, after, label) {
  const b = before.beats.find((x) => x.label === label)
  const a = after.beats.find((x) => x.label === label)
  const was = b ? saidIn(b) : null
  const now = a ? saidIn(a) : null
  const out = []
  if (now && a.picked !== undefined && norm(now) !== norm(was)) {
    out.push({ text: now, kind: 'like', words: a.words ?? '', beat: label, source: 'pick' })
    if (was && b.picked !== undefined && !b.night) out.push({ text: was, kind: 'reject', words: 'replaced by another pick', beat: label, source: 'pick' })
  }
  return out
}

export const readText = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '')
