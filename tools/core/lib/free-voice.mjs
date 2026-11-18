// Free-take mode (video.json voice.mode "free") for the checks. In this mode the owner talks over the finished picture and the
// take is only trimmed (tools/voice/free.mjs), so cut.json has no written lines except the planned first one. The trimmed
// transcript is the voice: voice-free.map.json says which picture second each phrase was said at, and a beat takes the phrases
// that began inside it. Story and hook checks read that and only warn. Why: channels/agent-devlog/voice.md.
import fs from 'node:fs'
import path from 'node:path'

export const isFree = (config) => config?.voice?.mode === 'free'

/** The map `yt voice free build` wrote, or null when there is none (or it cannot be read). */
export function readFreeMap(config) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(config.paths.output, 'audio', 'voice-free.map.json'), 'utf8'))
    return Array.isArray(m?.phrases) ? m : null
  } catch {
    return null
  }
}

/** A copy of the cut list whose beats carry the phrases that began inside them as their voice. starts: [{ start, end }] per beat. */
export function voiceFromPhrases(raw, starts, map) {
  const beats = (raw.beats ?? []).map((b, i) => {
    const s = starts[i]
    const said = s ? map.phrases.filter((p) => p.pictureStart >= s.start - 1e-6 && p.pictureStart < s.end - 1e-6).map((p) => p.text).join(' ') : ''
    const { voice, ...rest } = b
    return said ? { ...rest, voice: said } : rest
  })
  return { ...raw, beats }
}

/** The trimmed voice that begins before sec seconds of the voice, as one text. */
export const freeOpening = (map, sec) => map.phrases.filter((p) => p.voiceStart < sec).map((p) => p.text).join(' ')

/** A story result with every error shown as a warning: in free mode the voice is the owner's, and a check only prompts a look. */
export function warnOnly(result) {
  return { ...result, findings: result.findings.map((f) => (f.level === 'error' ? { ...f, level: 'warn', detail: `${f.detail} (shown as a warning: free take)` } : f)) }
}
