// Which words of a quote light up: `highlight` lists exact phrases; every place one occurs in the words is marked.
// Punctuation does not count in the match ("works." matches "works"). Plain numbers and sets so a test can check them.

const bare = w => w.replace(/[^\p{L}\p{N}']/gu, '').toLowerCase()

/** The word numbers (0-based) of `words` that fall inside one of the phrases. */
export function markedWords(words, phrases = []) {
  const marks = new Set()
  for (const phrase of phrases) {
    const hw = phrase.split(/\s+/).filter(Boolean)
    if (!hw.length) continue
    for (let i = 0; i + hw.length <= words.length; i++) {
      if (hw.every((w, k) => bare(words[i + k]) === bare(w))) for (let k = 0; k < hw.length; k++) marks.add(i + k)
    }
  }
  return marks
}

/** How many words are on screen at time t: they come in from `start` at `wps` words a second, the first one right at `start`. */
export function wordsShown(t, { start = 0.4, wps = 6, total }) {
  return Math.max(0, Math.min(total, Math.floor((t - start) * wps) + 1))
}

/** The time the last word is in. */
export const doneAt = (total, { start = 0.4, wps = 6 } = {}) => start + (total - 1) / wps
