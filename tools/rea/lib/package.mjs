// The text files of the package: timeline.md, VIDEO.md, reader-brief.md.
// The layered package (a card, then a map, then the detail) follows rea-video (Apache-2.0, github.com/JuneYaooo/rea-video,
// rea_video/videomd.py). No code is copied.
import { mmss } from './sheets.mjs'

const r1 = (n) => Math.round(n * 10) / 10

/**
 * video/timeline.md: one line per shot with its start, length, the words said inside it and the hints that touch it.
 * shots: [{ start, len }]; lines: [{ at, text }]; hints: [{ id, kind, start, end }].
 */
export function timelineMd(shots, lines, hints, { name }) {
  const out = [`# Timeline of ${name}`, '', 'One line per shot: shot number, start, length, then what is said in it and the hints that touch it (h:id). Transcript lines carry their time as t:<sec>.', '']
  shots.forEach((s, i) => {
    const end = s.start + s.len
    const last = i === shots.length - 1
    const said = lines.filter((l) => l.at >= s.start && (l.at < end || (last && l.at <= end))).map((l) => `t:${l.at} "${l.text}"`)
    const marks = hints.filter((h) => h.start < end && h.end > s.start).map((h) => `h:${h.id} ${h.kind}`)
    out.push(`${String(i + 1).padStart(3, '0')} ${mmss(s.start)}.${Math.floor((s.start % 1) * 10)} ${r1(s.len)} s${marks.length ? `  [${marks.join(', ')}]` : ''}${said.length ? `  ${said.join(' ')}` : ''}`)
  })
  return out.join('\n') + '\n'
}

/** The card as the front matter of VIDEO.md. */
export function cardFront(card) {
  const v = (x) => (typeof x === 'string' ? JSON.stringify(x) : String(x))
  return ['---', ...Object.entries(card).map(([k, x]) => `${k}: ${v(x)}`), '---'].join('\n')
}

/** VIDEO.md: the card, then a map of the files in the order to read them. */
export function videoMd(card, { sheets, hints }) {
  return [
    cardFront(card),
    '',
    `# ${card.title}`,
    '',
    `Source: ${card.source}. ${mmss(card.durationSec)} long, ${card.cuts} cuts, median shot ${card.medianShotSec} s.`,
    '',
    'Read in this order. Story first, craft second.',
    '',
    '1. reader-brief.md: what you do and the rules beats.json must follow.',
    `2. video/timeline.md: every shot with the words said in it${card.hasTranscript ? '' : ' (this video has no transcript, so only the picture and the hints guide you)'}.`,
    `3. sheets/overview-NN.jpg (${sheets} sheets, sheets/sheets.json lists each tile's time): the picture; the time is printed on each tile.`,
    `4. hints.json (${hints} hints): loud bursts, silences and long holds. They point at places to look. They are not beats.`,
    '5. transcript.json: the timed lines behind the timeline.',
    `6. beats.json: ${card.hasBeats ? 'written by the reader' : 'yours to write'}.`,
    `7. video/story.md: ${card.hasStory ? 'made by yt rea check from beats.json' : 'appears after yt rea check passes'}.`,
    `8. craft/: ${card.hasCraft ? 'rea-video output (captions, sound split, music tempo, voice delivery)' : 'not made (optional, yt rea craft)'}.`,
    '',
  ].join('\n')
}

/** reader-brief.md: the job of the reader agent. */
export function readerBrief({ name, durationSec, firstBeatBySec }) {
  return `# Reader brief: ${name}

You reverse-engineer this video into its story. Look at the pictures. Do not guess from the transcript alone.

## Read

1. VIDEO.md (the card and the map).
2. video/timeline.md, top to bottom.
3. Every sheet in sheets/ (open the jpg). The time is printed on each tile, with its number.
4. hints.json. A hint is a place worth looking at: a loud burst (laughter, applause, a shout), a silence, a hold.

## Write beats.json

A JSON array in this folder. One object per beat, in time order:

    { "start": 0, "end": 12.5, "role": "hook", "what": "plain sentence of what happens", "evidence": ["t:3.2", "s:01-02"] }

Roles (pick one per beat): hook, context, info, proof, turn, payoff, cta, mood.
- hook: the opening promise or question. context: setup the viewer needs. info: a fact or step. proof: shown evidence, a demo, a result.
- turn: the story changes direction or raises its stakes. payoff: the promise is paid. cta: asks the viewer to do something. mood: a laugh, a breather, an aside.

Rules (yt rea check enforces them):
- start is before end, both inside the video (0 to ${Math.round(durationSec)} s).
- Beats are in order. A beat may overlap the one before by at most 1 s.
- The first beat starts before ${firstBeatBySec} s.
- Every beat has at least one evidence ref that exists: t:<sec> is a transcript line time from the timeline, s:<sheet>-<tile> is a sheet tile (s:01-07), h:<id> is a hint.
- "what" says what happens in plain words. No beat without evidence.

## Then

Run: yt rea check <this folder>. Fix what it lists until it passes. It then writes video/story.md.
`
}
