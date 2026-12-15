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

/**
 * lines: Map(label -> [version]); beats: [{ label, facts, picture }]. Returns { lines, flagged, rewritten }: a new Map where each flagged
 * version has its text rewritten (same id and fields), and the counts. A failed call leaves that beat's lines as written.
 */
export async function criticRewrite({ lines, beats, call, criticEffort, rewriteEffort }) {
  const out = new Map()
  let flagged = 0
  let rewritten = 0
  for (const [label, vs] of lines) {
    const b = beats.find((x) => x.label === label) ?? { label }
    let next = vs
    if (vs.length) {
      try {
        const flags = jsonOf(await call({ step: 'critic', effort: criticEffort, system: CRITIC_SYSTEM, user: pack(b, vs) })).flags ?? []
        const why = new Map(flags.filter((f) => f && vs.some((v) => v.id === f.id)).map((f) => [f.id, String(f.why ?? '')]))
        flagged += why.size
        next = await Promise.all(vs.map(async (v) => {
          if (!why.has(v.id)) return v
          try {
            const t = String(await call({ step: 'rewrite', effort: rewriteEffort, system: REWRITE_SYSTEM, user: JSON.stringify({ picture: b.picture || b.note || '', facts: b.facts ?? [], line: v.text, reason: why.get(v.id), maxWords: wordsOf(v.text) }) })).trim().replace(/^["']|["']$/g, '')
            if (!t || wordsOf(t) > wordsOf(v.text) + 2) return v
            rewritten++
            return { ...v, text: t }
          } catch { return v }
        }))
      } catch { next = vs }
    }
    out.set(label, next)
  }
  return { lines: out, flagged, rewritten }
}
