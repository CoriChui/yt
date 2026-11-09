// Turns whisper.cpp's full JSON (-ojf) into plain words, and checks a glossary against them.

/** Words with times in seconds, from whisper-cli full JSON. Sub-word tokens are glued back together. */
export function wordsFromWhisper(json) {
  const words = [];
  let cur = null;
  const flush = () => {
    if (cur && cur.word.trim()) words.push({ word: cur.word.trim(), start: round(cur.start), end: round(cur.end) });
    cur = null;
  };
  for (const seg of json.transcription ?? []) {
    for (const t of seg.tokens ?? []) {
      const text = t.text ?? '';
      if (/^\[_.*\]$/.test(text) || /^<\|.*\|>$/.test(text)) continue; // special tokens
      const from = t.offsets.from / 1000;
      const to = t.offsets.to / 1000;
      if (/^\s/.test(text) || !cur) {
        flush();
        cur = { word: text, start: from, end: to };
      } else {
        cur.word += text;
        cur.end = to;
      }
    }
    flush(); // a segment never continues a word of the next one
  }
  return words.filter((w) => !/^\[.*\]$/.test(w.word) && !/^\(.*\)$/.test(w.word));
}

const round = (n) => Math.round(n * 1000) / 1000;

export const normToken = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const row = [i];
    for (let j = 1; j <= n; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = row;
  }
  return prev[n];
}

/**
 * For each glossary term: did it show up, and if not, which spoken words look like it.
 * A term counts as heard when its normalized words appear in a row. Near matches use edit distance
 * on single words and on two words run together ("kettle wick" for "Kettlewick").
 */
export function checkGlossary(terms, words) {
  const norm = words.map((w) => normToken(w.word));
  const found = [];
  const missing = [];
  for (const term of terms) {
    const parts = term.split(/\s+/).map(normToken).filter(Boolean);
    if (!parts.length) continue;
    let hit = 0;
    for (let i = 0; i + parts.length <= norm.length; i++) if (parts.every((p, k) => norm[i + k] === p)) hit++;
    if (hit) {
      found.push({ term, count: hit });
      continue;
    }
    const target = parts.join('');
    const limit = Math.max(1, Math.floor(target.length * 0.4));
    const likely = [];
    for (let i = 0; i < norm.length; i++) {
      for (const span of [1, 2]) {
        if (i + span > norm.length) continue;
        const cand = norm.slice(i, i + span).join('');
        if (!cand || Math.abs(cand.length - target.length) > limit) continue;
        const d = levenshtein(cand, target);
        if (d <= limit && (target.length > 3 || d <= 1)) {
          likely.push({ heard: words.slice(i, i + span).map((w) => w.word).join(' '), at: words[i].start, distance: d });
        }
      }
    }
    likely.sort((a, b) => a.distance - b.distance || a.at - b.at);
    missing.push({ term, likely: likely.slice(0, 5) });
  }
  return { found, missing };
}

export function parseGlossary(text) {
  return text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}
