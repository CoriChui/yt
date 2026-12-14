// yt voice factcheck (docs/how-to/draft-the-voice.md, "The fact check"): every version of every beat in voice-draft.json held
// against that beat's facts in voice-facts.json. One model call lists the claims the facts don't support; the number lint adds
// its own. With fix, each flagged version the owner hasn't picked is rewritten by one model call, the old text goes into its
// note, and the draft is checked again, at most 3 rounds. A picked line and the owner's own draft are never touched.
import { modelCall, jsonIn } from './model-call.mjs'
import { runtimeName } from '../../core/lib/foundation.mjs'
import { numberFindings } from './numberlint.mjs'
import { saidIn } from './draft.mjs'
import { fillerIn } from './spoken.mjs'
import { termDetail, termsIn } from '../../core/lib/speech.mjs'
import { codeContext, metaIn, wordFindings } from './wordlint.mjs'
import { pictureEvidence } from './picture-facts.mjs'

export const MAX_FIX_ROUNDS = 3
export const CHECK_MODEL = `${runtimeName()}-opus-5-5`
export const CHECK_EFFORT = 'high'
export const FIX_EFFORT = 'medium'
const OWN = 'owner'

export const CHECK_SYSTEM = `You check a voice-over against its facts. For each piece, list every claim (an event, number, name, order, cause, comparison, or anything about the narrator) that the facts for that piece's beat don't support. Test the meaning, never the wording: a fact said in other words, rounded, or loosely ("about eleven grand" for 10,870, "a bit later" for a time) is supported, and a game-clock time or an exact figure left out is fine. Never flag a line only because it does not repeat a fact's exact words. A reaction or opinion about what is on screen ("that's smart", "not good") is fine. A guess about why an AI did something is fine only when it is said as a guess. A fact marked as the narrator's own message supports what the narrator says about themselves. Reply with only JSON: {"problems":[{"label":"the beat label","id":"the piece id","text":"the unsupported words, as written","why":"short"}]}. An empty list if none.`

export const FIX_SYSTEM = `You fix flagged problems in one piece of a voice-over. Keep the same spoken, loose style and about the same length. For each problem: rewrite those words so they say only what the facts support, or cut them. Keep the meaning of a supported fact in loose spoken words: never put a fact's exact wording back, and never add a clock time or a figure the line did not say. Big numbers are said rounded with "about" or "like", or left out. Name a thing once in a sentence, then say "it" or "its". Talk about what happens, never about the edit (no slow motion, no slowing it down, no cuts). Don't add new claims. Words you are told to keep stay word for word. Reply with only the fixed piece text.`

/** What a live line over several beats adds to the check prompt. */
export const LIVE_CHECK_EXTRA = ' Also flag a score said more than once a minute, a count of units or turns above five said as a number, and the same event told twice as if new.'

const factLine = (f) => (f.kind === OWN ? `(the narrator's own message) ${f.text}` : f.kind === 'picture' ? `(picture ${f.id}, verify against its frames) ${f.text}` : f.text)

/** What is checked: [{ label, id, text, picked, own }] in draft order. A picked and edited line is checked as edited, too. */
export function piecesOf(draft) {
  const out = []
  for (const d of draft.beats) {
    const pick = d.picked !== undefined
    for (const v of d.versions) {
      const own = v.bank === OWN
      out.push({ label: d.label, id: v.id, text: v.text, picked: pick && v.id === d.picked, beatPicked: pick, own, facts: v.facts ?? [], span: v.span?.length > 1 ? v.span : null })
    }
    if (pick && d.edited !== undefined) out.push({ label: d.label, id: `${d.picked}-edited`, text: saidIn(d), picked: true, beatPicked: true, own: false, span: d.versions.find((v) => v.id === d.picked)?.span?.length > 1 ? d.versions.find((v) => v.id === d.picked).span : null })
  }
  return out
}

