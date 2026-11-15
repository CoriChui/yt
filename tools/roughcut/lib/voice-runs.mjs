// Voice lines that run on across beats, as the editor marks them in the cut list (yt never guesses them):
//   voiceSpan: n on a beat with a voice line: the line's time runs on through the next n beats. Those beats are the line's
//     group; none of them has a voice line of its own or is ownSound (the line never talks over the artifact's own sound).
//   voiceContinues: true on a beat with a voice line: its line goes on with the sentence of the voiced beat right before it
//     (that beat, or the last beat of its group). The two are read as one sentence.
// A reading is a voiced beat, then every voiced beat that continues it, with their groups. Without the two fields every
// voiced beat is a reading of one beat, the way yt has always timed it. Every voice tool reads groups and readings from here.

const hasVoice = (b) => String(b?.voice ?? '').trim() !== ''
const goodSpan = (v) => Number.isInteger(v) && v >= 1 && v <= 8
const name = (beats, j) => `beat ${j + 1}${beats[j]?.label ? ` "${beats[j].label}"` : ''}`

/**
 * Per beat index (-1 for none): owner (the voiced beat whose group holds the beat), groupEnd (on a voiced beat: the last
 * beat of its group), continues / continuedBy (the pair links between voiced beats), reading (the first voiced beat of the
 * reading that holds the beat), readingEnd (on a reading's first beat: its last beat). any: some beat uses a field.
 * Never throws: values readCut would refuse are left out.
 */
export function voiceRuns(beats) {
  const list = Array.isArray(beats) ? beats : []
  const n = list.length
  const none = () => new Array(n).fill(-1)
  const owner = none()
  const groupEnd = none()
  const continues = none()
  const continuedBy = none()
  const reading = none()
  const readingEnd = none()
  let any = false
  for (let i = 0; i < n; i++) {
    const b = list[i]
    if (!hasVoice(b)) continue
    let end = i
    if (goodSpan(b.voiceSpan)) {
      any = true
      for (let j = i + 1; j <= Math.min(n - 1, i + b.voiceSpan) && !hasVoice(list[j]) && list[j]?.ownSound !== true; j++) end = j
    }
    groupEnd[i] = end
    for (let j = i; j <= end; j++) owner[j] = i
    const before = i > 0 ? owner[i - 1] : -1
    if (b.voiceContinues === true && before >= 0) {
      any = true
      continues[i] = before
      continuedBy[before] = i
    }
    const head = continues[i] >= 0 ? reading[continues[i]] : i
    for (let j = i; j <= end; j++) reading[j] = head
    readingEnd[head] = end
    i = end
  }
  return { owner, groupEnd, continues, continuedBy, reading, readingEnd, any }
}

/** True when reading h (its first voiced beat) covers more than one beat. */
export const isRunOn = (runs, h) => h >= 0 && runs.readingEnd[h] > h

/** What is wrong with the two fields, per beat: [{ i, message }], for readCut. */
export function voiceRunProblems(beats) {
  const list = Array.isArray(beats) ? beats : []
  const out = []
  list.forEach((b, i) => {
    if (b?.voiceSpan !== undefined) {
      if (!goodSpan(b.voiceSpan)) out.push({ i, message: `voiceSpan must be a whole number from 1 to 8 (the beats after this one that the line runs on over), got ${JSON.stringify(b.voiceSpan)}` })
      else if (!hasVoice(b)) out.push({ i, message: 'voiceSpan needs a voice line on the same beat' })
      else if (i + b.voiceSpan >= list.length) out.push({ i, message: `voiceSpan ${b.voiceSpan} runs past the last beat` })
      else {
        for (let j = i + 1; j <= i + b.voiceSpan; j++) {
          if (hasVoice(list[j])) out.push({ i, message: `voiceSpan ${b.voiceSpan} runs over ${name(list, j)}, which has a voice line of its own` })
          else if (list[j]?.ownSound === true) out.push({ i, message: `voiceSpan ${b.voiceSpan} runs over ${name(list, j)}, which is ownSound (a line never talks over the artifact's own sound)` })
        }
      }
    }
    if (b?.voiceContinues !== undefined) {
      if (typeof b.voiceContinues !== 'boolean') out.push({ i, message: 'voiceContinues must be true or false' })
      else if (b.voiceContinues) {
        if (!hasVoice(b)) out.push({ i, message: 'voiceContinues needs a voice line on the same beat' })
        else if (i === 0) out.push({ i, message: 'voiceContinues: there is no beat before it to continue' })
        else if (voiceRuns(list.slice(0, i)).owner[i - 1] < 0) out.push({ i, message: `voiceContinues: ${name(list, i - 1)} right before it has no voice line (and is not in a voiced beat's voiceSpan)` })
      }
    }
  })
  return out
}
