// A small copy of the idea score's word folding (scout/src/idea/signals.ts: stem, foldedWords, ideaTerms), so the
// packaging tool needs no scout code. tools/packaging/test/fixtures/fold-cases.json pins both to the same output.
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'you', 'your', 'our', 'are', 'was', 'how', 'what', 'why', 'one', 'can', 'just', 'its', 'has', 'have'])

/** Folds a simple plural: boxes stay boxes, "worlds" becomes "world", "ies" becomes "y"; short words and "ss", "us", "is" endings stay. */
export function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return `${w.slice(0, -3)}y`
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1)
  return w
}

const words = text => String(text ?? '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem)

/** The words that matter in a text: 3 letters or more, no filler or generic words, plurals folded, each once. */
export function foldTerms(text, genericWords = []) {
  const generic = new Set(genericWords.map(w => stem(String(w).toLowerCase())))
  return [...new Set(words(text).filter(w => w.length >= 3 && !STOP.has(w) && !generic.has(w)))]
}
