// The one leak-word matcher, for the QA gate (qa-pixels privacy) and the sweep (safe-ranges). Case,
// accents on Latin letters and punctuation fold away on both sides, so "José Núñez" matches
// "JOSE NUNEZ" and "secret_word" matches "Secret.Word". Latin words match whole words. A word with
// letters of another script (kana, kanji, hangul...) matches anywhere, spaces ignored, since those
// scripts don't put spaces between words.

const OTHER_SCRIPT = /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u;

// lowercase, accents off Latin letters only (a mark on kana changes the letter)
const fold = (s) => String(s).normalize('NFD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC').toLowerCase();
const flat = (s) => fold(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const tight = (s) => fold(s).replace(/\s+/g, '');

/** Text in the form Latin words are matched in: folded, punctuation turned to single spaces. */
export const leakFlat = flat;

/** The form a word is matched in. */
export const leakKey = (word) => (OTHER_SCRIPT.test(word) ? tight(word) : flat(word));

/** Words from a leak-words file: one per line, blanks and # comments skipped, each in its matched form. */
export function parseLeakWords(text) {
  const words = String(text)
    .split('\n')
    .map((l) => l.replace(/(^|\s)#.*$/, '').trim())
    .filter(Boolean)
    .map(leakKey)
    .filter(Boolean);
  return [...new Set(words)];
}

/** The words (as given) seen in the text: a string or a frame's lines, joined so a wrap still matches. */
export function leakHits(text, words) {
  const t = Array.isArray(text) ? text.join(' ') : String(text);
  const spaced = ` ${flat(t)} `;
  const close = tight(t);
  return words.filter((w) => {
    const k = leakKey(w);
    if (!k) return false;
    return OTHER_SCRIPT.test(k) ? close.includes(k) : spaced.includes(` ${k} `);
  });
}
