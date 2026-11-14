// Turns whisper.cpp's full JSON (-ojf) into plain words, and checks a glossary against them.

/**
 * Words with times in seconds, from whisper-cli full JSON. Sub-word tokens are glued back together.
 * With opts.offsetSec (the audio.wordTiming offset) a word start is the previous token's DTW time
 * plus that offset: whisper's DTW time sits at a token's end, so the word before it ends where this one starts.
 * A word without a usable previous DTW time (t_dtw missing or -1, or the first word) keeps its plain start.
 */
export function wordsFromWhisper(json, opts = {}) {
  const useDtw = Number.isFinite(opts.offsetSec);
  const words = [];
  let cur = null;
  let prevDtw = null; // DTW time (s) of the token before the current word, or null
  let lastDtw = null; // DTW time (s) of the last real token seen
  const flush = () => {
    if (cur && cur.word.trim()) {
      let start = cur.start;
      if (useDtw && cur.prevDtw != null) {
        start = Math.min(Math.max(0, cur.prevDtw + opts.offsetSec), Math.max(0, cur.end - 0.01));
        // the first word after a pause: its DTW start would be the end of the line before it, a pause away; where the voice
        // starts again in the audio is its start (opts.onsetAfter, from the recording), when it finds one
        const own = cur.ownDtw ?? cur.end;
        if (opts.onsetAfter && own - cur.prevDtw > (opts.pauseSec ?? 0.35)) {
          const on = opts.onsetAfter(cur.prevDtw, own + opts.offsetSec);
          if (on != null && on > start) start = Math.min(on, Math.max(0, cur.end - 0.01));
        }
      }
      words.push({ word: cur.word.trim(), start: round(start), end: round(cur.end) });
    }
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
        cur = { word: text, start: from, end: to, prevDtw: lastDtw, ownDtw: Number.isFinite(t.t_dtw) && t.t_dtw >= 0 ? t.t_dtw / 100 : null };
      } else {
        cur.word += text;
        cur.end = to;
      }
      lastDtw = Number.isFinite(t.t_dtw) && t.t_dtw >= 0 ? t.t_dtw / 100 : null; // t_dtw is in 10 ms units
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
