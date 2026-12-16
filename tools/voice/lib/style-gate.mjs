// The checks that hold every voice line to the video's voice style (owner, 2026-12-14: "update yt to always generate lines from
// the style programmatically enforce it"). In lines mode every line an agent writes is made by `yt voice live` in voice.style;
// provenance.mjs says where a version came from. Lint, the flow and the build all read it through this file, so they agree.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ownerLines } from '../../roughcut/lib/voice-source.mjs'
import { draftOffStyle, keptPick, offStyle, ownerBeat, staleLines, styleRuleOf } from './provenance.mjs'

const arr = (v) => (Array.isArray(v) ? v : [])

function json(file) {
  if (!existsSync(file)) return null
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/** Lines mode: a voice mode that has written lines (not free, not none). */
export const linesMode = (config) => !['free', 'none'].includes(config?.voice?.mode)

/** The video's style rule, read from its own video.json; { style: null } when no style is picked or the video is not in lines mode. */
export function ruleIn(root, config) {
  const video = json(join(root, 'video.json')) ?? { voice: config?.voice }
  if (!linesMode(config) || !linesMode(video)) return { style: null, method: 'live' }
  return styleRuleOf(video)
}

/** The fix for beats whose lines are not in style. */
export const restyleCommand = (labels) => `yt voice live --restyle${labels?.length ? ` --beats ${[...new Set(labels)].map((l) => (/[\s,]/.test(l) ? `"${l}"` : l)).join(',')}` : ''}`

/** The versions not in style that are not exempt: the owner's own words, and every version of a beat whose line the owner edited or said. */
export const offStyleVersions = (draft, rule) => {
  const owner = new Set(arr(draft?.beats).filter(ownerBeat).map((d) => d.label))
  return draftOffStyle(draft, rule).filter((x) => !owner.has(x.label))
}

/**
 * Everything not in style in a video folder: { rule, lines, versions }. lines: the cut's lines (picks, else the cut's own words)
 * not in style; versions: the draft's versions not in style. Both empty when no style is picked or the mode is not lines.
 */
export function styleCheck({ root, config, raw, draft, owner = [] }) {
  const rule = ruleIn(root, config)
  if (!rule.style) return { rule, lines: [], versions: [] }
  const beats = arr(raw?.beats).map((b) => ({ label: String(b?.label ?? ''), voice: b?.voice }))
  return { rule, lines: staleLines({ draft, beats, rule, owner }), versions: offStyleVersions(draft, rule) }
}

/**
 * The beats a clone read is about to speak whose line is not in the video's style (owner, 2026-12-15, C339: "yt voice clone
 * apply will refuse an off-style line unless it's your own words"). beats: the numbers being read (a Set), or null for all.
 * Beats not being read are not checked. Returns { rule, off: [{ label, beat, why }] }; off is empty with no style picked.
 */
export function offStyleToRead({ root, config, raw, beats = null }) {
  const draft = json(join(root, 'voice-draft.json'))
  const { rule, lines } = styleCheck({ root, config, raw, draft, owner: ownerLines(root, config) })
  const index = new Map(arr(raw?.beats).map((b, i) => [String(b?.label ?? ''), i + 1]))
  const off = lines.map((l) => ({ label: l.label, beat: index.get(l.label), why: l.why })).filter((l) => !beats || beats.has(l.beat))
  return { rule, off }
}

/** The picks the owner kept though they are off style: [{ label, version, words, date }], for lint to say "kept by the owner". */
export const keptOffStyle = (draft, rule) => {
  if (!rule?.style) return []
  return arr(draft?.beats).flatMap((d) => {
    const k = keptPick(d)
    const v = k && arr(d.versions).find((x) => x.id === k.version)
    return v && !ownerBeat(d) && offStyle(v, rule) ? [{ label: d.label, ...k }] : []
  })
}

/** The cut lines the owner kept though no draft version holds them: [{ label, text, words, date }], for lint to say "kept by the owner". */
export const keptCutLines = (draft, rule) => (rule?.style ? arr(draft?.cutKeeps).filter((k) => k?.label && k?.text) : [])
