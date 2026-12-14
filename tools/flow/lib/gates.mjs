// The checks other tools make for a video with the flow on: what must be there before the owner's yes to a storyboard, and
// where every voice line came from before a final build. Both say nothing when the flow is off.
import { timelineStarts, fmtTimeline } from '../../roughcut/lib/timeline.mjs'
import { readCut } from '../../roughcut/lib/cut.mjs'
import { ownerLines, unsourcedIn } from '../../roughcut/lib/voice-source.mjs'
import { restyleCommand, styleCheck } from '../../voice/lib/style-gate.mjs'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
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

/** { ok, message }: no voice line an agent wrote outside the draft. A final build refuses, any other build only says so. Night picks pass, with a note naming how many. */
export function voiceSourceGate(root, raw, { config, final = false }) {
  if (!flowOf(config)) return { ok: true, message: null }
  // the lines from before the flow count only once the owner has seen them
  const baseline = readState(root).baselineOpen ? [] : readBaseline(root)?.lines
  // a night pick (an overnight build's top-scored line under the owner's standing words) is a source; it is named every time
  const open = unsourcedIn({ root, config, raw, baseline, night: true })
  const night = unsourcedIn({ root, config, raw, baseline }).length - open.length
  const nightNote = night ? `${night} voice line${night > 1 ? 's are night picks' : ' is a night pick'}, not the owner's pick: they can swap any of them with yt voice pick` : null
  if (!open.length) return { ok: true, message: nightNote }
  let starts = []
  try { starts = timelineStarts(readCut(raw, { config })) } catch { /* lint names a cut that does not read */ }
  const where = (u) => (starts[u.beat] ? `${fmtTimeline(starts[u.beat].start)} "${u.label || `beat ${u.beat + 1}`}"` : `beat ${u.beat + 1} "${u.label}"`)
  const n = open.length
  return {
    ok: !final,
    message: `${n} voice line${n > 1 ? 's have' : ' has'} no source: ${open.map((u) => `${where(u)}: "${u.line}"`).join('; ')}. A line is one the owner picked or edited in voice-draft.json, their own words, or an overnight build's night pick (docs/how-to/follow-the-flow.md)${nightNote ? `. ${nightNote}` : ''}`,
  }
}

/**
 * { ok, message }: every line in the cut is in the video's voice style, made by yt voice live (owner, 2026-12-14: "update yt to
 * always generate lines from the style programmatically enforce it"). Lines mode with a picked style only; the owner's own words
 * pass. A final build refuses, any other build only says so.
 */
export function voiceStyleGate(root, raw, { config, final = false }) {
  const f = join(root, 'voice-draft.json')
  const draft = existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null
  const { rule, lines } = styleCheck({ root, config, raw, draft, owner: ownerLines(root, config) })
  if (!lines.length) return { ok: true, message: null }
  let starts = []
  try { starts = timelineStarts(readCut(raw, { config })) } catch { /* lint names a cut that does not read */ }
  const index = new Map((raw?.beats ?? []).map((b, i) => [String(b?.label ?? ''), i]))
  const where = (l) => (starts[index.get(l.label)] ? `${fmtTimeline(starts[index.get(l.label)].start)} "${l.label}"` : `"${l.label}"`)
  const n = lines.length
  return {
    ok: !final,
    message: `${n} voice line${n > 1 ? 's are' : ' is'} not in the style "${rule.style}": ${lines.map((l) => `${where(l)}: ${l.why}`).join('; ')}. Fix: ${restyleCommand(lines.map((l) => l.label))}`,
  }
}
