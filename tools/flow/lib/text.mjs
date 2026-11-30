// The words the flow prints, each with a hard length limit: the stage list at session start, the line on a prompt, and what
// sends a session on.
import { nextStep } from './stages.mjs'

export const SESSION_MAX = 1500
export const PROMPT_MAX = 200
export const STOP_MAX = 600

export const clip = (t, n) => (t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`)

const DONE = new Set(['done', 'skipped'])
const names = (stages) => stages.map((s) => s.title).join(', ')

/** What to do about a stage, in one sentence. */
export const stepText = (s) => `${s.title}: ${s.why}.${s.how ? ` ${s.by === 'owner' ? 'Then' : 'Do'}: ${s.how}.` : ''}`

/** The stage list. opts: { baseline, paused, over, boundary } */
export function flowText(stages, { baseline = null, paused = null, over = null, boundary = null, max = SESSION_MAX } = {}) {
  const next = nextStep(stages)
  const open = stages.filter((s) => !DONE.has(s.state))
  const out = []
  if (!next) out.push('Flow: nothing is left.')
  else if (next.by === 'owner') out.push(`Flow: waits for the owner. ${stepText(next)}`)
  else out.push(`Flow: next is ${stepText(next)} yt flow start ${next.id} before it, yt flow end ${next.id} after it.`)
  if (boundary) out.push(`Phase boundary: ${boundary.title} is done. Write the handoff and stop, so the owner can clear the session.`)
  if (over) out.push(over)
  if (paused?.why === 'baseline') {
    const taken = Object.keys({ ...baseline?.accepted, ...baseline?.settled })
    const bits = [
      baseline?.skipped?.length ? `skipped: ${baseline.skipped.join(', ')}` : '',
      taken.length ? `taken as they are: ${taken.join(', ')}` : '',
      baseline?.lines?.length ? `voice lines with no source, left alone: ${baseline.lines.length}` : '',
    ].filter(Boolean)
    out.push(`Paused: show the owner flow/baseline.json first (${bits.join('; ')}). On their yes: yt flow resume "<their words>".`)
  } else if (paused) out.push(`Paused by the owner${paused.words ? `: "${clip(paused.words, 120)}"` : ''}. On their word: yt flow resume.`)
  const done = stages.filter((s) => s.state === 'done')
  const skipped = stages.filter((s) => s.state === 'skipped')
  if (done.length) out.push(`done: ${names(done)}`)
  if (skipped.length) out.push(`skipped: ${names(skipped)}`)
  for (const s of open) if (s !== next) out.push(clip(`- ${s.title} ${s.state}${s.by === 'owner' && s.state !== 'owner' ? ' (owner)' : ''}: ${s.why}`, 160))
  return clip(out.join('\n'), max)
}

/** { id: state } of every stage, what promptLine compares. */
export const snapshot = (stages) => Object.fromEntries(stages.map((s) => [s.id, s.state]))

/** One line when a stage changed since the snapshot, else null. No snapshot: nothing to compare, null. */
export function promptLine(before, stages) {
  if (!before) return null
  const changed = stages.filter((s) => before[s.id] !== undefined && before[s.id] !== s.state)
  if (!changed.length) return null
  const next = nextStep(stages)
  const said = changed.slice(0, 3).map((s) => `${s.title} ${s.state}`).join(', ') + (changed.length > 3 ? ` and ${changed.length - 3} more` : '')
  return clip(`yt flow: ${said}. ${next ? `Next (${next.by}): ${next.title}, ${next.why}.` : 'Nothing is left.'}`, PROMPT_MAX)
}

/** What a session is sent on with. */
export const stopReason = (stage) =>
  clip(`yt flow: the next step is the ${stage.title} stage (${stage.state}): ${stage.why}. ${stage.how ? `Do: ${stage.how}. ` : ''}Run yt flow start ${stage.id} first and yt flow end ${stage.id} after. If it cannot be done, yt flow end ${stage.id} --failed "<why>" and tell the owner. If the owner should be asked first, ask them.`, STOP_MAX)
