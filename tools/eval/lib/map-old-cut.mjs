// Field changes between the cut list the episode 1 tools wrote and the one the foundation reads. Each change is a
// plain copy-side edit: a field the foundation never reads is dropped, a renamed value is renamed. No foundation tool
// behaves differently for it. Every change is listed in `mapped`, which goes into the snapshot's notes.md.
// Found by the probe in .superpowers/sdd/plan/task-1-report.md.

const BEAT_FIELDS_DROPPED = ['role', 'takeaway', 'motion']
const TOP_FIELDS_DROPPED = ['targetSec', 'voiceTrack']

/** An old music entry that is really a sound effect: it sits at an offset inside a beat (`at`) instead of under beats. */
const isOldEffect = (cue) => cue && typeof cue === 'object' && 'at' in cue

export function mapOldCut(cut) {
  const mapped = []
  const out = { ...cut }
  for (const k of TOP_FIELDS_DROPPED) {
    if (k in out) { delete out[k]; mapped.push(`dropped the top-level field ${k}`) }
  }
  if (Array.isArray(out.beats)) {
    const counts = new Map()
    let cards = 0
    out.beats = out.beats.map((b) => {
      const nb = { ...b }
      for (const k of BEAT_FIELDS_DROPPED) {
        if (k in nb) { delete nb[k]; counts.set(k, (counts.get(k) ?? 0) + 1) }
      }
      if (nb.type === 'card') { nb.type = 'graphic'; cards++ }
      return nb
    })
    for (const [k, n] of counts) mapped.push(`dropped the beat field ${k} on ${n} beat${n === 1 ? '' : 's'}`)
    if (cards) mapped.push(`renamed the beat type card to graphic on ${cards} beat${cards === 1 ? '' : 's'}`)
  }
  if (Array.isArray(out.music)) {
    const effects = out.music.filter(isOldEffect).length
    let ducks = 0
    out.music = out.music.filter((c) => !isOldEffect(c)).map((c) => {
      if (c && typeof c === 'object' && 'duck' in c) { const { duck, ...rest } = c; ducks++; return { ...rest, underVoice: true } }
      return c
    })
    if (effects) mapped.push(`removed ${effects} old sound-effect cue${effects === 1 ? '' : 's'} from music (they sat inside a beat by offset; the foundation takes effects only in sfx, from its licensed library)`)
    if (ducks) mapped.push(`renamed the music field duck to underVoice: true on ${ducks} cue${ducks === 1 ? '' : 's'} (the old duck level is the foundation's audio.music.duck.depthDb)`)
  }
  return { cut: out, mapped }
}
