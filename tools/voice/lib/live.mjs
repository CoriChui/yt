// The live method of drafting the voice (docs/how-to/draft-the-voice.md, "Lines mode: the live method"): the default way to write
// the lines. The cut is walked in order and cut into moments of about 10 s. One call per moment writes what a narrator would say
// watching it live, knowing only what came before; one call roughens the whole talk into an off-the-cuff transcript with word
// targets measured from real talk; the fact check holds every line to its facts; a cold reader (a first-time viewer) lists what
// would confuse or lose them; the wording issues are fixed and checked again, and the story questions are left for the owner.
// Everything runs on the owner's runtime login through model-call.mjs; this file only builds the prompts, reads the replies and
// puts the lines in a draft. The bank-and-template method stays an option (the script writer's way, no command).
// Two holds run after every pass: the must-say lines of voice-facts.json ("mustSay") are still there, else a call puts them
// back; and, as the last step, a piece over its word cap (its seconds at the style's top speed, plus a little) is trimmed, unless
// its exact must-say words alone are over the cap (then it is reported: the shot or the line has to change). After the trim the
// lint's findings go through one more fix loop. Every model reply for a piece is held to metaIn (a bracketed note, a word count):
// one that fails is thrown out, the text before it stays, and the report lists it. A thing the cold reader saw called two names is
// checked after its fix, and fixed once more where both names are still in the talk.
import { runtimeName } from '../../core/lib/foundation.mjs'
import { LIVE } from './draft.mjs'
import { offStyle } from './provenance.mjs'
import { CHECK_SYSTEM, FIX_EFFORT, FIX_SYSTEM, LIVE_CHECK_EXTRA, codesOf, factcheck, fixPrompt, keepText, lintProblems, spanFacts } from './factcheck.mjs'
import { tokens } from './measure.mjs'
import { beatFacts, mustSayOf } from './sheet.mjs'
import { metaIn } from './wordlint.mjs'
import { unintroducedDetail, unintroducedNames } from './clarity.mjs'
import { pictureEvidence } from './picture-facts.mjs'
import { alternateHint, cutMonologue, hardTrim, monologuePrompt, nextId, pictureDigest, roomText, stretchesOf } from './writing.mjs'

export const LIVE_MODEL = `${runtimeName()}-opus-5-5`
export const LIVE_EFFORT = 'high'
/** The effort for writing the spoken lines themselves (the stretch monologues, one moment, the whole-talk rewrite). Owner 2026-12-15: medium or low to write, high to judge. The checks, the cold read and the fact check stay at `effort`; the fixes and rewrites of flagged lines run at FIX_EFFORT (medium). */
export const WRITE_EFFORT = 'medium'
export const MOMENT_SEC = 10
/** A voiceSpan runs over at most 8 beats after its own, so a moment holds at most 9. */
export const MAX_MOMENT_BEATS = 9
export const EARLIER_FACTS = 10
export const EXAMPLES = 5
const EXAMPLE_CHARS = 700
const NOTE_CHARS = 160
const MAX_NOTES = 6

/** What a first-time viewer's issue is called. jump and dull are story questions: the owner's, never fixed by a script. */
export const ISSUE_KINDS = ['confusing', 'repeat', 'contradiction', 'jump', 'dull', 'dense', 'odd', 'order', 'merged', 'swapped', 'result', 'names', 'unclear']
export const STORY_KINDS = ['jump', 'dull']

/** The small words a speaker uses, counted in real talk to set the rewrite's targets. */
export const TARGET_WORDS = ['and', 'so', 'but', 'just', 'like', 'really', 'actually', 'okay', 'well', 'then', 'which', 'now', 'right', 'pretty', 'honestly', 'yeah', 'kind of', 'you know', 'i think', 'i guess', 'a little bit', 'a lot', "that's", "it's", "there's", 'look', 'wait', 'still', 'even', 'because', 'also']
const TARGET_LOW = 0.6
const TARGET_HIGH = 1.4
const MIN_FIELD_WORDS = 500

const clean = (s) => String(s ?? '').replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
const unquote = (t) => clean(t).replace(/^["“]+|["”]+$/g, '').trim()
const factText = (f) => (f.kind === 'owner' ? `(your own message) ${f.text}` : f.kind === 'picture' ? `(visible in sampled frames, no cause or intent implied) ${f.text}` : f.text)

/** A talking moment shorter than this, next to a silent beat, is merged into the moment before it or reported. */
export const MIN_MOMENT_SEC = 3

/**
 * The pieces of the talk in cut order: [{ kind: 'moment', label, span, secs, facts, notes, beat, merged?, short? } | { kind: 'fixed',
 * label, text, facts } | { kind: 'silent', label, beat, secs, source, facts: [] }].
 * A moment starts at the first beat that is free and runs until it reaches `sec` seconds (or MAX_MOMENT_BEATS beats). Its facts are
 * ALL the facts of its beats. A beat that plays its own sound, is covered by a line that runs on, has a line already (the cut's,
 * or a pick in the draft) ends the moment and is left alone; one that has a line stays in the story as a fixed piece, which
 * the writer is told was said. A beat silent on purpose (`silent`, or the beat's own silent from the facts) ends the moment too and
 * is a silent piece: no words, in no span. A moment under MIN_MOMENT_SEC next to a silent piece joins the moment before it when
 * that one runs straight into it and the beats fit (merged: true), else it is marked short. beats: sheetBeats. picked: Map of
 * label -> the picked line, from the draft. silent: Map of label -> where it was decided.
 */
export function momentsOf(beats, { picked = new Map(), silent = new Map(), sec = MOMENT_SEC, maxBeats = MAX_MOMENT_BEATS } = {}) {
  const items = []
  let cur = null
  let run = 0
  for (const b of beats) {
    const line = clean(picked.get(b.label) ?? b.voice)
    if (b.ownSound || b.covered || line) {
      cur = null
      run++
      if (line && !b.covered) items.push({ kind: 'fixed', label: b.label, text: line, facts: b.facts })
      continue
    }
    const quiet = silent.get(b.label) ?? b.silent
    if (quiet) {
      cur = null
      run++
      items.push({ kind: 'silent', label: b.label, beat: b.beat, secs: b.len ?? b.sec, source: quiet, facts: [] })
      continue
    }
    if (!cur || cur.secs >= sec || cur.span.length >= maxBeats) items.push((cur = { kind: 'moment', label: b.label, beat: b.beat, span: [], secs: 0, facts: [], notes: [], run }))
    cur.span.push(b.label)
    cur.secs += b.len ?? b.sec
    cur.facts.push(...b.facts)
    const note = clean([b.scene, b.note].filter(Boolean).join(': ')).slice(0, NOTE_CHARS)
    if (note && !cur.notes.includes(note)) cur.notes.push(note)
  }
  // a run of silent beats can leave a short moment: it joins the one before it when that one runs straight into it, else it is reported
  for (let i = items.length - 1; i >= 0; i--) {
    const m = items[i]
    if (m.kind !== 'moment' || m.secs >= MIN_MOMENT_SEC) continue
    if (items[i - 1]?.kind !== 'silent' && items[i + 1]?.kind !== 'silent') continue
    const prev = items[i - 1]
    if (prev?.kind === 'moment' && prev.run === m.run && prev.span.length + m.span.length <= maxBeats) {
      prev.span.push(...m.span)
      prev.secs += m.secs
      prev.facts.push(...m.facts)
      for (const n of m.notes) if (!prev.notes.includes(n)) prev.notes.push(n)
      prev.merged = true
      items.splice(i, 1)
    } else m.short = true
  }
  for (const i of items) delete i.run
  return items
}

/** The silent pieces only. */
export const silentList = (items) => items.filter((i) => i.kind === 'silent')

/**
 * What stops a run over silent beats, before any call: a beat the facts list as silent that has a line (the cut's or a pick) or
 * that a line in the cut runs over, and a must-say line on any silent beat. A beat the draft alone leaves empty is silent only
 * where it is free, so a line there is no clash. beats: sheetBeats; silent: Map of label -> source; picked: Map label -> line.
 */
export function silentProblems({ beats, silent = new Map(), picked = new Map(), must = [] }) {
  const out = []
  for (const b of beats) {
    const src = b.silent
    if (!src) continue
    if (b.covered) out.push(`"${b.label}" is silent on purpose (${src}), and a line in the cut runs on over it`)
    else if (clean(picked.get(b.label) ?? b.voice)) out.push(`"${b.label}" is silent on purpose (${src}), and it has a line (the cut's or a pick)`)
  }
  for (const m of must) {
    const b = beats.find((x) => x.label === m.beat)
    const src = silent.get(m.beat) ?? b?.silent
    if (src) out.push(`a must-say line for "${m.beat}", which is silent on purpose (${src})`)
  }
  return out
}