/** The check call's user text: the beats' facts, then the pieces grouped by beat. Owner's own drafts are not sent. */
export function checkPrompt(pieces, facts) {
  // a live line over several beats is held to the facts of all of them, under a heading of its own
  const groups = new Map()
  for (const p of pieces) {
    const key = p.span ? `${p.label} (a line over ${p.span.length} beats: ${p.span.join(' | ')})` : p.label
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  const f = Object.fromEntries([...groups].map(([key, ps]) => [key, spanFacts(ps[0].span ?? [ps[0].label], facts).map(factLine)]))
  const body = [...groups].map(([key, ps]) => `## ${key}\n${ps.map((p) => `[${p.id}] ${p.text}`).join('\n')}`).join('\n\n')
  return `Facts per beat:\n${JSON.stringify(f, null, 1)}\n\nVoice-over pieces:\n\n${body}`
}

/** The facts of every beat in a span, in order (a one-beat list for a line of its own beat). */
export const spanFacts = (labels, facts) => labels.flatMap((l) => facts[l] ?? [])

/** What the game-code lint knows from a facts file (beat label -> facts, a mustSay list too) and the video's voice.terms. */
export const codesOf = (facts = {}, terms = []) =>
  codeContext([...Object.entries(facts ?? {}).flatMap(([k, fs]) => (k === 'mustSay' ? (fs ?? []).map((m) => m.say) : k === 'silent' ? [] : Array.isArray(fs) ? fs.map((f) => f.text) : []))], terms)

/**
 * The script's own findings over pieces: the number lint, um and uh, a name twice in a sentence, talk about the edit, a game code
 * (`codes`: codesOf's, optional), and another name for a thing the video's voice.terms names (`terms`, optional). [{ label, id, text, why, by: 'lint', kind }].
 */
export const lintProblems = (pieces, { terms = [], codes = codeContext([], terms) } = {}) =>
  pieces.flatMap((p) => [
    ...numberFindings(p.text).map((n) => ({ label: p.label, id: p.id, text: n.text, why: n.detail, by: 'lint', kind: n.id })),
    ...(fillerIn(p.text) ? [{ label: p.label, id: p.id, text: fillerIn(p.text), why: 'um and uh are never scripted', by: 'lint', kind: 'filler' }] : []),
    ...wordFindings(p.text, { codes }).map((w) => ({ label: p.label, id: p.id, text: w.text, why: w.detail, by: 'lint', kind: w.id })),
    ...termsIn(p.text, terms).map((t) => ({ label: p.label, id: p.id, text: t.said, why: t.project ? termDetail(t) : `"${t.said}" is "${t.say}" in this video: call it that`, by: 'lint', kind: t.project ? 'project-word' : 'term' })),
  ])

/**
 * One check of a draft: { problems: [{ label, id, text, why, by, picked, own, beatPicked }], unmatched: [problem the model named that is not a piece] }.
 * call: async ({ system, user, model, effort }) => text.
 */
export async function checkDraft({ draft, facts, call, model = CHECK_MODEL, effort = CHECK_EFFORT, system = CHECK_SYSTEM, terms = [], root = process.cwd() }) {
  const pieces = piecesOf(draft)
  const sent = pieces.filter((p) => !p.own || spanFacts(p.span ?? [p.label], facts).some((f) => f.kind === 'picture' && p.facts.includes(f.id)))
  // Keep text-only checks batched. Picture pieces get their own images, without flooding one call with the whole cut.
  const visual = sent.filter((p) => spanFacts(p.span ?? [p.label], facts).some((f) => f.kind === 'picture'))
  const plain = sent.filter((p) => !visual.includes(p))
  const batches = [...(plain.length ? [plain] : []), ...visual.map((p) => [p])]
  const replies = []
  for (const batch of batches) {
    const evidence = pictureEvidence(batch.flatMap((p) => spanFacts(p.span ?? [p.label], facts)), root)
    replies.push(jsonIn(await call({ system: system + (evidence.images.length ? ' Inspect the images yourself. A picture description is a claim, not proof. Flag anything the frames do not show, including inferred motion, intent or cause between sampled frames.' : ''), user: checkPrompt(batch, facts) + evidence.note, model, effort, ...(evidence.images.length ? { images: evidence.images } : {}) })))
  }
  const reply = { problems: replies.flatMap((r) => Array.isArray(r.problems) ? r.problems : []) }
  const byId = new Map(sent.map((p) => [`${p.label}\u0000${p.id}`, p]))
  const loose = new Map(sent.map((p) => [p.id, p]))
  const unmatched = []
  const found = []
  for (const x of Array.isArray(reply.problems) ? reply.problems : []) {
    const p = byId.get(`${x?.label}\u0000${x?.id}`) ?? loose.get(x?.id)
    const item = { text: String(x?.text ?? ''), why: String(x?.why ?? ''), by: 'model' }
    if (!p) unmatched.push({ label: x?.label, id: x?.id, ...item })
    else found.push({ label: p.label, id: p.id, ...item })
  }
  found.push(...lintProblems(sent, { terms, codes: codesOf(facts, terms) }))
  const at = new Map(pieces.map((p) => [`${p.label}\u0000${p.id}`, p]))
  const problems = found.map((x) => {
    const p = at.get(`${x.label}\u0000${x.id}`)
    return { ...x, picked: p.picked, own: p.own, beatPicked: p.beatPicked }
  })
  return { problems, unmatched, versions: sent.length }
}

/** Can the fix touch this problem's version: not picked, no pick on its beat, not the owner's own, and a real version (not an edited line). */
const fixable = (p) => !p.picked && !p.beatPicked && !p.own && !p.id.endsWith('-edited')

/** What a fix call is told to keep: the must-say lines of the piece (exact ones word for word). '' when none. */
export const keepText = (keep = []) => (keep.length ? `\n\nKeep these in the piece:\n${keep.map((m) => (m.exact ? `- word for word: "${m.say}"` : `- the point: ${m.say}`)).join('\n')}` : '')

/** The fix call's user text for one version. keep: its must-say lines. */
export const fixPrompt = ({ facts, text, problems, keep = [] }) => `Facts: ${JSON.stringify((facts ?? []).map(factLine))}\n\nPiece: ${text}\n\nProblems:\n${problems.map((p) => `- "${p.text}": ${p.why}`).join('\n')}${keepText(keep)}`

const clean = (t) => t.trim().replace(/^["“]|["”]$/g, '').replace(/[’‘]/g, "'").trim()

/**
 * The whole run. draft is changed in place when fix is on (the caller writes it: onFix is called after each round with it).
 * keep: Map of beat label -> its must-say lines ([{ say, exact }]), told to every fix of a version whose span holds that beat. terms: voice.terms.
 * A fix reply that holds a note or other meta text (metaIn) is thrown out and the old text stays: it is listed in `rejected`.
 * Returns { rounds, first, last, fixed: [{ label, id, was, now }], rejected: [{ label, id, text, why }], left: problems still open, unmatched, versions }.
 */
export async function factcheck({ draft, facts, fix = false, call, today, model = CHECK_MODEL, effort = CHECK_EFFORT, system = CHECK_SYSTEM, onFix = () => {}, keep = new Map(), terms = [], root = process.cwd() }) {
  let res = await checkDraft({ draft, facts, call, model, effort, system, terms, root })
  const first = res.problems
  const fixed = []
  const rejected = []
  let rounds = 0
  while (fix && rounds < MAX_FIX_ROUNDS) {
    const todo = new Map()
    for (const p of res.problems.filter(fixable)) todo.set(`${p.label}\u0000${p.id}`, [...(todo.get(`${p.label}\u0000${p.id}`) ?? []), p])
    if (!todo.size) break
    rounds++
    const jobs = [...todo.values()].map((ps) => async () => {
      const d = draft.beats.find((b) => b.label === ps[0].label)
      const v = d.versions.find((x) => x.id === ps[0].id)
      const fs = spanFacts(v.span ?? [d.label], facts)
      const evidence = pictureEvidence(fs, root)
      const now = clean(await call({ system: FIX_SYSTEM, user: fixPrompt({ facts: fs, text: v.text, problems: ps, keep: (v.span ?? [d.label]).flatMap((l) => keep.get(l) ?? []) }) + evidence.note, model, effort: FIX_EFFORT, ...(evidence.images.length ? { images: evidence.images } : {}) }))
      if (!now || now === v.text) return
      const meta = metaIn(now)
      if (meta) return rejected.push({ label: d.label, id: v.id, text: now, why: `the fix reply holds "${meta}", not only spoken words` })
      const stamp = `Fact check ${today}: was "${v.text}"`
      const first = fixed.find((f) => f.label === d.label && f.id === v.id)
      if (first) first.now = now
      else {
        fixed.push({ label: d.label, id: v.id, was: v.text, now })
        v.note = v.note ? `${v.note} ${stamp}` : stamp
      }
      v.text = now
    })
    for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map((j) => j()))
    onFix(draft)
    res = await checkDraft({ draft, facts, call, model, effort, system, terms, root })
  }
  return { rounds, first, last: res.problems, fixed, rejected, unmatched: res.unmatched, versions: res.versions }
}

