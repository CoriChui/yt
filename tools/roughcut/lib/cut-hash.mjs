// A fingerprint of what the viewer sees and hears in a cut. Per beat, in order, the values as the cut list
// reads them (so "in": 4 and "in": "0:04" are the same): the recording's path and the span taken from it
// (a pad that moves the start counts), speed, mute, push-in, graphic or footage, the voice line and where it starts (voiceAt),
// ownSound, a beat with fx its Focus engine (lib/focus.mjs focusEngine), and a run-on line's voiceSpan and voiceContinues (these four only once set; the last two on a placeholder too). A
// placeholder counts with its length and the text its slate draws (scene, label, note, see slate.mjs). A
// beat with a motion shot counts that shot's composition and props, defaults included, and its engine unless it is
// an explicit remotion. A shot with no engine is a HyperFrames shot (motion/lib/engine.mjs), so a list written when the default
// was Remotion reads as changed on those beats and the owner's approval goes stale; an explicit remotion keeps its old fingerprint. The cut's music
// counts once for the whole cut. Labels and notes of footage beats, scene names and formatting are left
// out, so tidying the cut list never makes the owner's storyboard approval stale.
//
// The recording counts by its path only: re-encoding the same file in place does not change the fingerprint.
// It never throws: a cut list with problems still gets a fingerprint (lint names the problems).
import crypto from 'node:crypto'

import { expandHome } from '../../core/lib/project.mjs'
import { shotEngine } from '../../motion/lib/engine.mjs'
import { focusEngine } from './focus.mjs'
import { readMusic } from './music.mjs'
import { shotsByBeat } from './shot-beats.mjs'
import { slateText } from './slate.mjs'
import { beatFrames, rawSpan } from './timeline.mjs'

const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v)
const sha = (v) => crypto.createHash('sha256').update(JSON.stringify(stable(v))).digest('hex')
const mediaPath = (cut, key) => (typeof cut.media?.[key] === 'string' ? expandHome(cut.media[key]) : null)

// a run-on voice line (lib/voice-runs.mjs) moves voice across beats; only once set, so older cuts keep their fingerprint
const runOn = (b) => ({ ...(b?.voiceSpan !== undefined ? { voiceSpan: b.voiceSpan } : {}), ...(b?.voiceContinues === true ? { voiceContinues: true } : {}) })

/** What one beat shows and plays, normalized. motionShot: the shot that draws it, with the list's defaults. */
function seen(cut, b, motionShot) {
  const span = rawSpan(b)
  const engine = motionShot ? shotEngine(motionShot.shot) : null
  const shot = motionShot
    ? {
        composition: motionShot.shot.composition ?? 'Card',
        props: { ...(motionShot.defaults ?? {}), ...(motionShot.shot.props ?? {}) },
        // a shot with no engine is a HyperFrames shot, so its picture changed when the default flipped: only an explicit remotion
        // leaves the engine out, which keeps the fingerprint it had on Remotion
        ...(engine !== 'remotion' ? { engine } : {}),
      }
    : null
  if (b?.placeholder !== undefined) {
    const slate = slateText({ scene: String(b.scene ?? ''), label: String(b.label ?? ''), note: String(b.note ?? '') })
    return { placeholder: span ? span.durSec : String(b.placeholder), slate, shot, ...runOn(b) }
  }
  return {
    src: mediaPath(cut, b?.src) ?? `unknown ${b?.src}`,
    // an unreadable span keeps its raw values, so editing it still counts
    span: span ? [span.inSec, span.durSec] : [b?.in, b?.out, b?.dur, b?.pad].map((v) => (v === undefined ? null : v)),
    speed: typeof b?.speed === 'number' ? b.speed : 1,
    mute: b?.mute === true,
    fx: b?.fx ?? null,
    // the engine that draws a focus render: a beat's approval goes stale when its picture moves to another engine
    ...(b?.fx ? { focusEngine: focusEngine(b.fx) } : {}),
    type: b?.type === 'graphic' ? 'graphic' : 'footage',
    voice: String(b?.voice ?? '').replace(/\s+/g, ' ').trim(),
    // only once set, so cuts made before yt audio retime keep their fingerprint
    ...(b?.voiceAt !== undefined ? { voiceAt: b.voiceAt } : {}),
    ...(b?.ownSound === true ? { ownSound: true } : {}),
    ...runOn(b),
    shot,
  }
}

/** The fingerprint per beat, in order, so a stale approval can name the beats that changed. motion: the parsed motion list. */
export function beatHashes(cut, { motion = null } = {}) {
  const beats = Array.isArray(cut?.beats) ? cut.beats : []
  const byBeat = shotsByBeat(Array.isArray(motion?.shots) ? motion.shots : [], beats, cut?.media)
  return beats.map((b, i) => {
    const s = byBeat.get(i + 1)
    return sha(seen(cut, b, s ? { shot: s, defaults: motion?.defaults?.[s.composition ?? 'Card'] } : null)).slice(0, 16)
  })
}

/**
 * The fingerprint of the music bed, read the way the cut list reads it. fps: the timeline's frame rate when the cut list
 * gives none (config timeline.fps, as readCut uses it); beat lengths for a resolved `in: "continue"` are counted in it.
 */
export function musicHash(cut, { fps: given = null } = {}) {
  const media = Object.fromEntries(Object.keys(cut?.media ?? {}).map((k) => [k, mediaPath(cut, k) ?? '']))
  let music
  try {
    const beats = Array.isArray(cut?.beats) ? cut.beats : []
    const fps = Number.isInteger(cut?.fps) && cut.fps > 0 ? cut.fps : Number.isInteger(given) && given > 0 ? given : 60
    const beatsSec = beats.map(b => { const span = rawSpan(b); return span ? beatFrames(span, fps) / fps : 0 })
    // a dynamic cue (every one but dynamic: false) sounds different when a beat under it is retagged
    const tagsUnder = m => (m.dynamic === false ? [] : beats.flatMap((b, i) => (i + 1 >= m.from && i + 1 <= (m.to ?? m.from) && (b?.peak || b?.shows || b?.ownSound === true) ? [[i + 1, b.peak ?? null, b.shows ?? null, b.ownSound === true]] : [])))
    music = readMusic(cut?.music, media, beats.length, [], { beatsSec }).map(({ underVoice, ...m }) => ({ ...m, ...(underVoice ? { underVoice } : {}), src: media[m.src] || m.src, ...(tagsUnder(m).length ? { tags: tagsUnder(m) } : {}) }))
  } catch {
    music = cut?.music ?? null
  }
  return sha(music ?? []).slice(0, 16)
}

export function cutHash(cut, { motion = null, fps = null } = {}) {
  return sha([beatHashes(cut, { motion }), musicHash(cut, { fps })])
}