/** The moments only. */
export const momentList = (items) => items.filter((i) => i.kind === 'moment')

/** The passages the writer may read: never a held-out one. The owner's own take first, then the n most reacting stretches. */
export function examplesOf(passages, sample = null, n = EXAMPLES) {
  const REACT = /\b(?:oh|wait|look|no no|come on|what|why|okay|ok|that's|whoa|wow|i hate|can't be|there it is|here it is|yeah|nope)\b/g
  const open = (passages ?? []).filter((p) => !p.holdout)
  const own = open.filter((p) => p.owner)
  const density = (p) => (clean(p.text).toLowerCase().match(REACT) ?? []).length / Math.max(1, tokens(p.text).length)
  const rest = open.filter((p) => !p.owner).sort((a, b) => density(b) - density(a) || a.id.localeCompare(b.id)).slice(0, n)
  const texts = []
  for (const t of [sample, ...own.map((p) => p.text), ...rest.map((p) => p.text)]) {
    const c = clean(t)
    if (c && !texts.some((x) => x.startsWith(c.slice(0, 80)))) texts.push(c)
  }
  return texts.map((t) => t.slice(0, EXAMPLE_CHARS))
}

/** Words per second a style talks at: the middle of its wpm range. */
export const wordsPerSec = (style) => (style.wpm.min + style.wpm.max) / 2 / 60

/** How many words a moment of `secs` seconds gets. */
export const wordsFor = (secs, wps) => Math.max(4, Math.round(secs * wps))

/** How far over the style's top speed a piece may run before it is trimmed. */
export const CAP_TOLERANCE = 0.1

/** The most words a piece of `secs` seconds may have: its seconds at the style's wpm.max (the room lint's too-fast uses), plus 10%. */
export const capFor = (secs, style) => Math.max(4, Math.floor((secs * style.wpm.max * (1 + CAP_TOLERANCE)) / 60 + 1e-6))

/** Words in a piece, counted as lint counts them. */
export const wordCount = (t) => String(t ?? '').split(/\s+/).filter(Boolean).length

/** A line compared for a must-say: lower case, no punctuation, one space, the apostrophes dropped. */
export const normSay = (t) => ` ${clean(t).toLowerCase().replace(/'/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `

/** Whether a piece has an exact must-say line in it, by the normalized words. */
export const hasExact = (text, say) => normSay(text).includes(normSay(say))

/**
 * The per-word target counts for a talk of `words` words: "and": 4-9, "kind of": at most 2. From real talk (`passages`, the ones that are
 * not held out), else from the style's lexicon markers (per 1,000 words). Each range runs 0.6x to 1.4x the rate scaled to the talk's length.
 * Empty when there is nothing to measure.
 */
export function wordTargets({ passages = [], lexicon = null, words }) {
  const field = tokens((passages ?? []).filter((p) => !p.holdout).map((p) => p.text).join(' '))
  const per1000 = new Map()
  if (field.length >= MIN_FIELD_WORDS) {
    for (const w of TARGET_WORDS) {
      const p = w.split(' ')
      let n = 0
      for (let i = 0; i + p.length <= field.length; i++) if (p.every((x, k) => field[i + k] === x)) n++
      per1000.set(w, (1000 * n) / field.length)
    }
  } else if (lexicon?.markers) {
    const flat = Object.assign({}, ...Object.values(lexicon.markers))
    for (const w of TARGET_WORDS) if (flat[w] !== undefined) per1000.set(w, flat[w])
  }
  return [...per1000].map(([w, r]) => {
    const c = (r * words) / 1000
    const lo = Math.max(0, Math.round(c * TARGET_LOW))
    const hi = Math.max(1, Math.round(c * TARGET_HIGH))
    return lo ? `"${w}": ${lo}-${hi}` : `"${w}": at most ${hi}`
  }).join(', ')
}

export const RULES = `Use only the given facts for what happened: no new events or numbers. A time, count or name you are given is said plainly, never hedged; a guess ("I think it's trying to...") is only ever about why an AI did something. Never mention the camera, angles, cuts or the edit ("another angle", "closer look"), and never describe the editing ("we're slowing it down", "slow motion", "here we go", "we cut to"): a shot may be slowed down, but you talk about the game, not the video. "I" is only you, for things you did. Name each AI by the name the facts give and call it "it": never the same name twice in one sentence ("ChatGPT sends its infantry", not "ChatGPT sends ChatGPT's infantry"). Call each thing by the name the facts use, and keep that name; when a quote calls it something else (a reply says "Laser tower" where the facts say "sentry gun"), say the facts' plain name, not the quote's. Never say a game code or internal id, the all-caps kind like HTNK or NALASR: say the plain name ("you have no heavy tanks", not "you have no HTNK"). Say numbers the way people talk ("about eleven grand", "like five tanks", "a bit later"); an exact figure only when the exact gap is the point, and never a game-clock time. Nothing about you beyond the facts given: no memories, no playing the game before, no feelings back then. Setup, suspense and your own reaction to what happened are welcome (owner, 2026-12-15: "almost all Youtubers use it"): about one line in four, set a moment up ("and what happened next was not what I expected", "then it got weird") or react after it ("I did not see that coming"), and let the next line pay it off. A reaction must fit the facts: a surprise only where the result was really unusual, and it never adds an event, number or quote. What other people or the AIs felt is still never said. Fillers are words like "like", "I mean", "kind of", "you know", never um or uh. Say a score at most once a minute; otherwise say who is ahead in words ("it's close"). No counts of units or turns above five: say "a lot", "a few", "most of them". Never tell an event from the earlier list again as if it were new, and keep every fight its own: what happened in one fight, round or scene is never moved to another. Patterns from the top outlier videos (owner, 2026-12-15), where they fit: (1) The opening says the premise in one breath plus your own reaction ("I put the four smartest AIs in the world in Buckshot Roulette, a game where you shoot people, and it led to an ending that blew my mind"). (2) Explain only what the picture can't show, short and concrete ("Nobody's holding a controller here. The game pauses five times a second."), and never describe what is visible. (3) A round's rules go as a short numbered list with the stakes ("Rule number one... Rule number three, if we wipe, the run is over. No resets, no excuses."). (4) One fairness line where it fits ("To keep things honest, ChatGPT had its own referee check over all of it."). (5) Stay quiet during the action: a fight beat may have no line, and the game's own sound carries it. (6) Never read out a list of settings or specs.`

