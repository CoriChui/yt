// Narration a listener can follow by ear: cheap, deterministic checks on the sentences of a voice track. All warnings.
// They catch what the connectives count misses (what-if-boss-ai night cut, 2026-12-07: 27.4 connectives per 1,000 words
// and still "hard to grasp the sense"): verbless pieces, gapped clauses, three gags in one comma list, and a possessive
// that stands for a thing never named. Used by `yt cut story` (tools/roughcut/lib/story.mjs) and `yt voice lint`.
//
// Every check is a heuristic for plain English, not a parser. A sentence "has a verb" when one of its words is an
// auxiliary or modal (is, was, can't, it's), a form of a common verb from the list below (base, -s, -ed, irregular past),
// a word after a subject pronoun ("you sneak": the word after the pronoun is taken as its verb), or a word of five letters
// or more ending in -ed. A participle alone ("stopped between floors") passes; an uncommon verb after a noun ("the
// kettle sings") is missed. Both are rare in the voice lines the checks are for, and every finding is only a warning.

const AUX = new Set(('am is are was were be been being do does did has have had can could will would shall should may might must cannot ' +
  "don't doesn't didn't isn't aren't wasn't weren't hasn't haven't hadn't can't couldn't won't wouldn't shouldn't mustn't let's ain't").split(' '))
// a contraction carries a verb when its stem is one of these ("it's", "you're", "we'll"); "everyone's tasks" is a possessive
const CONTRACT_STEMS = new Set('i you he she it we they that there here what who where how this'.split(' '))
const CONTRACT = /^([a-z]+)'(s|re|ve|ll|d|m)$/
// joining words in front of a clause or a reply ("and she", "now what?")
const LEADS = new Set('and but or so then now'.split(' '))
const SUBJECTS = new Set('i you he she it we they'.split(' '))
// words that can head a clause as its subject without a noun after them
const LONE_SUBJECTS = new Set('i you he she it we they hers his yours mine theirs ours nobody everyone everybody somebody someone nothing everything something one'.split(' '))
const DETERMINERS = new Set('the a an his her my your their our its this that these those every each no some'.split(' '))
// before a verb-looking word these make it a noun ("a tie", "two hands"); this/that/these/those are left out, they are pronouns as often ("that comes first")
const NOUN_MARKERS = new Set('the a an his her my your their our its every each no some two three four five six seven eight nine ten many few'.split(' '))
// the word after a subject pronoun is its verb, unless it is one of these
const NOT_VERB = new Set('and or but so then too all both again also just only even still now here there the a an to of in on at for with by from up down out off over under'.split(' '))
// one-word replies (and a lone wh-word: "Who?", "Now what?") a listener hears as a whole thought: not counted as sentences at all
const INTERJECTIONS = new Set('yes no oh okay ok fine well wow right sure nope yep hey whoa ah huh bye thanks hi hello who what why how where when'.split(' '))
const IRREGULAR = ('went gone came saw seen took taken gave given got gotten made knew known thought told found felt left kept held brought bought ' +
  'caught taught sent spent built lost paid said ran sat stood wrote written broke broken chose chosen drove driven ate eaten fell fallen flew flown ' +
  'forgot forgotten grew grown hid hidden hung heard led lent lit meant met rode rang rose sang sank shook shot shut slept slid spoke spoken stole ' +
  'stuck struck swam swung threw thrown tore torn understood woke woken wore worn won wound began begun drank drunk froze frozen ' +
  // inflected forms only: the bare word is more often a noun or an adjective in a voice line ("Double.")
  'doubles doubled').split(' ')
const VERBS = ('add agree allow answer appear arrive ask bail be beat become begin believe bet blink book break breathe bring build burn buy call ' +
  'care carry catch change check choose clamp clean click climb close come cost count cover crawl cry cut decide die dig do drag draw dream ' +
  'drink drive drop duck eat end enter escape expect explain eye face fail fall feel fight figure fill find finish fit fix float fly follow forget ' +
  'freeze get give go grab grow guess hand hang happen hate have hear help hide hit hold hope hurt invent keep kick kill knock know land last laugh ' +
  'lay lead learn leave let lie lift like listen live load lock log look lose love make matter mean meet miss move need notice open order own pack ' +
  'pass patrol pay pick place plan play plot point pour pray press print promise prove pull push put quit reach read realize remember repeat reply ' +
  'rest return ride ring rise roll run rush save say scream see seem sell send serve set shake share shout show shrug shut sign sing sink sip sit ' +
  'sleep slide smile sneak sound speak spend spin stand start stay steal step stick stop study swap swim switch take talk tape teach tell thank think ' +
  'throw tie touch track train trust try turn type unpack unplug use vote wait wake walk want warn wash watch wave wear win wink wish wonder work ' +
  'worry write yell').split(' ')

