// Reads the clips of a built timeline (the FCPXML yt cut timeline writes): the spine items, in seconds on the timeline,
// rounded to the cut's frame rate. Connected clips (voice, music, cues) are not read; the golden run compares the picture track.
import { readFileSync } from 'node:fs'

const unescapeXml = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** "120/60s" or "2s" or "0s" -> seconds, or null. */
function rational(v) {
  const m = /^(-?\d+)(?:\/(\d+))?s$/.exec(v ?? '')
  return m ? Number(m[1]) / Number(m[2] ?? 1) : null
}

/** The timeline frame rate from the first format (frameDuration="1/60s"), or 60 when none is readable. */
export function fpsOf(text) {
  const m = /<format\b[^>]*\bframeDuration="(\d+)\/(\d+)s"/.exec(text)
  return m ? Math.round(Number(m[2]) / Number(m[1])) : 60
}

/** { fps, clips: [{ name, offset, start, duration }] } from the FCPXML text. */
export function parseTimeline(text) {
  const fps = fpsOf(text)
  const snap = (sec) => Number((Math.round(sec * fps) / fps).toFixed(4))
  const clips = []
  const stack = []
  for (const m of text.matchAll(/<(\/?)([A-Za-z][\w-]*)([^>]*?)(\/?)>/g)) {
    const [, closing, tag, attrs, selfClosing] = m
    if (closing) {
      stack.pop()
      continue
    }
    if ((tag === 'asset-clip' || tag === 'gap' || tag === 'clip') && stack.at(-1) === 'spine') {
      const get = (k) => new RegExp(`\\b${k}="([^"]*)"`).exec(attrs)?.[1]
      clips.push({ name: unescapeXml(get('name') ?? ''), offset: snap(rational(get('offset')) ?? 0), start: snap(rational(get('start')) ?? 0), duration: snap(rational(get('duration')) ?? 0) })
    }
    if (!selfClosing) stack.push(tag)
  }
  return { fps, clips }
}

/** [{ name, offset, start, duration }] in seconds, rounded to the cut's frame rate. */
export const timelineClips = (file) => parseTimeline(readFileSync(file, 'utf8')).clips