/** The report file's text. */
export function reportText(r, { file, today, model, fix }) {
  const line = (p) => `- ${p.label} / ${p.id}: "${p.text}" (${p.why})${p.by === 'lint' ? ' [number lint]' : ''}${p.picked || p.beatPicked ? ' [picked, not touched]' : p.own ? ' [the owner\'s own, not touched]' : ''}`
  const out = [
    `# Fact check of ${file}`,
    '',
    `${today}, ${model}${fix ? `, fix on, ${r.rounds} fix round${r.rounds === 1 ? '' : 's'}` : ', check only'}. ${r.versions} versions checked.`,
    `Problems at the start: ${r.first.length}. Left now: ${r.last.length}.`,
    '',
    `## Left (${r.last.length})`,
    '',
    ...(r.last.length ? r.last.map(line) : ['None.']),
  ]
  if (r.fixed.length) out.push('', `## Rewritten (${r.fixed.length})`, '', ...r.fixed.flatMap((f) => [`- ${f.label} / ${f.id}`, `  was: ${f.was}`, `  now: ${f.now}`]))
  if (r.rejected?.length) out.push('', `## Fix replies thrown out (${r.rejected.length})`, '', 'They held a note or other text that is not spoken words; the old text stays.', '', ...r.rejected.map((x) => `- ${x.label} / ${x.id}: ${x.why}`))
  if (r.unmatched.length) out.push('', `## Named by the model but not in the draft (${r.unmatched.length})`, '', ...r.unmatched.map((p) => `- ${p.label} / ${p.id}: "${p.text}" (${p.why})`))
  return `${out.join('\n')}\n`
}

export { modelCall }
