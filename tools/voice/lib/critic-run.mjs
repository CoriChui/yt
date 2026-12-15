// The critic pass inside yt voice live (owner, 2026-12-15, C375: "use opus critic + terra"). After the run writes its versions, one critic
// pass (video.json voice.critic, e.g. <runtime>:<opus model>@high) reads only the versions this run made, then the flagged ones are rewritten
// by voice.rewriter (e.g. codex:gpt-6.1-terra@low). The rewrite is a new version next to the flagged one while the beat has room (3 at most),
// else it replaces the flagged version. Each touched version carries `critic: { why, ... }`. The owner's own words are never read by it.
import { modelCallFull } from './model-call.mjs'
import { critique, rewriteFlagged } from './critic.mjs'
import { parsePart } from './bakeoff.mjs'
import { nextId } from './writing.mjs'

const MAX_VERSIONS = 3
export const CRITIC_USAGE = 'voice.critic and voice.rewriter are <runtime>:<model>[@effort] or codex:<model>[@effort]'

/** The parts video.json's voice block names, { critic, rewriter } (each { kind, model, effort }), or null when either is missing. Throws on a bad spec. */
export function criticParts(voice) {
  if (!voice?.critic || !voice?.rewriter) return null
  const critic = parsePart(voice.critic, 'high')
  const rewriter = parsePart(voice.rewriter, 'low')
  if (!critic) throw new Error(`voice.critic "${voice.critic}": ${CRITIC_USAGE}`)
  if (!rewriter) throw new Error(`voice.rewriter "${voice.rewriter}": ${CRITIC_USAGE}`)
  return { critic, rewriter }
}

/** A call(o) -> text for one part. ask is modelCallFull, or a mock. */
export function partAsk(part, ask = modelCallFull) {
  return async ({ system, user }) => {
    const r = await ask(part.kind === 'codex' ? { backend: 'codex', codexModel: part.model, codexEffort: part.effort, effort: part.effort, system, user } : { backend: 'default', model: part.model, effort: part.effort, system, user })
    return r.text
  }
}

/**
 * draft: the written voice draft; put: [{ label, id }] the versions this run made; items: the moments (facts, notes); owner(label) -> true for a beat
 * with the owner's own words. Returns { draft, flagged, rewritten, notes }. A failed call leaves a beat as written.
 */
export async function criticPass({ draft, put, items = [], owner = () => false, parts, ask = modelCallFull }) {
  const out = structuredClone(draft)
  const mine = new Map()
  for (const { label, id } of put) {
    const d = out.beats.find((b) => b.label === label)
    const v = d?.versions.find((x) => x.id === id)
    if (!v || v.method === 'owner' || owner(label, d)) continue
    mine.set(label, [...(mine.get(label) ?? []), v])
  }
  const beats = [...mine.keys()].map((label) => { const m = items.find((x) => x.label === label); return { label, facts: m?.facts ?? [], picture: (m?.notes ?? []).join(' | ') } })
  const critic = partAsk(parts.critic, ask)
  const rewrite = partAsk(parts.rewriter, ask)
  const flags = await critique({ lines: mine, beats, effort: parts.critic.effort, call: ({ step: _s, ...o }) => critic(o) })
  const flagged = [...flags.values()].reduce((n, m) => n + m.size, 0)
  const r = await rewriteFlagged({ lines: mine, beats, flags, effort: parts.rewriter.effort, call: ({ step: _s, ...o }) => rewrite(o) })
  let rewritten = 0
  const notes = []
  for (const [label, vs] of mine) {
    const d = out.beats.find((b) => b.label === label)
    const why = flags.get(label) ?? new Map()
    for (const v of vs) {
      if (!why.has(v.id)) continue
      const now = r.lines.get(label).find((x) => x.id === v.id)
      const entry = { why: why.get(v.id) }
      const i = d.versions.findIndex((x) => x.id === v.id)
      if (now.text === v.text) { d.versions[i] = { ...d.versions[i], critic: entry }; notes.push({ label, id: v.id, why: entry.why, action: 'flagged, rewrite failed' }); continue }
      rewritten++
      const used = new Set(d.versions.map((x) => x.id))
      const id = d.versions.length < MAX_VERSIONS ? nextId(/^\d+/.exec(v.id)?.[0] ?? '', used) : null
      if (id) {
        d.versions[i] = { ...d.versions[i], critic: entry }
        d.versions.push({ ...d.versions[i], id, text: now.text, critic: { ...entry, from: v.id } })
        notes.push({ label, id, was: v.id, why: entry.why, action: 'new version' })
      } else {
        d.versions[i] = { ...d.versions[i], text: now.text, critic: { ...entry, was: v.text } }
        notes.push({ label, id: v.id, why: entry.why, action: 'replaced' })
      }
      d.versions.sort((a, b) => a.id.localeCompare(b.id))
    }
  }
  return { draft: out, flagged, rewritten, notes }
}