/** The writer's system prompt. */
export function writerSystem({ about, examples, rules = '' }) {
  return `You are the narrator of a YouTube video, talking over the footage while you watch it with a friend. The video: ${about}. You are a calm, plain-spoken non-native English speaker. You talk the way these real people talk (transcripts, for flow only, never copy their words):

${examples.map((t) => `"${t}"`).join('\n\n')}
${rules.trim() ? `\nThe style's own rules for how this voice talks:\n\n${rules.trim()}\n` : ''}
You are watching live. You only know what you've seen so far. Each message gives the facts for what's on screen now. Say what you'd say right now, out loud, in about the given number of words. Pick the one or two facts that matter most and talk around them the loose way the transcripts do: react, think out loud, lean on what you said before. You don't have to mention every fact; the picture shows the rest. A line you are told you must say is not optional: say it, word for word when told so.
${RULES} Reply with only the spoken words.`
}

/** What a writer is told it must say: '' when nothing. must: [{ say, exact }]. */
export const mustText = (must = []) =>
  must.length ? `\nYou must say this here, the owner approved it:\n${must.map((m) => (m.exact ? `- word for word: "${m.say}"` : `- in your own words: ${m.say}`)).join('\n')}\n` : ''

/** One moment's user message: the earlier facts, what was said, this moment's facts and screen notes, what it must say, and the length. */
export function momentPrompt({ item, before, said, words, must = [], cap = null, hint = '' }) {
  const earlier = before.flatMap((i) => i.facts.map((f) => f.text)).slice(-EARLIER_FACTS)
  return `Already happened earlier (don't tell these again as new): ${earlier.join('; ') || 'nothing yet'}

What you said so far: ${said.join(' ') || '(nothing yet, the video is starting)'}

Facts for what's on screen now: ${item.facts.map(factText).join('; ') || 'none, just react to the picture'}
${item.notes.length ? `\nWhat's on screen: ${item.notes.slice(0, MAX_NOTES).join(' | ')}\n` : ''}${pictureDigest(item.facts)}${mustText(must)}
${cap ? roomText(item.secs ?? words / 2.5, words, cap) : `Say about ${words} words.`}${hint ? `\n${hint}` : ''}`
}

/** The talk as the rewrite and the cold reader read it: "[label] text" per piece. */
export const talkText = (pieces) => pieces.map((p) => `[${p.label}] ${p.text}`).join('\n')

/** The pieces back from "[label] text" lines: Map of label -> text, or null when a label is missing or changed. */
export function parseTalk(text, labels) {
  const out = new Map()
  let last = null
  for (const raw of String(text).split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const l = labels.find((x) => line.startsWith(`[${x}]`) && !out.has(x))
    if (l) {
      out.set(l, line.slice(l.length + 2).trim())
      last = l
    } else if (last && !line.startsWith('[')) out.set(last, `${out.get(last)} ${line}`)
  }
  return labels.every((l) => out.get(l)) ? new Map(labels.map((l) => [l, unquote(out.get(l))])) : null
}

/** The rewrite call's system prompt. keep: [{ label, say, exact }]; caps: [{ label, cap }]. */
export function rewriteSystem({ words, targets, keep = [], caps = [] }) {
  return `You turn a planned voice-over into what a raw transcript of a person saying it off the cuff would look like. The speaker is a calm non-native English speaker watching footage with a friend. Keep every fact, name and number; add nothing that happened. Keep the [label] at the start of each piece and the same pieces in order; keep the total length about the same (${words} words).
Change how it's said: some sentences run on, one starts one way and turns, a small aside, uneven lengths. Across the whole talk put in a few sentences that change direction halfway and one or two places where a thought is said twice, spread out; pieces end in different ways. Never fake a mistake: no "sorry", no correcting a fact you just said.
${RULES}${targets ? `\nWord use must match how these speakers really talk. Target counts for the whole talk: ${targets}. Stay inside these ranges.` : ''}${keep.length ? `\nThe owner approved these; they stay in their piece:\n${keep.map((m) => (m.exact ? `- ${m.label}: word for word, "${m.say}"` : `- ${m.label}: the point, ${m.say}`)).join('\n')}` : ''}${caps.length ? `\nNo piece runs over its word cap: ${caps.map((c) => `${c.label} ${c.cap}`).join('; ')}.` : ''}
Reply with only the rewritten pieces, one per line, each starting with its [label].`
}

/** The cold reader's system prompt. */
export const coldSystem = (about) => `You are a first-time viewer of a YouTube video: ${about}. Below is the whole voice-over, one line per moment in order. Under each line is a note on what's on screen; you see that too. You also get the full log of what happened, in order. You know nothing else. Read the talk end to end and list everything that would lose or confuse you: a line you can't follow, something said twice (repeat), two lines that contradict each other (contradiction), a jump with no setup (jump), a stretch that's dull (dull) or too dense with numbers (dense), a joke or remark that doesn't land or wording that sounds odd said aloud (odd), a line that confuses (confusing), a line that is not clear at once to someone who has never seen this project (unclear: shorthand, a project word nobody told you, a name or thing used before the picture or an earlier line sets it up, two numbers in one breath), one thing called by two different names in different lines, like a building that is a "sentry gun" in one line and a "laser tower" in another (names: list it on each line whose name is not the one the log uses, with "use" the log's name and "not" the other name the line says). Then go through the talk against the log, fight by fight: events told in the wrong order (order), one fight's result moved to another (merged), who did what swapped between the two sides (swapped), a round or result mixed up (result). Loose speech is not an issue; a wrong or confusing claim is. Reply with only JSON: {"issues":[{"label":"the line's label","text":"the words","kind":"${ISSUE_KINDS.join('|')}","why":"short","use":"for names only: the log's name","not":"for names only: the other name"}]}`

/** The cold reader's user message: the match log, then the talk with a screen note under each line. */
export function coldPrompt({ pieces, beats, facts }) {
  const log = beats.filter((b) => (facts[b.label] ?? []).length).map((b) => `[${b.label}] ${facts[b.label].map((f) => f.text).join(' | ')}`).join('\n')
  const note = (p) => {
    const ns = p.notes.slice(0, 3)
    return `   (on screen: ${ns.join(' | ') || 'nothing noted'}${p.notes.length > 3 ? ` | and ${p.notes.length - 3} more` : ''})`
  }
  return `Match log, in order:\n${log || '(none)'}\n\nVoice-over:\n${pieces.map((p) => `[${p.label}] ${p.text}\n${note(p)}`).join('\n')}`
}

/** The issues from a cold reader's JSON: [{ label, text, kind, why }], a kind it does not know read as odd. */
export function readIssues(json) {
  return (Array.isArray(json?.issues) ? json.issues : [])
    .filter((x) => x && typeof x === 'object')
    .map((x) => ({ label: String(x.label ?? ''), text: String(x.text ?? ''), kind: ISSUE_KINDS.includes(x.kind) ? x.kind : 'odd', why: String(x.why ?? ''), ...(x.kind === 'names' && x.use ? { use: String(x.use) } : {}), ...(x.kind === 'names' && x.not ? { not: String(x.not) } : {}) }))
}

/** What the cold fix call is told, on top of the piece and its flags. keep: its must-say lines. */
export const coldFixPrompt = ({ piece, facts, issues, keep = [] }) => `Facts: ${JSON.stringify(facts.map(factText))}\nOn screen: ${piece.notes.slice(0, MAX_NOTES).join(' | ')}\n\nPiece: ${piece.text}\n\nA first-time viewer flagged:\n${issues.map((p) => `- "${p.text}": ${p.why}${p.use ? ` (call it "${p.use}", the name the facts use)` : ''}`).join('\n')}${keepText(keep)}\n\nFix what the viewer flagged. Say plain names, one name per thing, the name the facts use, even where a quote in the facts calls it something else. Make clear whose units these are and who "it" is, but name each AI once in a sentence and say "it" or "its" after ("ChatGPT sends its infantry", not "ChatGPT sends ChatGPT's infantry").`

/** The system prompt of the yes-or-no check of a must-say point. */
export const MUST_CHECK_SYSTEM = 'You answer yes or no. Does this piece of a voice-over get the given point across, in any words? Reply with only yes or no.'

/** The user message of that check. */
export const mustCheckPrompt = ({ text, say }) => `Point: ${say}\n\nPiece: ${text}`

/** The system prompt of the call that puts a lost must-say line back. */
export const RESTORE_SYSTEM = 'You put lines the owner approved back into one piece of a voice-over. Keep the rest of the piece, its loose spoken style and its facts; change as little as you can and stay about the same length. A line marked word for word goes in exactly as written. Reply with only the piece text.'

/** The user message of that call. */
export const restorePrompt = ({ piece, facts, missing, cap }) => `Facts: ${JSON.stringify(facts.map(factText))}\n\nPiece: ${piece.text}${keepText(missing)}\n\nAt most ${cap} words.`

/** The system prompt of the trim call. */
export const TRIM_SYSTEM = `You shorten one piece of a voice-over to fit its time. Keep its loose spoken style, the facts that matter most and every line you are told to keep; cut asides, repeats and the less important facts. Add nothing. Name a thing once in a sentence, then "it". A big number keeps its "about" or "like", or goes. Reply with only the shorter piece text, the spoken words alone: no notes, no brackets, no word counts.`

/** The user message of the trim call. */
export const trimPrompt = ({ piece, facts, keep, cap }) => `Facts: ${JSON.stringify(facts.map(factText))}\n\nPiece (${wordCount(piece.text)} words): ${piece.text}${keepText(keep)}\n\nAt most ${cap} words.`

/** The user message of the one more fix for things still called two names. pairs: [{ use, not }] this piece says the "not" of. */
export const namesFixPrompt = ({ piece, facts, pairs, keep = [] }) => `Facts: ${JSON.stringify(facts.map(factText))}\n\nPiece: ${piece.text}${keepText(keep)}\n\n${pairs.map(({ use, not }) => `This piece calls a thing "${not}", and the rest of the talk calls it "${use}". Say "${use}" every time, never "${not}", even where a quote in the facts says "${not}".`).join('\n')} Change nothing else.`

/** A piece's model reply with its notes cut out: the bracketed parts and the "(Note ...)" parts. For the live pass, which has no text before it. */
export const stripMeta = (t) => clean(String(t ?? '').replace(/\[[^\]]*\]?/g, ' ').replace(/\((?:note|n\.b\.|nb|edit|\d+ words?)[^)]*\)?/gi, ' '))

const escapeRe = (x) => String(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const nameRe = (name) => new RegExp(`(^|[^a-z0-9])${escapeRe(name)}s?(?=$|[^a-z0-9])`, 'gi')
/** Whether a text says a name, as a whole word (a plural too); `but` is taken out first ("gun" inside "sentry gun"). */
export const saysName = (text, name, but = null) => nameRe(name).test(but ? String(text).replace(nameRe(but), '$1') : String(text))

/** The two-name pairs of the cold reader's names issues: [{ use, not, labels }]. Without a "not", a short text is the other name. */
export function namePairs(issues) {
  const out = []
  for (const i of issues) {
    if (i.kind !== 'names' || !i.use) continue
    const not = clean(i.not ?? (wordCount(i.text) <= 4 ? unquote(i.text) : ''))
    if (!not || not.toLowerCase() === i.use.toLowerCase()) continue
    const had = out.find((x) => x.use.toLowerCase() === i.use.toLowerCase() && x.not.toLowerCase() === not.toLowerCase())
    if (had) had.labels.push(i.label)
    else out.push({ use: clean(i.use), not, labels: [i.label] })
  }
  return out
}

/** The words of a piece's exact must-say lines. */
export const mustWords = (must = []) => must.filter((m) => m.exact).reduce((a, m) => a + wordCount(m.say), 0)

/** One version for the draft, from a finished piece. */
export const liveVersion = (id, p) => ({ id, text: p.text, template: LIVE, bank: LIVE, method: LIVE, facts: p.facts.map((f) => f.id), span: p.span })

/** A throwaway draft over the pieces, so the fact check (factcheck.mjs) reads them as it reads a real one. The versions are the pieces' own. */
const checkDraftOf = (pieces) => ({ version: 1, bankRead: [], beats: pieces.map((p) => ({ label: p.label, versions: [p.version] })) })

const inGroups = async (jobs, n = 4) => {
  for (let i = 0; i < jobs.length; i += n) await Promise.all(jobs.slice(i, i + n).map((j) => j()))
}

/**
 * Where each must-say line goes: { at: Map of piece label -> [entry], fixed: [{ ...entry, piece, text }], lost: [{ ...entry, why }] }.
 * An entry lands on the moment whose span holds its beat. A beat with a line already (a fixed piece) can't take one: it is said
 * only if that line says it (the run checks). A beat that is in no moment (its own sound, covered, not in the cut) is lost.
 */
export function placeMustSay(must, items) {
  const at = new Map()
  const fixed = []
  const lost = []
  for (const m of must) {
    const moment = items.find((i) => i.kind === 'moment' && i.span.includes(m.beat))
    const line = items.find((i) => i.kind === 'fixed' && i.label === m.beat)
    const quiet = items.find((i) => i.kind === 'silent' && i.label === m.beat)
    if (moment) at.set(moment.label, [...(at.get(moment.label) ?? []), m])
    else if (line) fixed.push({ ...m, piece: line.label, text: line.text })
    else if (quiet) lost.push({ ...m, piece: null, why: 'the beat is silent on purpose' })
    else lost.push({ ...m, piece: null, why: 'the beat is in no moment: it plays its own sound, a line runs over it, or the cut has no such beat' })
  }
  return { at, fixed, lost }
}

/**
 * The whole live run over the free beats of a cut. Returns { items, pieces, rewrite, check, cold, coldFixed, check2, story, must, caps,
 * lint, calls }. beats: sheetBeats; facts: voice-facts.json (its mustSay list included); silent: Map of label -> source, the beats
 * left wordless (they end a moment and get no call); style: the voice style; call: async ({ system,
 * user, model, effort }) => text. log: one line per step. picked: Map of label -> picked line. sample, passages, rules, lexicon: the
 * style's material (passages with held-out ones inside: the writer never sees those). terms: the video's voice.terms.
 * must: { lines: [{ beat, say, exact, source, piece, state, stage }], failed: the ones still missing at the end }; a state is said,
 * restored (put back after a pass named in stage) or missing. caps: { trimmed: [{ label, was, now, cap }], over: [{ label, words, cap }],
 * mustLong: [{ label, words, cap, secs }] (its exact must-say words alone are over the cap, so it is never trimmed) }.
 * rejected: [{ label, stage, text, why }], the model replies thrown out for meta text. names: { pairs, fixed, left } (left: the
 * pairs whose two names are both still in the final talk). lintFixed: [{ label, was, now }] from the fix loop after the trim.
 */
/** The funny pass (owner, 2026-12-15: "we need more lines more about funny observation, instead of technical explanation"): one call per moment, with 2 to 3 frames of its picture. */
export const FUNNY_FRAMES = 3
export const FUNNY_SYSTEM = 'You are a friend watching a game video with the owner, and you make one funny remark about what is on screen. You get 2 to 3 frames of the moment, the line already written for it, and the facts. Say what you can see, in a way that is funny because it is true: something silly, small, odd or ironic in the picture itself. Plain everyday spoken English, short sentences. Never invent an event, a number or a name, and never say what anyone else felt. Your own short reaction to the picture ("I did not see that coming") is fine when it fits what happened. The facts stay true: the remark may not contradict them. Never talk about the camera, the cuts or the edit. No quote marks, no jokes about the AI being dumb unless the facts say it failed. Keep the main fact of the line; the remark can replace its dry parts. Stay about as long as the line you are given, never longer than the word limit. If nothing on screen is funny, rewrite the line a little lighter and say no more. Reply with only the spoken words.'
export const funnyPrompt = ({ piece, facts, cap, note = '' }) => `Facts: ${JSON.stringify(facts.map(factText))}\nOn screen: ${(piece.notes ?? []).slice(0, MAX_NOTES).join(' | ')}\n\nThe line now: ${piece.text}\n\nWrite one other version of this line with a funny, true observation of what the frames show. At most ${cap} words.${note}`

export async function liveRun({ beats, facts: allFacts, style, call, today, about, sample = null, passages = [], rules = '', lexicon = null, picked = new Map(), silent = new Map(), model = LIVE_MODEL, effort = LIVE_EFFORT, writeEffort = WRITE_EFFORT, log = () => {}, momentSec = MOMENT_SEC, terms = [], root = process.cwd(), items: given = null, monologue = false, take = null, extra = '', funny = true }) {
  // a restyle (yt voice live --restyle) gives its own pieces: each moment holds the line the video has now (`seed`), and the live pass is skipped
  const items = given ?? momentsOf(beats, { picked, silent, sec: momentSec })
  const moments = momentList(items)
  if (!moments.length) throw new Error('nothing to write: every beat has a line, plays its own sound, is silent on purpose or is covered by a line that runs on')
  for (const m of moments.filter((x) => x.short)) log(`short moment: "${m.label}" is ${m.secs.toFixed(1)} s between silent beats, with nothing to join`)
  let calls = 0
  const ask = (system, user, e = effort, images = []) => {
    calls++
    return call({ system, user, model, effort: e, ...(images.length ? { images } : {}) })
  }
  // the frames of a moment's picture facts, when it has any: the images go with the call and the user text says which is which
  // (a missing frame is told, not fatal)
  const framed = (item, user) => {
    try {
      const ev = pictureEvidence(item.facts, root)
      return ev.images.length ? { user: user + ev.note, images: ev.images } : { user, images: [] }
    } catch (e) {
      log(`no frames for "${item.label}": ${e.message}`)
      return { user, images: [] }
    }
  }
  const facts = beatFacts(allFacts)
  const codes = codesOf(allFacts, terms)
  const placed = placeMustSay(mustSayOf(allFacts), items)
  // a must-say line backs itself in the fact check: it is the owner's approved words
  const checkFacts = structuredClone(facts)
  mustSayOf(allFacts).forEach((m, i) => (checkFacts[m.beat] = [...(checkFacts[m.beat] ?? []), { id: `must${i + 1}`, text: `the owner approved this to be said: ${m.say}`, source: m.source, kind: 'owner' }]))
  const keepByBeat = new Map()
  for (const m of mustSayOf(allFacts)) keepByBeat.set(m.beat, [...(keepByBeat.get(m.beat) ?? []), m])
  const system = writerSystem({ about, examples: examplesOf(passages, sample), rules: [rules, extra].filter((x) => x && x.trim()).join('\n\n') })
  const wps = wordsPerSec(style)
  // a model reply for a piece that holds a note or other meta text is thrown out: the text before it stays
  const rejected = []
  const fine = (label, now, stage) => {
    const meta = metaIn(now)
    if (!meta) return true
    rejected.push({ label, stage, text: now, why: `holds "${meta}", not only spoken words` })
    log(`${stage}: threw out the reply for "${label}", it holds "${meta}"`)
    return false
  }

  // the live pass: one call per moment, in order
  const said = []
  const pieces = []
  // a stretch written as one spoken monologue, then cut onto its beats (monologue: true); a reply that loses a label falls back
  // to one call per moment for that stretch
  const stretchOf = new Map()
  if (monologue) for (const st of stretchesOf(items)) if (st.length > 1 && !st.some((m) => placed.at.get(m.label)?.length)) for (const m of st) stretchOf.set(m.label, st)
  const done = new Map()
  for (const [i, item] of items.entries()) {
    if (item.kind === 'fixed') {
      said.push(item.text)
      continue
    }
    if (item.kind === 'silent') continue
    const words = wordsFor(item.secs, wps)
    const cap = capFor(item.secs, style)
    const must = placed.at.get(item.label) ?? []
    if (item.seed) {
      said.push(item.seed)
      pieces.push({ label: item.label, span: item.span, secs: item.secs, cap, notes: item.notes, facts: item.facts, must, text: item.seed })
      continue
    }
    log(`moment ${pieces.length + 1} of ${moments.length}: ${item.label} (${item.span.length} beat${item.span.length === 1 ? '' : 's'}, about ${words} words)`)
    const st = stretchOf.get(item.label)
    if (st && !done.has(st)) {
      const sf = framed({ label: item.label, facts: st.flatMap((m) => m.facts) }, monologuePrompt({ stretch: st, said, earlier: items.slice(0, i).flatMap((x) => x.facts ?? []).map((f) => f.text).slice(-EARLIER_FACTS), factText, wordsOf: (m) => wordsFor(m.secs, wps), capOf: (m) => capFor(m.secs, style), digestOf: (m) => pictureDigest(m.facts) }) + (take ? `\n${alternateHint(take.k, take.n)}` : ''))
      const back = cutMonologue(await ask(system, sf.user, writeEffort, sf.images), st.map((m) => m.label))
      done.set(st, back)
      if (!back) log(`monologue for "${item.label}" and ${st.length - 1} more lost a label: one call per moment instead`)
    }
    let text = st && done.get(st) ? unquote(done.get(st).get(item.label)) : unquote(await (() => {
      const f = framed(item, momentPrompt({ item, before: items.slice(0, i), said, words, must, cap, hint: take ? alternateHint(take.k, take.n) : '' }))
      return ask(system, f.user, writeEffort, f.images)
    })())
    // the live pass has no text before it, so its notes are cut out and the reply is kept
    if (!fine(item.label, text, 'live pass')) text = stripMeta(text)
    if (!text) throw new Error(`the writer answered nothing for "${item.label}"`)
    said.push(text)
    pieces.push({ label: item.label, span: item.span, secs: item.secs, cap, notes: item.notes, facts: item.facts, must, text })
  }
  const live = pieces.map((p) => p.text).join(' ').split(/\s+/).length
  const setText = (p, t) => {
    p.text = t
    if (p.version) p.version.text = t
  }

  // the must-say hold, after every pass: an exact line by its normalized words, a point by a yes-or-no call (once per text)
  const lines = [...placed.at].flatMap(([piece, ms]) => ms.map((m) => ({ ...m, piece, state: 'said', stage: null })))
  const yes = new Map()
  const says = async (p, m) => {
    if (m.exact) return hasExact(p.text, m.say)
    const key = `${p.text}\u0000${m.say}`
    if (!yes.has(key)) yes.set(key, /^\W*yes\b/i.test(await ask(MUST_CHECK_SYSTEM, mustCheckPrompt({ text: p.text, say: m.say }), effort)))
    return yes.get(key)
  }
  const hold = async (stage) => {
    const todo = pieces.filter((p) => p.must.length)
    await inGroups(todo.map((p) => async () => {
      const missing = []
      for (const m of p.must) if (!(await says(p, m))) missing.push(m)
      let still = missing
      if (missing.length) {
        log(`must-say: ${missing.length} line${missing.length === 1 ? '' : 's'} lost in "${p.label}" after the ${stage}, putting ${missing.length === 1 ? 'it' : 'them'} back`)
        const now = unquote(await ask(RESTORE_SYSTEM, restorePrompt({ piece: p, facts: spanFacts(p.span, checkFacts), missing, cap: p.cap }), FIX_EFFORT))
        if (now && fine(p.label, now, `put-back after the ${stage}`)) setText(p, now)
        still = []
        for (const m of p.must) if (!(await says(p, m))) still.push(m)
      }
      for (const l of lines.filter((x) => x.piece === p.label)) {
        if (still.some((m) => m.say === l.say)) Object.assign(l, { state: 'missing', stage })
        else if (missing.some((m) => m.say === l.say) || l.state === 'missing') Object.assign(l, { state: 'restored', stage })
      }
    }))
  }
  await hold('live pass')

  // the rewrite pass: the whole talk, off the cuff, with word targets, the must-say lines and the caps
  const rewrite = { applied: false, targets: '', before: live, after: live, why: '' }
  rewrite.targets = wordTargets({ passages, lexicon, words: live })
  log('rewrite: the whole talk, off the cuff')
  const labels = pieces.map((p) => p.label)
  const keep = pieces.flatMap((p) => p.must.map((m) => ({ label: p.label, say: m.say, exact: m.exact })))
  const caps = pieces.map((p) => ({ label: p.label, cap: p.cap }))
  const back = parseTalk(await ask(rewriteSystem({ words: live, targets: rewrite.targets, keep, caps }), `Rewrite this:\n\n${talkText(pieces)}`, writeEffort), labels)
  if (back) {
    for (const p of pieces) if (fine(p.label, back.get(p.label), 'rewrite')) p.text = back.get(p.label)
    rewrite.applied = true
    rewrite.after = pieces.map((p) => p.text).join(' ').split(/\s+/).length
  } else rewrite.why = 'the reply lost or changed a label, so the first pass stays'
  pieces.forEach((p, i) => (p.version = liveVersion(`m${i + 1}`, p)))
  await hold('rewrite')

  // the fact check and fix loop (the lint's findings go through it too: numbers, a name twice, talk about the edit, voice.terms)
  const checkSystem = CHECK_SYSTEM + LIVE_CHECK_EXTRA
  const fixChecked = async (what) => {
    log(`fact check${what}`)
    const draft = checkDraftOf(pieces)
    const r = await factcheck({ draft, facts: checkFacts, fix: true, call: (x) => (calls++, call(x)), today, model, effort, system: checkSystem, keep: keepByBeat, terms, root })
    for (const p of pieces) p.text = p.version.text
    for (const x of r.rejected ?? []) rejected.push({ label: x.label, stage: `fact check${what}`, text: x.text, why: x.why.replace(/^the fix reply /, '') })
    return r
  }
  const check = await fixChecked('')
  await hold('fact check')

  // the cold reader
  log('cold reader: a first-time viewer reads the whole talk')
  const raw = await ask(coldSystem(about), coldPrompt({ pieces, beats, facts }))
  const issues = readIssues(parseJson(raw))
  const known = new Set(labels)
  const unmatched = issues.filter((i) => !known.has(i.label))
  const mine = issues.filter((i) => known.has(i.label))
  const story = mine.filter((i) => STORY_KINDS.includes(i.kind))
  const wording = mine.filter((i) => !STORY_KINDS.includes(i.kind))
  const cold = { issues: mine, unmatched }

  // the fix pass on the wording kinds, one call per flagged piece, then the fact check again
  const coldFixed = []
  const by = new Map()
  for (const i of wording) by.set(i.label, [...(by.get(i.label) ?? []), i])
  if (by.size) log(`fix pass: ${by.size} piece${by.size === 1 ? '' : 's'} the viewer flagged`)
  await inGroups([...by].map(([label, is]) => async () => {
    const p = pieces.find((x) => x.label === label)
    const now = unquote(await ask(FIX_SYSTEM, coldFixPrompt({ piece: p, facts: spanFacts(p.span, checkFacts), issues: is, keep: p.must }), FIX_EFFORT))
    if (now && now !== p.text && fine(label, now, 'viewer fix')) {
      coldFixed.push({ label, was: p.text, now, issues: is })
      setText(p, now)
    }
  }))
  if (coldFixed.length) await hold('viewer fix')
  const check2 = coldFixed.length ? await fixChecked(' again') : check
  if (coldFixed.length) await hold('fact check again')

  // a thing the viewer saw called two names: both names still in the talk after the fix get one more fix, on each piece that says
  // the other name; still both after that, it is reported
  const pairs = namePairs(wording)
  const talkNow = () => pieces.map((p) => p.text).join('\n')
  const drifting = () => pairs.filter((x) => saysName(talkNow(), x.use, x.not) && saysName(talkNow(), x.not, x.use))
  const namesFixed = []
  const drift = drifting()
  if (drift.length) log(`names: ${drift.length} thing${drift.length === 1 ? '' : 's'} still called two names after the fix, one more fix`)
  const toFix = pieces.map((p) => ({ p, ps: drift.filter((x) => saysName(p.text, x.not, x.use)) })).filter((x) => x.ps.length)
  await inGroups(toFix.map(({ p, ps }) => async () => {
    const now = unquote(await ask(FIX_SYSTEM, namesFixPrompt({ piece: p, facts: spanFacts(p.span, checkFacts), pairs: ps, keep: p.must }), FIX_EFFORT))
    if (!now || now === p.text || !fine(p.label, now, 'names fix')) return
    namesFixed.push({ label: p.label, use: ps.map((x) => x.use).join(', '), not: ps.map((x) => x.not).join(', '), was: p.text, now })
    setText(p, now)
  }))
  if (namesFixed.length) await hold('names fix')
  for (const p of pieces) {
    const asked = story.filter((i) => i.label === p.label)
    if (asked.length) p.version.note = [p.version.note, `Story question: ${asked.map((i) => `${i.kind}, ${i.why}`).join('; ')}`].filter(Boolean).join(' ').slice(0, 400)
  }

  // the word cap, last: a piece over it is trimmed (twice at most), its must-say lines held once more. A piece whose exact must-say
  // words alone are over the cap is never sent: no trim can keep the line and fit, so the shot or the line has to change.
  const trimmed = []
  const mustLong = pieces.filter((p) => wordCount(p.text) > p.cap && mustWords(p.must) > p.cap).map((p) => ({ label: p.label, words: mustWords(p.must), cap: p.cap, secs: p.secs }))
  for (const m of mustLong) log(`word cap: "${m.label}" not trimmed, its must-say line is ${m.words} words and the cap is ${m.cap}`)
  const over = () => pieces.filter((p) => wordCount(p.text) > p.cap && !mustLong.some((m) => m.label === p.label))
  if (over().length) log(`word cap: ${over().length} piece${over().length === 1 ? '' : 's'} over, trimming`)
  for (let round = 0; round < 2 && over().length; round++) {
    await inGroups(over().map((p) => async () => {
      const now = unquote(await ask(TRIM_SYSTEM, trimPrompt({ piece: p, facts: spanFacts(p.span, checkFacts), keep: p.must, cap: p.cap }), FIX_EFFORT))
      if (!now || now === p.text || !fine(p.label, now, 'trim')) return
      const first = trimmed.find((t) => t.label === p.label)
      if (first) first.now = now
      else trimmed.push({ label: p.label, was: p.text, now, cap: p.cap })
      setText(p, now)
    }))
  }
  if (trimmed.length) await hold('trim')

  // the lint's findings after the trim (a big number that lost its "about", a game code) get one more fix loop, twice at most; a
  // fix that runs a piece over its cap is not taken
  const lintNow = () => [
    ...lintProblems(pieces.map((p) => ({ label: p.label, id: p.version.id, text: p.text })), { terms, codes }),
    ...unintroducedNames(pieces.map((p) => ({ label: p.label, id: p.version.id, text: p.text, context: `${p.label} ${(p.notes ?? []).join(' ')} ${(p.facts ?? []).map((f) => f.text).join(' ')}` })), { known: terms.flatMap((t) => [t.say, ...(t.not ?? [])]).filter(Boolean) })
      .map((w) => ({ label: w.label, id: w.id, text: w.name, why: unintroducedDetail(w.name), by: 'lint', kind: 'unintroduced-name' })),
  ]
  const lintFixed = []
  for (let round = 0; round < 2; round++) {
    const found = lintNow()
    if (!found.length) break
    const byPiece = new Map()
    for (const x of found) byPiece.set(x.label, [...(byPiece.get(x.label) ?? []), x])
    log(`lint fix: ${byPiece.size} piece${byPiece.size === 1 ? '' : 's'} after the trim`)
    let changed = 0
    await inGroups([...byPiece].map(([label, ps]) => async () => {
      const p = pieces.find((x) => x.label === label)
      const now = unquote(await ask(FIX_SYSTEM, fixPrompt({ facts: spanFacts(p.span, checkFacts), text: p.text, problems: ps, keep: p.must }), FIX_EFFORT))
      if (!now || now === p.text || !fine(label, now, 'lint fix')) return
      if (wordCount(now) > p.cap && wordCount(now) > wordCount(p.text)) return rejected.push({ label, stage: 'lint fix', text: now, why: `runs over the cap (${wordCount(now)} of ${p.cap} words)` })
      const first = lintFixed.find((f) => f.label === label)
      if (first) first.now = now
      else lintFixed.push({ label, was: p.text, now })
      setText(p, now)
      changed++
    }))
    if (!changed) break
  }
  if (lintFixed.length) await hold('lint fix')

  // a version never leaves the writer over its word cap: what the trims could not bring under is cut at a sentence end
  const hardTrimmed = []
  for (const p of pieces) {
    if (wordCount(p.text) <= p.cap || p.must.length) continue
    const now = hardTrim(p.text, p.cap)
    hardTrimmed.push({ label: p.label, was: p.text, now, cap: p.cap })
    log(`word cap: "${p.label}" cut at ${p.cap} words, the trims left it over`)
    setText(p, now)
  }

  const capped = { trimmed, hardTrimmed, over: over().map((p) => ({ label: p.label, words: wordCount(p.text), cap: p.cap, secs: p.secs })), mustLong }
  for (const t of trimmed) t.now = pieces.find((p) => p.label === t.label).text
  for (const f of lintFixed) f.now = pieces.find((p) => p.label === f.label).text
  const names = { pairs, fixed: namesFixed, left: drifting().map((x) => ({ ...x, labels: pieces.filter((p) => saysName(p.text, x.not, x.use)).map((p) => p.label) })) }

  // the funny pass: one more version per moment, written with the frames in view. It joins the beat's versions (withLive) and
  // never replaces the main line. Its text goes through the same fact check; a reply that is over the cap or loses a must-say is left out
  const funnies = []
  if (funny && !given) {
    log('funny pass: one call per moment, with its frames')
    const got = []
    await inGroups(pieces.map((p) => async () => {
      let images = []
      let note = ''
      try {
        const ev = pictureEvidence(p.facts, root)
        images = ev.images.slice(0, FUNNY_FRAMES)
        note = ev.note
      } catch (e) {
        log(`funny pass: no frames for "${p.label}": ${e.message}`)
      }
      if (!images.length) return
      const text = unquote(await ask(FUNNY_SYSTEM, funnyPrompt({ piece: p, facts: spanFacts(p.span, checkFacts), cap: p.cap, note }), FIX_EFFORT, images))
      if (!text || normSay(text) === normSay(p.text) || !fine(p.label, text, 'funny pass')) return
      if (wordCount(text) > p.cap) return void rejected.push({ label: p.label, stage: 'funny pass', text, why: `runs over the cap (${wordCount(text)} of ${p.cap} words)` })
      got.push({ label: p.label, span: p.span, must: p.must, cap: p.cap, version: liveVersion(`f${got.length + 1}`, { text, facts: p.facts, span: p.span }) })
    }))
    if (got.length) {
      const fc = await factcheck({ draft: checkDraftOf(got), facts: checkFacts, fix: true, call: (x) => (calls++, call(x)), today, model, effort, system: CHECK_SYSTEM + LIVE_CHECK_EXTRA, keep: keepByBeat, terms, root })
      for (const x of fc.rejected ?? []) rejected.push({ label: x.label, stage: 'funny pass fact check', text: x.text, why: x.why.replace(/^the fix reply /, '') })
      for (const g of got) {
        if (wordCount(g.version.text) > g.cap) continue
        let ok = true
        for (const m of g.must) if (!(await says({ text: g.version.text }, m))) ok = false
        if (!ok) continue
        g.version.note = 'Funny pass: a remark on what the frames show, written next to the main line.'
        funnies.push(g)
      }
    }
  }

  // what the script still finds in the final talk
  const lint = lintNow()
  const onFixed = []
  for (const { text, ...m } of placed.fixed) {
    const ok = await says({ text }, m)
    onFixed.push({ ...m, state: ok ? 'said' : 'missing', stage: ok ? 'its own line' : 'placing', ...(ok ? {} : { why: 'the beat has a line already (the cut\'s or a pick) and it does not say this' }) })
  }
  const all = [...lines, ...onFixed, ...placed.lost.map((m) => ({ ...m, state: 'missing', stage: 'placing' }))]
  const must = { lines: all, failed: all.filter((l) => l.state === 'missing') }
  return { items, pieces, funnies, rewrite, check, cold, coldFixed, check2, story, must, caps: capped, lint, lintFixed, names, rejected, calls }
}

const parseJson = (text) => {
  const a = text.indexOf('{')
  const b = text.lastIndexOf('}')
  if (a < 0 || b < a) throw new Error(`the cold reader's reply has no JSON: ${text.slice(0, 120)}`)
  try {
    return JSON.parse(text.slice(a, b + 1))
  } catch (e) {
    throw new Error(`the cold reader's JSON does not parse: ${e.message}`)
  }
}

const MAX_VERSIONS = 3
const LETTERS = ['a', 'b', 'c']

/**
 * Which version id each moment's line takes on its first beat, before any call is made: { slots: [{ label, id, replaces }], clear,
 * archive, problems }. replace: a Set of version ids to replace, or the word 'live' for the live version of each of those beats. A
 * beat with a pick is never touched, unless it is in redo (a Set of labels, yt voice live --redo): then its pick, `words` and
 * `edited` stay, the picked version stays, and the new line goes next to it. On a redo beat the unpicked versions that are not in
 * the style (rule: provenance styleRuleOf) move to the archive, and so do the oldest other unpicked ones when the beat would hold
 * more than 3 (archive: [{ label, ids }]). The first free id is the beat's number plus a, b or c, one no pick elsewhere uses.
 * silent: the silent pieces; one that still has versions is a problem, except live ones under --replace live, which go (clear).
 */
export function planSlots(draft, moments, { replace = new Set(), silent = [], redo = null, rule = null } = {}) {
  const slots = []
  const problems = []
  const clear = []
  const archive = []
  for (const q of silent) {
    const d = draft.beats.find((x) => x.label === q.label)
    if (!d?.versions.length) continue
    if (d.picked !== undefined || d.none?.exact === true) problems.push(`"${q.label}" is silent on purpose (${q.source}), and it has a pick or the owner's own line: take it back, or drop the silent entry`)
    else if (replace === 'live' && d.versions.every((v) => v.bank === LIVE)) clear.push(q.label)
    else problems.push(`"${q.label}" is silent on purpose (${q.source}), and it still has ${d.versions.length} version${d.versions.length === 1 ? '' : 's'}: --replace live takes live ones off, remove the others`)
  }
  const pickedIds = new Map(draft.beats.filter((d) => d.picked !== undefined).map((d) => [d.picked, d.label]))
  for (const m of moments) {
    const d = draft.beats.find((x) => x.label === m.label)
    let mine = d?.versions ?? []
    const again = redo?.has(m.label) && d?.none?.exact !== true
    if (d && !again && (d.picked !== undefined || d.none?.exact === true)) {
      problems.push(`"${m.label}" has a pick or the owner's own line: it is never touched${redo ? '' : ' (yt voice live --redo --beats gives it a new live version and keeps the pick)'}`)
      continue
    }
    if (again) {
      // the pick and its version stay; unpicked versions out of style go, then the oldest unpicked ones until there is room
      const loose = mine.filter((v) => v.id !== d.picked)
      const gone = loose.filter((v) => offStyle(v, rule))
      for (const v of loose) if (mine.length - gone.length >= MAX_VERSIONS && !gone.includes(v)) gone.push(v)
      if (gone.length) archive.push({ label: m.label, ids: gone.map((v) => v.id) })
      mine = mine.filter((v) => !gone.includes(v))
    }
    const named = replace === 'live' ? mine.find((v) => v.bank === LIVE && v.id !== d?.picked) : mine.find((v) => replace.has(v.id) && v.id !== d?.picked)
    if (named) {
      slots.push({ label: m.label, id: named.id, replaces: true })
      continue
    }
    const free = LETTERS.map((l) => `${m.beat}${l}`).find((id) => !mine.some((v) => v.id === id) && !(pickedIds.has(id) && pickedIds.get(id) !== m.label))
    if (mine.length >= MAX_VERSIONS || !free) problems.push(`"${m.label}" already has ${mine.length} versions: --replace <id> names the one to replace, or --replace live`)
    else slots.push({ label: m.label, id: free, replaces: false })
  }
  return { slots, clear, archive, problems }
}

/**
 * The pieces of a restyle (yt voice live --restyle): the lines the video has now, in cut order. A beat's line is its pick (the
 * picked version's span kept), else the cut's line (its run-on beats as the span). A beat in `targets` becomes a moment that holds
 * its line as `seed`, so the run rewrites it in the style instead of writing it anew; any other line, and every line of the
 * owner's own (an edited pick, the owner's exact words, a version of theirs), is a fixed piece the writer is told was said. A
 * beat silent on purpose is a silent piece; a beat with no line is left out. beats: sheetBeats; draft: voice-draft.json;
 * silent: Map label -> source. Returns the items, as momentsOf's.
 */
export function restyleItems(beats, draft, targets, { silent = new Map() } = {}) {
  const byLabel = new Map((draft?.beats ?? []).map((d) => [d.label, d]))
  const at = new Map(beats.map((b) => [b.label, b]))
  const items = []
  const taken = new Set()
  beats.forEach((b, i) => {
    if (taken.has(b.label) || b.covered) return
    const d = byLabel.get(b.label)
    const pick = d?.picked !== undefined ? d.versions.find((v) => v.id === d.picked) : null
    const own = d?.edited !== undefined || d?.none?.exact === true || pick?.bank === 'owner' || pick?.template === 'owner'
    // the line the cut has now is the one restyled; the stored draft line is only the fallback for a beat the cut has no line on
    const text = clean(b.voice) || clean(d?.edited ?? pick?.text ?? (d?.none?.exact === true ? d.none.comment : '') ?? '')
    const quiet = silent.get(b.label) ?? b.silent
    if (!text) {
      if (quiet) items.push({ kind: 'silent', label: b.label, beat: b.beat, secs: b.len ?? b.sec, source: quiet, facts: [] })
      return
    }
    let span = [b.label]
    if (pick?.span?.length > 1) span = pick.span.filter((l) => at.has(l))
    else for (let j = i + 1; j < beats.length && beats[j].covered; j++) span.push(beats[j].label)
    for (const l of span) taken.add(l)
    const group = span.map((l) => at.get(l))
    const facts = group.flatMap((x) => x.facts)
    if (own || !targets.has(b.label)) {
      items.push({ kind: 'fixed', label: b.label, text, facts })
      return
    }
    const notes = [...new Set(group.map((x) => clean([x.scene, x.note].filter(Boolean).join(': ')).slice(0, NOTE_CHARS)).filter(Boolean))]
    items.push({ kind: 'moment', label: b.label, beat: b.beat, span, secs: group.reduce((a, x) => a + (x.len ?? x.sec), 0), facts, notes, seed: text })
  })
  return items
}

/**
 * The beats for a redo run (yt voice live --redo): each beat in redo loses its line (the cut's), and so does every beat its
 * run-on line covered; every other beat without a line is left out of the run as if it played its own sound, so the run writes
 * only for the redo beats. beats: sheetBeats. picked: the labels with a pick of their own, which stay in the story as said.
 */
export function redoBeats(beats, redo, picked = new Set()) {
  let owner = null
  return beats.map((b) => {
    if (!b.covered) owner = b.label
    const mine = redo.has(b.label) || (b.covered && redo.has(owner))
    if (mine) return { ...b, voice: '', covered: false }
    if (!b.voice && !b.covered && !picked.has(b.label)) return { ...b, ownSound: true }
    return b
  })
}

/**
 * The draft with the live lines in it (a copy): one version per moment on the moment's first beat, with its span; a silent entry
 * for every other beat in the span that has none, and for every beat silent on purpose. Other versions stay. Never touches a pick.
 * clear: the silent beats whose live versions go (planSlots). An empty entry a replaced span ran over, which no span runs over now
 * and which is not silent on purpose, is dropped, so it is never read later as a beat left silent. result: liveRun's.
 */
export function withLive(draft, result, slots, { clear = [], archive = [], style = null, restyle = false } = {}) {
  const out = structuredClone(draft)
  const offered = (d) => new Set(d.beats.flatMap((b) => b.versions.flatMap((v) => (v.span ?? []).slice(1))))
  const before = offered(draft)
  const quiet = silentList(result.items ?? [])
  for (const l of clear) {
    const d = out.beats.find((b) => b.label === l)
    d.versions = []
    delete d.suggest
  }
  for (const a of archive) {
    const d = out.beats.find((b) => b.label === a.label)
    d.versions = d.versions.filter((v) => !a.ids.includes(v.id))
    if (d.suggest && a.ids.includes(d.suggest)) delete d.suggest
  }
  const at = new Map(slots.map((s) => [s.label, s]))
  const put = []
  for (const p of result.pieces) {
    const slot = at.get(p.label)
    if (!slot) continue
    let d = out.beats.find((b) => b.label === p.label)
    if (!d) out.beats.push((d = { label: p.label, versions: [] }))
    const v = { ...p.version, id: slot.id, method: LIVE, ...(style ? { style } : {}), ...(restyle ? { restyle: true } : {}) }
    const i = d.versions.findIndex((x) => x.id === slot.id)
    if (i >= 0) d.versions[i] = v
    else d.versions.push(v)
    d.versions.sort((a, b) => a.id.localeCompare(b.id))
    for (const l of p.span.slice(1)) if (!out.beats.some((b) => b.label === l)) out.beats.push({ label: l, versions: [] })
    put.push({ label: p.label, id: slot.id })
  }
  // the funny versions go next to the main line, in the next free id of the beat, while the beat has room (3 at most)
  for (const f of result.funnies ?? []) {
    const slot = at.get(f.label)
    const d = out.beats.find((b) => b.label === f.label)
    if (!slot || !d || d.versions.length >= MAX_VERSIONS) continue
    if (d.versions.some((x) => x.text.toLowerCase() === f.version.text.toLowerCase())) continue
    const id = nextId(/^\d+/.exec(slot.id)?.[0] ?? '', new Set(d.versions.map((x) => x.id)))
    if (!id) continue
    d.versions.push({ ...f.version, id, method: LIVE, ...(style ? { style } : {}), ...(restyle ? { restyle: true } : {}) })
    d.versions.sort((a, b) => a.id.localeCompare(b.id))
    put.push({ label: f.label, id, funny: true })
  }
  for (const q of quiet) if (!out.beats.some((b) => b.label === q.label)) out.beats.push({ label: q.label, versions: [] })
  const now = offered(out)
  const keep = new Set(quiet.map((q) => q.label))
  out.beats = out.beats.filter((b) => b.versions.length || b.picked !== undefined || b.edited !== undefined || b.none || keep.has(b.label) || now.has(b.label) || !before.has(b.label))
  return { draft: out, put }
}

/** The report file's text. */
export function liveReport(r, { file, today, model, style, slots, replaced }) {
  const words = (t) => t.split(/\s+/).length
  const total = r.pieces.reduce((a, p) => a + words(p.text), 0)
  const line = (p) => `- ${p.label}: "${p.text}" (${p.why})${p.by === 'lint' ? ' [number lint]' : ''}`
  const quiet = silentList(r.items ?? [])
  const shortAt = new Set(momentList(r.items ?? []).filter((m) => m.short).map((m) => m.label))
  const out = [
    `# Live draft for ${file}`,
    '',
    `${today}, ${model}, style ${style}. ${r.pieces.length} moments over ${r.pieces.reduce((a, p) => a + p.span.length, 0)} beats, ${total} words, ${r.calls} model calls.`,
    '',
    '## Moments',
    '',
    ...r.pieces.map((p) => `- ${slots.find((s) => s.label === p.label)?.id ?? '?'} ${p.label}${p.span.length > 1 ? ` (+${p.span.length - 1} beats)` : ''}, ${p.secs.toFixed(1)} s, ${words(p.text)} words${p.cap ? ` (cap ${p.cap})` : ''}${shortAt.has(p.label) ? ', short: under 3 s between silent beats' : ''}`),
    '',
    ...(quiet.length ? [`## Silent beats (${quiet.length})`, '', 'No words, in no span. The moment before each one ends there.', '', ...quiet.map((q) => `- ${q.label}, ${q.secs.toFixed(1)} s (${q.source})`), ''] : []),
    `## Must-say lines (${r.must.lines.length}${r.must.failed.length ? `, ${r.must.failed.length} MISSING` : ''})`,
    '',
    ...(r.must.lines.length
      ? r.must.lines.map((l) => `- ${l.beat}${l.piece && l.piece !== l.beat ? ` (in ${l.piece})` : ''}, ${l.exact ? 'exact' : 'point'}, ${l.source}: "${l.say}": ${l.state === 'said' ? 'said' : l.state === 'restored' ? `put back after the ${l.stage}` : `MISSING (lost at the ${l.stage}${l.why ? `: ${l.why}` : ''})`}`)
      : ['None in voice-facts.json.']),
    '',
    `## Word caps (${r.caps.trimmed.length} trimmed, ${r.caps.over.length} still over${r.caps.mustLong?.length ? `, ${r.caps.mustLong.length} with a must-say line longer than the piece` : ''})`,
    '',
    `The cap is the piece's seconds at the style's top speed, plus ${Math.round(CAP_TOLERANCE * 100)}%.`,
    ...(r.caps.mustLong ?? []).map((m) => `- ${m.label}: must-say line longer than its piece: ${m.words} words, cap ${m.cap} (${m.secs.toFixed(1)} s), lengthen the shot or shorten the line. Not trimmed.`),
    ...r.caps.trimmed.flatMap((t) => [`- trimmed ${t.label} (cap ${t.cap})`, `  was: ${t.was}`, `  now: ${t.now}`]),
    ...r.caps.over.map((o) => `- still over: ${o.label}, ${o.words} words in ${o.secs.toFixed(1)} s, cap ${o.cap}`),
    '',
    `## Lint left (${r.lint.length})`,
    '',
    ...(r.lint.length ? r.lint.map((x) => `- ${x.label}: "${x.text}" (${x.why})`) : ['None.']),
    ...(r.lintFixed?.length ? ['', `Fixed after the trim (${r.lintFixed.length}):`, ...r.lintFixed.flatMap((f) => [`- ${f.label}`, `  was: ${f.was}`, `  now: ${f.now}`])] : []),
    '',
    `## Names (${r.names?.pairs.length ?? 0} called two ways, ${r.names?.left.length ?? 0} still both in the talk)`,
    '',
    ...(r.names?.pairs.length ? r.names.pairs.map((x) => `- "${x.not}" for "${x.use}"${r.names.left.some((l) => l.use === x.use && l.not === x.not) ? `: STILL both, in ${r.names.left.find((l) => l.use === x.use && l.not === x.not).labels.join(', ')}` : ': one name now'}`) : ['None.']),
    ...(r.names?.fixed.length ? ['', 'One more fix after the viewer fix:', ...r.names.fixed.flatMap((f) => [`- ${f.label} ("${f.not}" to "${f.use}")`, `  was: ${f.was}`, `  now: ${f.now}`])] : []),
    '',
    `## Model replies thrown out (${r.rejected?.length ?? 0})`,
    '',
    'A reply that holds a note, brackets or a word count is not voice. The text before it stays (the live pass keeps the reply with the note cut out).',
    '',
    ...(r.rejected?.length ? r.rejected.map((x) => `- ${x.label}, ${x.stage}: ${x.why}`) : ['None.']),
    '',
    '## Rewrite',
    '',
    r.rewrite.applied ? `Done: ${r.rewrite.before} words before, ${r.rewrite.after} after.` : `Skipped: ${r.rewrite.why}.`,
    ...(r.rewrite.targets ? ['', `Targets: ${r.rewrite.targets}`] : []),
    '',
    `## Fact check (${r.check.rounds} fix round${r.check.rounds === 1 ? '' : 's'}${r.check2 !== r.check ? `, then ${r.check2.rounds} after the viewer's fixes` : ''})`,
    '',
    `Problems at the start: ${r.check.first.length}. Left now: ${r.check2.last.length}.`,
    '',
    ...(r.check2.last.length ? r.check2.last.map(line) : ['None left.']),
    '',
    `## First-time viewer (${r.cold.issues.length} issue${r.cold.issues.length === 1 ? '' : 's'})`,
    '',
    ...(r.cold.issues.length ? r.cold.issues.map((i) => `- ${i.label} (${i.kind}): "${i.text}" (${i.why})`) : ['None.']),
    ...(r.cold.unmatched.length ? ['', `Named by the viewer but not a piece: ${r.cold.unmatched.map((i) => `${i.label} (${i.kind})`).join(', ')}`] : []),
    '',
    `## Fixed from the viewer's notes (${r.coldFixed.length})`,
    '',
    ...(r.coldFixed.length ? r.coldFixed.flatMap((f) => [`- ${f.label}`, `  was: ${f.was}`, `  now: ${f.now}`]) : ['None.']),
    '',
    `## Story questions for the owner (${r.story.length})`,
    '',
    'Jump and dull are about the story, not the wording. Nothing was changed for them.',
    '',
    ...(r.story.length ? r.story.map((i) => `- ${i.label} (${i.kind}): "${i.text}" (${i.why})`) : ['None.']),
  ]
  if (replaced.length) out.push('', `Replaced: ${replaced.join(', ')}.`)
  return `${out.join('\n')}\n`
}

/** The live talk as lines for the fair test (yt voice judge pack --ours): "[label] text". */
export const talkFile = (pieces) => `${talkText(pieces)}\n`
