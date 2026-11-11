// Compare what was said with what the script says, word by word.

import { spokenTokens, spokenWords } from '../../roughcut/lib/story.mjs';

const NUMBER_WORDS = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety', 'hundred', 'thousand', 'million', 'billion']);

/**
 * One written word to comparison tokens: lowercase, punctuation gone, hyphens split, numerals spelled out
 * the one way the whole foundation reads them (spokenTokens in tools/roughcut/lib/story.mjs): "82,922" is
 * eighty two thousand nine hundred twenty two, "1986" nineteen eighty six, "40%" forty percent.
 */
export function normalizeWord(raw) {
  const out = [];
  for (const said of spokenTokens(raw.toLowerCase().replace(/[’']/g, ''))) {
    for (const part of said.split(/[\s\-\u2013\u2014/]+/)) {
      const clean = part.replace(/[^\p{L}\p{N}]/gu, '');
      if (clean) out.push(clean);
    }
  }
  return out;
}

/** Drops "and" inside a spoken number ("five hundred and ten"). */
function dropNumberAnd(tokens) {
  return tokens.filter((t, i) => !(t.n === 'and' && tokens[i - 1] && NUMBER_WORDS.has(tokens[i - 1].n) && tokens[i + 1] && NUMBER_WORDS.has(tokens[i + 1].n)));
}

/** Tokens for the transcript: [{n, word, wi, start, end}], one written word (index wi) may give several. */
export function tokensFromWords(words) {
  const toks = [];
  words.forEach((w, wi) => {
    for (const n of normalizeWord(w.word)) toks.push({ n, word: w.word, wi, start: w.start, end: w.end });
  });
  return dropNumberAnd(toks);
}

/** The written words behind a run of tokens, each once ("1986" gives three tokens but is one word). */
const writtenWords = (toks) => toks.filter((t, i) => i === 0 || t.wi !== toks[i - 1].wi).map((t) => t.word).join(' ');

/** Tokens for the script, with the paragraph index (paragraphs are separated by blank lines) and the written word's index wi. */
export function tokensFromScript(text) {
  const toks = [];
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  let wi = 0;
  paras.forEach((p, para) => {
    for (const word of p.split(/\s+/)) {
      for (const n of normalizeWord(word)) toks.push({ n, word, para, wi });
      wi++;
    }
  });
  return { tokens: dropNumberAnd(toks), paragraphs: paras.length, texts: paras };
}

/** Edit script by longest common subsequence. Ops: eq, del (in script only), ins (in transcript only). */
export function diffTokens(script, spoken) {
  const a = script.map((t) => t.n);
  const b = spoken.map((t) => t.n);
  const m = a.length;
  const n = b.length;
  const w = n + 1;
  const dp = new Uint32Array((m + 1) * w);
  for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) ops.push({ op: 'eq', s: i++, t: j++ });
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) ops.push({ op: 'del', s: i++ });
    else ops.push({ op: 'ins', t: j++ });
  }
  while (i < m) ops.push({ op: 'del', s: i++ });
  while (j < n) ops.push({ op: 'ins', t: j++ });
  return ops;
}

/**
 * Full comparison. Returns {missing, extra, changed, paragraphs}.
 * A run of script-only words next to a run of spoken-only words is a change.
 */
export function compare(words, scriptText) {
  const spoken = tokensFromWords(words);
  const { tokens: script, paragraphs, texts } = tokensFromScript(scriptText);
  const ops = diffTokens(script, spoken);
  const missing = [];
  const extra = [];
  const changed = [];
  const matched = []; // script token index -> spoken token
  let lastTime = 0;
  for (let k = 0; k < ops.length; ) {
    if (ops[k].op === 'eq') {
      matched[ops[k].s] = spoken[ops[k].t];
      lastTime = spoken[ops[k].t].end;
      k++;
      continue;
    }
    const dels = [];
    const inss = [];
    while (k < ops.length && ops[k].op !== 'eq') (ops[k].op === 'del' ? dels : inss).push(ops[k++]);
    const said = inss.map((o) => spoken[o.t]);
    const wrote = dels.map((o) => script[o.s]);
    if (dels.length && inss.length) {
      changed.push({ script: writtenWords(wrote), said: writtenWords(said), at: said[0].start, end: said[said.length - 1].end });
      // a changed word still anchors timing for its paragraph
      dels.forEach((o, x) => { matched[o.s] = said[Math.min(x, said.length - 1)]; });
    } else if (dels.length) {
      missing.push({ word: writtenWords(wrote), near: lastTime });
    } else {
      extra.push({ word: writtenWords(said), at: said[0].start, end: said[said.length - 1].end });
    }
  }
  const paras = [];
  for (let p = 0; p < paragraphs; p++) {
    const idx = script.map((t, i) => (t.para === p ? i : -1)).filter((i) => i >= 0);
    const hit = idx.map((i) => matched[i]).filter(Boolean);
    // counted the way the cue sheet counts (spokenWords), so the two paces agree
    const scriptWords = spokenWords(texts[p]);
    if (!hit.length) {
      paras.push({ paragraph: p + 1, words: scriptWords, start: null, end: null, seconds: null, wpm: null });
      continue;
    }
    const start = Math.min(...hit.map((t) => t.start));
    const end = Math.max(...hit.map((t) => t.end));
    const seconds = end - start;
    paras.push({ paragraph: p + 1, words: scriptWords, start, end, seconds, wpm: seconds > 0 ? Math.round((scriptWords * 60) / seconds) : null });
  }
  return { missing, extra, changed, paragraphs: paras, scriptWords: script.length, spokenWords: spoken.length };
}

const clock = (s) => (s == null ? '-' : `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`);

/** The script check as text. Times are seconds into the recording, said as such. */
export function formatCompare(r) {
  const lines = [`script ${r.scriptWords} words, spoken ${r.spokenWords} words`, '', `changed (${r.changed.length})`];
  for (const c of r.changed) lines.push(`  recording ${clock(c.at)}  script "${c.script}"  said "${c.said}"`);
  lines.push('', `missing from the voice (${r.missing.length})`);
  for (const m of r.missing) lines.push(`  after recording ${clock(m.near)}  "${m.word}"`);
  lines.push('', `extra in the voice (${r.extra.length})`);
  for (const e of r.extra) lines.push(`  recording ${clock(e.at)}  "${e.word}"`);
  lines.push('', 'pace per paragraph');
  for (const p of r.paragraphs) lines.push(`  ${String(p.paragraph).padStart(2)}  ${String(p.words).padStart(4)} words  ${p.seconds == null ? 'not found' : `${p.seconds.toFixed(1)} s  ${p.wpm} wpm  (recording ${clock(p.start)})`}`);
  return lines.join('\n');
}
