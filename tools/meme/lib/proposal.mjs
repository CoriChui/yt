// The meme proposal, <output>/memes/proposal.json: read it, check it, list it for the dry run, apply the
// owner's strike and swap text. Times shown are current-cut timeline times.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { cutStampOf } from '../../roughcut/lib/stamp.mjs'
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs'

export const proposalFile = (config) => join(config.paths.output, 'memes', 'proposal.json')

/** Writes the proposal through a temp file and a rename, creating the folder. */
export function writeProposal(file, proposal) {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp-${process.pid}`
  writeFileSync(tmp, JSON.stringify(proposal, null, 2) + '\n')
  renameSync(tmp, file)
}

/** { proposal, stale }. stale: it was made for another cut (its cutStamp differs). No stamp means not stale. */
export function readProposal(file, { raw, root = null, cutFile = null }) {
  const proposal = JSON.parse(readFileSync(file, 'utf8'))
  const now = cutStampOf({ raw, file: cutFile ?? join(root ?? '.', 'cut.json'), root })
  return { proposal, stale: Boolean(proposal.cutStamp) && proposal.cutStamp !== now }
}

// A meme's length: its own measured length, else its picked candidate's (the same as insert.mjs).
const secOf = (m) => m.durSec ?? m.candidates?.[m.pick]?.durSec ?? 0
const tag = (m) => `meme ${m.n} "${m.name}"`

/** Problems that need the owner or the suggester to act, as messages. beats (memeBeats) adds the cut-end and beat checks. */
export function checkProposal(p, { beats = null } = {}) {
  const out = []
  const ids = new Set()
  const end = beats?.at(-1)?.end
  for (const m of p.memes ?? []) {
    if (m.anchor && m.kind !== 'sound') out.push(`${tag(m)}: only a sound takes an anchor word`)
    if (m.anchor && m.at != null) out.push(`${tag(m)}: it has an anchor word and an "at"; the gap step sets the time, so drop one`)
    if (m.kind === 'clip' && m.at != null) out.push(`${tag(m)}: a clip goes between beats, so it takes no "at"`)
    if (m.kind === 'sound' && m.at != null && end != null && m.at > end) out.push(`${tag(m)}: its time ${fmtTimeline(m.at)} is past the end of the cut (${fmtTimeline(end)})`)
    else if (m.kind === 'sound' && end != null && beats[m.after - 1]) {
      // the same time insertMemes uses: its "at", else where its beat's line ends (held to the beat's end)
      const b = beats[m.after - 1]
      const t = m.at ?? Math.min(b.voiceEnd ?? b.end, b.end)
      const need = Math.max(secOf(m), 0.3)
      if (end - t < need) out.push(`${tag(m)}: it starts at ${fmtTimeline(t)}, ${(end - t).toFixed(1)} s before the end of the cut (${fmtTimeline(end)}), so it would be cut off; move it earlier`)
    }
    if (!(Number.isInteger(m.pick) && m.pick >= 0 && m.pick < (m.candidates?.length ?? 0))) out.push(`${tag(m)}: pick ${m.pick} is not one of its ${m.candidates?.length ?? 0} candidates`)
    if (beats && !beats[m.after - 1]) out.push(`${tag(m)}: there is no beat ${m.after} in the cut`)
    if (ids.has(m.id)) out.push(`${tag(m)}: duplicate id "${m.id}"`)
    ids.add(m.id)
  }
  return out
}

// Where a meme sits on the current cut: a sound at its time (else when its beat's line ends), a clip at its beat's end.
function memeTime(m, b) {
  if (m.kind === 'sound') return m.at ?? b.voiceEnd ?? b.end
  return b.end
}

/** One line per live meme, one `dropped:` line per meme the fetch gave up on, then one line for the length change. */
export function listLines(p, beats) {
  const live = (p.memes ?? []).filter((m) => !m.struck && !m.dropped)
  const gone = (p.memes ?? []).filter((m) => !m.struck && m.dropped)
  const lines = live.map((m) => {
    const b = beats[m.after - 1]
    return `${fmtTimeline(memeTime(m, b))} beat ${b.n} "${b.label}": ${m.name} (${m.kind}), ${m.why ?? ''}`.replace(/, $/, '')
  })
  lines.push(...gone.map((m) => `dropped: ${m.name} (${m.kind}), ${m.dropped.why}`))
  const clips = live.filter((m) => m.kind === 'clip')
  if (!clips.length) return [...lines, 'No clip memes: the cut keeps its length.']
  const sec = clips.reduce((a, m) => a + secOf(m), 0)
  return [...lines, `With the clip memes in, the cut gets ${sec.toFixed(1)} s longer.`]
}

/**
 * Applies the owner's text: "strike 2, 5; swap 3 to runner-up 1". Returns { proposal, problems }: a copy with
 * the valid parts applied. A number that is not a meme, a pick that is not a candidate or text that is not
 * understood becomes a problem. It never throws.
 */
export function applyEdit(p, text) {
  const proposal = structuredClone(p)
  const problems = []
  const find = (n) => proposal.memes.find((m) => m.n === n)
  for (const part of String(text).split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    let m = /^strike\s+(\d+(?:\s*(?:,|and)\s*\d+)*)$/i.exec(part)
    if (m) {
      for (const n of m[1].match(/\d+/g).map(Number)) {
        const meme = find(n)
        if (meme) meme.struck = true
        else problems.push(`strike ${n}: there is no meme ${n}`)
      }
      continue
    }
    m = /^swap\s+(\d+)\s+to\s+(?:runner-up\s+)?(\d+)$/i.exec(part)
    if (m) {
      const [n, pick] = [Number(m[1]), Number(m[2])]
      const meme = find(n)
      if (!meme) problems.push(`swap ${n}: there is no meme ${n}`)
      else if (pick >= meme.candidates.length) problems.push(`swap ${n} to ${pick}: ${tag(meme)} has ${meme.candidates.length} candidates (0 to ${meme.candidates.length - 1})`)
      else meme.pick = pick
      continue
    }
    problems.push(`not understood: "${part}" (use "strike 2, 5" or "swap 3 to 1")`)
  }
  return { proposal, problems }
}
