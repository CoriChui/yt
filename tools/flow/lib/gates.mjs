// The checks other tools make for a video with the flow on: what must be there before the owner's yes to a storyboard, and
// where every voice line came from before a final build. Both say nothing when the flow is off.
import { timelineStarts, fmtTimeline } from '../../roughcut/lib/timeline.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { unsourcedIn } from '../../roughcut/lib/voice-source.mjs'
import { flowOf } from './config.mjs'
import { flowStages } from './stages.mjs'
import { readBaseline, readState } from './state.mjs'

const PASSED = new Set(['done', 'skipped'])

/** { ok, message }: a storyboard is approved with its brief filled and its beats checked against the data. */
export function storyboardInputsGate(root, config) {
  if (!flowOf(config)) return { ok: true, message: null }
  const stages = flowStages({ root, config, state: readState(root), baseline: readBaseline(root) })
  const open = ['brief', 'data'].map((id) => stages.find((s) => s.id === id)).filter((s) => !PASSED.has(s.state))
  if (!open.length) return { ok: true, message: null }
  return { ok: false, message: open.map((s) => `${s.title}: ${s.why}${s.how ? ` (${s.how})` : ''}`).join('; ') }
}

/** { ok, message }: no voice line an agent wrote outside the draft. A final build refuses, any other build only says so. */
export function voiceSourceGate(root, raw, { config, final = false }) {
  if (!flowOf(config)) return { ok: true, message: null }
  // the lines from before the flow count only once the owner has seen them
  const open = unsourcedIn({ root, config, raw, baseline: readState(root).baselineOpen ? [] : readBaseline(root)?.lines })
  if (!open.length) return { ok: true, message: null }
  let starts = []
  try { starts = timelineStarts(readCut(raw, { config })) } catch { /* lint names a cut that does not read */ }
  const where = (u) => (starts[u.beat] ? `${fmtTimeline(starts[u.beat].start)} "${u.label || `beat ${u.beat + 1}`}"` : `beat ${u.beat + 1} "${u.label}"`)
  const n = open.length
  return {
    ok: !final,
    message: `${n} voice line${n > 1 ? 's have' : ' has'} no source: ${open.map((u) => `${where(u)}: "${u.line}"`).join('; ')}. A line is one the owner picked or edited in voice-draft.json, or their own words (docs/how-to/follow-the-flow.md)`,
  }
}
