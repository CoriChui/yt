// The whole script as one talk: every line in the order it is said, the owner's pick when there is one, else the line the cut
// has. The passes after the picks read it (yt voice pass), and the owner reads it aloud before the booth (yt voice talk).
import { createHash } from 'node:crypto'

import { repeatedOpeners } from '../../core/lib/speech.mjs'
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs'
import { NOW, lineWarnings, saidIn } from './draft.mjs'

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()

/**
 * [{ label, beat, start, text, own, warnings }], in order. own: the owner's own words (an edit, a line they kept, a draft of
 * theirs kept as it is), so a pass touches it last. A beat with no line is left out. beats: sheetBeats. draft: voice-draft.json or null.
 */
export function talkLines(beats, draft, { speech, terms } = {}) {
  const drafted = new Map((draft?.beats ?? []).map((d) => [d.label, d]))
  const lines = beats.filter((b) => !b.ownSound && !b.covered).flatMap((b) => {
    const d = drafted.get(b.label)
    const text = clean((d && saidIn(d)) ?? b.voice)
    if (!text) return []
    const own = !!d && d.picked !== undefined && (d.picked === NOW || d.edited !== undefined || d.none?.exact === true)
    return [{ label: b.label, beat: b.beat, start: b.start, text, own, warnings: lineWarnings(text, { speech, terms, picture: b.picture }) }]
  })
  for (const { i, word } of repeatedOpeners(lines.map((l) => l.text))) lines[i].warnings.push({ id: 'repeat-opener', detail: `opens on "${word}", and so does the line before` })
  return lines
}

/** The talk as a page to read through: the lines first with nothing between them, then what to look at. */
export function talkText(lines) {
  const at = (l) => `${fmtTimeline(l.start)} ${l.label}`
  const flagged = lines.filter((l) => l.warnings.length)
  return [
    '# The whole talk', '', 'Read it aloud from the top. A line you would not say like this is not final.', '',
    ...lines.flatMap((l) => [l.text, '']),
    '## Line by line', '', ...lines.map((l) => `- ${at(l)}${l.own ? ' (the owner\'s own words)' : ''}: ${l.text}`), '',
    ...(flagged.length ? ['## Look at', '', ...flagged.flatMap((l) => l.warnings.map((w) => `- ${at(l)}: ${w.id}: ${w.detail}`)), ''] : []),
  ].join('\n')
}

/** One hash of the lines as they are said. */
export const talkHash = (texts) => createHash('sha256').update(JSON.stringify(texts.map(clean))).digest('hex').slice(0, 16)

/** Why the lines are not read aloud yet, as one line, or null. aloud: voice-aloud.json or null. */
export function aloudProblem(texts, aloud) {
  if (!aloud) return 'nobody has said these lines were read aloud: yt voice talk, then yt voice talk --aloud "<the owner\'s words>"'
  return aloud.hash === talkHash(texts) ? null : 'the lines changed since they were read aloud: read the changed ones again (yt voice talk)'
}
