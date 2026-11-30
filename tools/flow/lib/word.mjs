// What the owner's message asks of the flow: 'hold' (stop, no, wait), 'ask' (a question to answer), or null. Only the kind is
// kept, never the words. When in doubt it holds: a session that stopped costs one message, one that went on costs work.
const ON = '(?:go (?:on|ahead)|continue|proceed|carry on|keep going)'
const GO = new RegExp(String.raw`\b${ON}\b`, 'i')
const NOT_GO = new RegExp(String.raw`\b(?:don'?t|do not|never|not|stop|before you|until i)\b[^.!?\n]{0,40}\b${ON}\b`, 'i')
// at the start of a sentence or a clause: no, stop, wait; "no changes" and "don't use red" are work, not a hold
const HOLD = new RegExp(String.raw`(?:^|[.!?\n,;:]\s*)(?:(?:ok|okay|please|hey|but|and|well|oh),?\s+)*(?:no(?!\s+(?:changes?|notes?|problems?|need|worries|issues?|comments?|more)\b)|nope|stop|wait|hold|pause|cancel|halt|enough|not (?:yet|now)|leave it|never mind|(?:don'?t|do not) (?:go|start|continue|proceed|build|run|render|send|work|move|do (?:it|this|that|any)|touch any|change any))\b`
  + String.raw`|\b(?:stop|pause|hold) (?:it|this|that|here|now|the flow|working|everything|for now)\b|\b(?:don'?t|do not)\b[^.!?\n]*\b(?:yet|for now)\b|\bjust (?:answer|tell|explain|show)\b`, 'i')
const POLITE = /^(?:(?:ok|okay|and|so|then|please|yes),?\s+)*(?:(?:can|could|will|would|shall|should) (?:you|we|i)|let'?s)\b|\bplease\b/i
const QUESTION = /^(?:(?:ok|okay|and|so|but|then|also|hm+),?\s+)*(?:what|why|how|when|where|who|which|is|are|was|were|does|do|did|has|have|am)\b/i
const asks = (s) => (/[?？]$/.test(s) || QUESTION.test(s)) && !POLITE.test(s)

export function ownerWord(text) {
  const t = String(text ?? '').replace(/[’‘]/g, "'").replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/\bhttps?:\/\/\S+/g, ' ').trim()
  const parts = (t.match(/[^.!?？\n]+[.!?？]*/g) ?? []).map((s) => s.trim())
  if (NOT_GO.test(t)) return 'hold'
  // "why did you go ahead?" is a question, not a go
  if (parts.some((s) => GO.test(s) && !asks(s))) return null
  if (HOLD.test(t)) return 'hold'
  return parts.some(asks) ? 'ask' : null
}