const FORMS = new Set([...IRREGULAR])
for (const v of VERBS) {
  FORMS.add(v)
  FORMS.add(/(s|sh|ch|x|z|o)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`)
  FORMS.add(v.endsWith('e') ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : `${v}ed`)
  // one-syllable doubling: drop -> dropped, plan -> planned
  if (/^[^aeiou]*[aeiou][bdgklmnprt]$/.test(v)) FORMS.add(`${v}${v.at(-1)}ed`)
}

/** The words of a sentence, lower case, curly apostrophes made straight. */
export const tokens = (s) => String(s ?? '').toLowerCase().replace(/[’‘]/g, "'").match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []

const isVerbWord = (w, prev) => {
  if (AUX.has(w)) return true
  // after a determiner a verb-looking word is a noun: "a tie", "the hand dryer", "your click race"
  if (FORMS.has(w)) return !NOUN_MARKERS.has(prev ?? '')
  const c = CONTRACT.exec(w)
  if (c && CONTRACT_STEMS.has(c[1])) return true
  return w.length >= 5 && w.endsWith('ed') && !NOUN_MARKERS.has(prev ?? '')
}

/** Whether a sentence has a finite verb, by the heuristic above. */
export function hasVerb(sentence) {
  const t = tokens(sentence)
  return t.some((w, i) => isVerbWord(w, t[i - 1]) || (SUBJECTS.has(w) && t[i + 1] !== undefined && !NOT_VERB.has(t[i + 1]) && !DETERMINERS.has(t[i + 1])))
}

/** A sentence that is only a one-word reply ("No.", "Fine.") is a whole thought by ear and is left out of the counts. */
export const isInterjection = (sentence) => {
  const t = tokens(sentence)
  while (t.length > 1 && LEADS.has(t[0])) t.shift()
  return t.length === 1 && INTERJECTIONS.has(t[0])
}

/** A sentence with words and no verb, by the heuristic; one-word replies are not fragments. */
export const isFragment = (sentence) => tokens(sentence).length > 0 && !isInterjection(sentence) && !hasVerb(sentence)

/**
 * The sentences of a voice track, each with the index of the piece it starts in. pieces: [{ text, at }] in order (a cut's
 * voiced beats, or the lines of a guide file). A sentence may run on from one piece into the next ("By Friday, somebody
 * in this office" / "is getting replaced."), so the pieces are read as one text.
 */
export function trackSentences(pieces) {
  let all = ''
  const starts = []
  for (const p of pieces) {
    const t = String(p.text ?? '').replace(/\s+/g, ' ').trim()
    if (!t) continue
    if (all) all += ' '
    starts.push({ from: all.length, at: p.at })
    all += t
  }
  const out = []
  // a sentence ends at . ! ? or … followed by a space or the end; a lead-in "..." stays with what follows
  const re = /[^.!?…]*(?:\.\.\.|…)?[^.!?…]*[.!?…]+["'’”)]*(?=\s|$)|[^.!?…]+$/g
  for (const m of all.matchAll(re)) {
    const text = m[0].trim()
    if (!tokens(text).length) continue
    const from = m.index + m[0].indexOf(text[0])
    const at = starts.findLast((s) => s.from <= from)?.at ?? starts[0]?.at
    out.push({ text, at })
  }
  return out
}

// clause pieces of a sentence: split at commas and semicolons, a joining word in front dropped
const CHAIN = new Set('but so because then which when while until'.split(' '))
const clauses = (sentence, { keepLead = false } = {}) =>
  String(sentence).split(/[,;:]/).map((c) => {
    const t = tokens(c)
    while (!keepLead && t.length && LEADS.has(t[0])) t.shift()
    return t
  }).filter((t) => t.length)

/** "and she, a drill": a pronoun after and/or/but with a comma and a noun phrase for the verb it skipped. The match, or null. */
export function gappedClause(sentence) {
  const m = /(?:^|,|;)\s*(?:and|or|but|while)\s+(he|she|they|we|i|you|it|his|hers|yours|theirs|mine|ours)\s*,\s*((?:an?|the|some|his|her|their|my|your|our|its|two|three)\s+[a-z']+)/i.exec(String(sentence).replace(/[’]/g, "'"))
  return m ? m[0].replace(/^[,;]\s*/, '').trim() : null
}

/**
 * The subjects of a sentence's comma-joined clauses, when min or more different ones each lead a clause: "you tape ...,
 * he brings ..., and she, a drill" is three gags in one breath. Only clauses joined by a comma or "and" count; one led by
 * but, so, because, then or which tells what came of the last (a story chain, not a list). A clause leads with a subject pronoun or an independent
 * possessive (hers, yours), or with a determiner and a noun and then has a verb ("the boss is thrilled"). A lone pronoun
 * piece ("and she," before a gapped object) counts. Returns the subjects or null.
 */
export function gagSubjects(sentence, min = 3) {
  const subjects = []
  for (const [i, t] of clauses(sentence, { keepLead: true }).entries()) {
    // a clause led by but, so, because, then or which goes on from the one before: a chain of cause, not a list
    if (i > 0 && CHAIN.has(t[0])) continue
    while (t.length && LEADS.has(t[0])) t.shift()
    if (!t.length) continue
    let key = null
    if (LONE_SUBJECTS.has(t[0]) && (t.length === 1 || hasVerb(t.join(' ')))) key = t[0]
    else if (DETERMINERS.has(t[0]) && t.length > 2 && hasVerb(t.slice(1).join(' '))) key = `${t[0]} ${t[1]}`
    if (key && !subjects.includes(key)) subjects.push(key)
  }
  return subjects.length >= min ? subjects : null
}

const OWNERS = new Set('hers yours theirs mine ours'.split(' '))
const NAMED = /\b(?:her|your|their|my|our|his)\s+(?!own\b)[a-z]{3,}/
/**
 * "Hers waves on a string": a clause led by an independent possessive (hers, yours, theirs, mine, ours, or "his" before a
 * verb) when neither this sentence before it nor the sentence before names the thing with "her X", "your X" and so on.
 * Returns the possessive, or null.
 */
export function barePossessive(sentence, previous = '') {
  let before = String(previous ?? '').toLowerCase().replace(/[’]/g, "'")
  for (const t of clauses(sentence)) {
    const lead = t[0] === 'his' ? (t[1] && (AUX.has(t[1]) || FORMS.has(t[1])) ? 'his' : null) : OWNERS.has(t[0]) ? t[0] : null
    if (lead && !NAMED.test(before)) return lead
    before += ` ${t.join(' ')}`
  }
  return null
}

/**
 * The by-ear findings of a voice track. sentences: from trackSentences. th: { fragmentPctMax, fragmentMinSentences,
 * gagSubjectsMin }. Returns { stats: { sentences, fragments, fragmentPct }, problems: [{ id, at, text, detail }] } with ids
 * fragments (one, on the whole track, listing the fragments), gapped-clause, gag-list and bare-possessive.
 */
export function earProblems(sentences, th = {}) {
  const counted = sentences.filter((s) => !isInterjection(s.text))
  const frags = counted.filter((s) => isFragment(s.text))
  const fragmentPct = counted.length ? Math.round((frags.length / counted.length) * 1000) / 10 : 0
  const problems = []
  const minSentences = th.fragmentMinSentences ?? 10
  if (typeof th.fragmentPctMax === 'number' && counted.length >= minSentences && fragmentPct > th.fragmentPctMax) {
    problems.push({ id: 'fragments', at: null, text: null, frags, detail: `${fragmentPct}% of ${counted.length} sentences have no verb (${frags.length}), wanted ${th.fragmentPctMax}% or fewer; a listener cannot rebuild a verbless piece, so give it a subject and a verb or join it to the sentence it belongs to` })
  }
  sentences.forEach((s, i) => {
    const g = gappedClause(s.text)
    if (g) problems.push({ id: 'gapped-clause', at: s.at, text: s.text, detail: `"${g}" leaves out its verb; say it whole ("and she brings a drill") or give it its own sentence` })
    const subj = gagSubjects(s.text, th.gagSubjectsMin ?? 3)
    if (subj) problems.push({ id: 'gag-list', at: s.at, text: s.text, detail: `${subj.length} gags in one sentence (${subj.join(', ')}); one gag a sentence, so each lands before the next` })
    const p = barePossessive(s.text, sentences[i - 1]?.text)
    if (p) problems.push({ id: 'bare-possessive', at: s.at, text: s.text, detail: `"${p}" stands for a thing not named yet; name it first ("her decoy waves on a string")` })
  })
  return { stats: { sentences: counted.length, fragments: frags.length, fragmentPct }, problems }
}
