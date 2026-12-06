// A copy of the cut with the memes in. Pure: it reads no files. The caller passes the beats (memeBeats of the
// current cut) for times, the folders for paths, and writes the result.
import { isAbsolute, basename, resolve } from 'node:path'
import { parseTime } from '../../roughcut/lib/timeline.mjs'

const round = (x) => Math.round(x * 1e6) / 1e6
const isPlain = (p) => typeof p === 'string' && p && !isAbsolute(p) && !p.startsWith('~')
// A media value in a motion list is "file:<path>", "dir:<path>" or "frame:<path>@<sec>"; the path is read against the list's folder.
const PREFIXES = ['file:', 'dir:', 'frame:']
function absMedia(v, dir) {
  if (typeof v === 'string') {
    const prefix = PREFIXES.find((p) => v.startsWith(p))
    if (!prefix) return v
    let path = v.slice(prefix.length)
    let tail = ''
    // frame:<path>@<sec>: split at the last @, as the renderer does; a file or folder name keeps any @ it has
    if (prefix === 'frame:') {
      const at = path.lastIndexOf('@')
      if (at >= 0) [path, tail] = [path.slice(0, at), path.slice(at)]
    }
    return isPlain(path) ? `${prefix}${resolve(dir, path)}${tail}` : v
  }
  if (Array.isArray(v)) return v.map((x) => absMedia(x, dir))
  return v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, absMedia(x, dir)])) : v
}
const inCut = (m) => !m.struck && !m.dropped && m.file

/**
 * insertMemes(raw, motion, proposal, { memeDir, videoDir, beats, motionDir }) -> { cut, motion, map }.
 * raw: the cut list. motion: the motion list or null. beats: memeBeats of raw (end and voiceEnd, seconds).
 * videoDir makes relative media paths absolute, motionDir does the same for a relative motion "out".
 * map: meme number -> its time in the new timeline, seconds.
 * The motion copy sits in <output>/memes/, so it names the video folder (video) and makes relative file:, dir:
 * and frame: values in shots and defaults absolute, so it reads the same config, files and render folder.
 * Boundary rule: an sfx cue or a sound's own "at" exactly at the end of beat "after" moves past a clip inserted
 * there; a sound with no "at" stays before it (its time is the line's end, held to the beat's end).
 * Clips become beats after beat "after"; later beat numbers (music from/to, numeric motion beats) and later
 * times (sfx at, sounds) move by what was inserted before them.
 */
export function insertMemes(raw, motion, proposal, { memeDir, videoDir = null, beats, motionDir = videoDir }) {
  const live = (proposal.memes ?? []).filter(inCut)
  const clips = live.filter((m) => m.kind === 'clip')
  const sounds = live.filter((m) => m.kind === 'sound')
  const secOf = (m) => m.durSec ?? m.candidates?.[m.pick]?.durSec ?? 0
  const endOf = (after) => beats[after - 1].end
  // old beat number -> new one: one step per clip placed after an earlier beat
  const renum = (n) => n + clips.filter((m) => m.after < n).length
  // seconds of clips inserted at or before an old timeline time
  const shift = (t) => clips.filter((m) => endOf(m.after) <= t + 1e-9).reduce((a, m) => a + secOf(m), 0)

  const cut = structuredClone(raw)
  const map = {}

  if (videoDir) for (const [k, p] of Object.entries(cut.media ?? {})) if (isPlain(p)) cut.media[k] = resolve(videoDir, p)

  const newBeats = []
  cut.beats.forEach((b, i) => {
    newBeats.push(b)
    let at = endOf(i + 1) + shift(endOf(i + 1) - 1e-6)
    for (const m of clips.filter((c) => c.after === i + 1)) {
      cut.media = { ...(cut.media ?? {}), [`meme-${m.id}`]: resolve(memeDir, m.file) }
      newBeats.push({ label: `meme: ${m.name}`, src: `meme-${m.id}`, in: 0, dur: secOf(m), meme: m.id })
      map[m.n] = round(at)
      at += secOf(m)
    }
  })
  cut.beats = newBeats

  if (Array.isArray(cut.music)) {
    cut.music = cut.music.map((c) => ({ ...c, ...(Number.isInteger(c.from) ? { from: renum(c.from) } : {}), ...(Number.isInteger(c.to) ? { to: renum(c.to) } : {}) }))
  }

  const cues = (Array.isArray(cut.sfx) ? cut.sfx : []).map((c) => ({ ...c, at: round(parseTime(c.at, 'at') + shift(parseTime(c.at, 'at'))) }))
  for (const m of sounds) {
    const b = beats[m.after - 1]
    // a sound with no time sits where its beat's line ends, so only clips before its beat move it
    const old = m.at ?? Math.min(b.voiceEnd ?? b.end, b.end)
    const t = m.at == null ? old + clips.filter((c) => c.after < m.after).reduce((a, c) => a + secOf(c), 0) : old + shift(old)
    map[m.n] = round(t)
    cues.push({ at: round(t), file: basename(m.file), meme: m.id, gain: 0, ...(m.anchor ? { anchor: m.anchor } : {}) })
  }
  if (cues.length) cut.sfx = cues

  let motionOut = null
  if (motion) {
    motionOut = structuredClone(motion)
    motionOut.cut = 'cut.memes.json'
    if (isPlain(motionOut.out) && motionDir) motionOut.out = resolve(motionDir, motionOut.out)
    if (isPlain(motionOut.video) && motionDir) motionOut.video = resolve(motionDir, motionOut.video)
    else if (motionOut.video == null && videoDir) motionOut.video = videoDir
    if (motionDir) {
      if (motionOut.defaults) motionOut.defaults = absMedia(motionOut.defaults, motionDir)
      if (Array.isArray(motionOut.shots)) motionOut.shots = motionOut.shots.map((s) => (s.props ? { ...s, props: absMedia(s.props, motionDir) } : s))
    }
    if (Array.isArray(motionOut.shots)) {
      motionOut.shots = motionOut.shots.map((s) => (Number.isInteger(s.beat) ? { ...s, beat: renum(s.beat) } : s))
    }
  }
  return { cut, motion: motionOut, map }
}
