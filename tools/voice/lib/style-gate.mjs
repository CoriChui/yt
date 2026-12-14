// The checks that hold every voice line to the video's voice style (owner, 2026-12-14: "update yt to always generate lines from
// the style programmatically enforce it"). In lines mode every line an agent writes is made by `yt voice live` in voice.style;
// provenance.mjs says where a version came from. Lint, the flow and the build all read it through this file, so they agree.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { draftOffStyle, ownerBeat, staleLines, styleRuleOf } from './provenance.mjs'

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
