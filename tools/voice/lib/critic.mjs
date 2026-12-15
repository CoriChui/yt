// The "critic then rewrite" writer step of yt voice bakeoff: a strong-effort critic flags only the weak lines of a draft, with a reason each,
// and a low-effort rewriter fixes only those. call({ effort, system, user }) -> text is passed in (mocked in tests).
import { RULES } from './live.mjs'

const wordsOf = (t) => String(t).trim().split(/\s+/).length

// Both prompts carry live.mjs RULES (facts only, the narrator's setup and reactions, the outlier patterns), so the critic judges and the
// rewriter fixes by the same rules the writer used. Direct speech is not banned: a real quote from the record may stay.
const CRITIC_SYSTEM = `You are a strict critic of short voice-over lines for a game video. The writer worked under these rules:\n${RULES}\nFor each line say whether it is weak: unclear at once, not true to the listed facts, says what the picture does not show, flat explanation instead of a plain observation, breaks one of the rules above, or sounds written by a model. A setup or a reaction that fits the facts is not a fault. Flag only the weak ones. Answer with JSON only: {"flags":[{"id":"<id>","why":"<one short reason>"}]}. No flags means {"flags":[]}.`
const REWRITE_SYSTEM = `You rewrite one short voice-over line for a game video under these rules:\n${RULES}\nKeep the facts true, use plain everyday spoken English and short sentences, and keep it no longer than the original. A real quote from the record may stay as it is. Fix only what the reason says. Answer with the new line only.`

const pack = (b, lines) => JSON.stringify({ picture: b.picture || b.note || '', facts: b.facts ?? [], lines: lines.map((l) => ({ id: l.id, text: l.text })) })
const jsonOf = (s) => { try { return JSON.parse(String(s).match(/\{[\s\S]*\}/)?.[0] ?? '{}') } catch { return {} } }

const sourceOf = (b) => b.picture || b.note || ''

/** One critic pass over lines (Map label -> [version]). Returns Map(label -> Map(id -> reason)). A failed call gives that beat no flags. */
export async function critique({ lines, beats, call, effort }) {
  const out = new Map()
  for (const [label, vs] of lines) {
    const b = beats.find((x) => x.label === label) ?? { label }
    const why = new Map()
    if (vs.length) {
      try {
        for (const f of jsonOf(await call({ step: 'critic', effort, system: CRITIC_SYSTEM, user: pack(b, vs) })).flags ?? []) if (f && vs.some((v) => v.id === f.id)) why.set(f.id, String(f.why ?? ''))
      } catch { /* the beat's lines stay as written */ }
    }
    out.set(label, why)
  }
  return out
}

/** Rewrites only the flagged lines (flags: Map(label -> Map(id -> reason))). Returns { lines, rewritten }; a failed call or a too-long rewrite keeps the line. */
export async function rewriteFlagged({ lines, beats, flags, call, effort }) {
  const out = new Map()
  let rewritten = 0
  for (const [label, vs] of lines) {
    const b = beats.find((x) => x.label === label) ?? { label }
    const why = flags.get(label) ?? new Map()
    out.set(label, await Promise.all(vs.map(async (v) => {
      if (!why.has(v.id)) return v
      try {
        const t = String(await call({ step: 'rewrite', effort, system: REWRITE_SYSTEM, user: JSON.stringify({ picture: sourceOf(b), facts: b.facts ?? [], line: v.text, reason: why.get(v.id), maxWords: wordsOf(v.text) }) })).trim().replace(/^["']|["']$/g, '')
        if (!t || wordsOf(t) > wordsOf(v.text) + 2) return v
        rewritten++
        return { ...v, text: t }
      } catch { return v }
    })))
  }
  return { lines: out, rewritten }
}

/**
 * lines: Map(label -> [version]); beats: [{ label, facts, picture }]. Returns { lines, flagged, rewritten }: a new Map where each flagged
 * version has its text rewritten (same id and fields), and the counts. A failed call leaves that beat's lines as written.
 */
export async function criticRewrite({ lines, beats, call, criticEffort, rewriteEffort }) {
  const flags = await critique({ lines, beats, call, effort: criticEffort })
  const flagged = [...flags.values()].reduce((n, m) => n + m.size, 0)
  const r = await rewriteFlagged({ lines, beats, flags, call, effort: rewriteEffort })
  return { lines: r.lines, flagged, rewritten: r.rewritten }
}
