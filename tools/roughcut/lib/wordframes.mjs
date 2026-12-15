// yt cut wordframes: for each voiced beat, the frame on screen at each key noun or verb of its line, and a cold judge that
// says whether that frame shows the word. Pure parts here (key words, frame times, cache hashes, prompt, reply); the command
// is roughcut/wordframes.mjs. docs/how-to/check-words-against-frames.md.
import crypto from 'node:crypto';

export const SHOWS = ['shows', 'partly', 'does not show'];
export const MAX_WORDS = 4;
export const BATCH = 8;
export const RULE = 'word-not-shown';

// words that are never a thing to see: function words, fillers, and verbs too bare to draw
const STOP = new Set(`a an the and or but so if then than that this these those there here it its it's i me my we us our you your he she they them their his her
is am are was were be been being do does did done have has had having will would can could should may might must shall not no yes
of to in on at by for from with as into onto over under about after before again just very really also too still even now then
what which who whom whose when where why how all any both each few more most other some such only own same
get gets got getting go goes going went gone make makes made making say says said saying let lets look looks looked see sees saw seen
like okay ok well oh yeah right back out up down off one two three four five six seven eight nine ten first next last
across through between start starts started starting begin began took take takes found need needs keep keeps seem seems try tries tried thing things stuff way ways bit lot lots kind sort time times`.split(/\s+/));

const clean = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, '');

/** The words of a line worth looking for on screen, in order, at most max: not a stop word, 4 letters or more or a number or a name. [{ word, index }] */
export function keyWords(line, max = MAX_WORDS) {
  const out = [];
  const tokens = String(line ?? '').split(/\s+/).filter(Boolean);
  tokens.forEach((raw, index) => {
    const word = clean(raw);
    if (!word) return;
    const low = word.toLowerCase().replace(/['’]s$/, '');
    const number = /\d/.test(word);
    const name = /^\p{Lu}/u.test(word) && index > 0 && !/[.!?]["')]?$/.test(tokens[index - 1]);
    if (!number && !name && (word.length < 4 || STOP.has(low))) return;
    if (STOP.has(low) && !number) return;
    if (!out.some((o) => o.word.toLowerCase() === low)) out.push({ word, index });
  });
  if (out.length <= max) return out;
  // keep the longest (the most specific), then restore the line's order
  const keep = new Set([...out].sort((a, b) => Number(/\d/.test(b.word)) - Number(/\d/.test(a.word)) || b.word.length - a.word.length || a.index - b.index).slice(0, max).map((o) => o.index));
  return out.filter((o) => keep.has(o.index));
}

/**
 * Per voiced beat the key words with their time. placed: placeVoiceOf's result; raw: the cut list; scriptWordTimes: (line, heardWords) => [{ word, start, end }].
 * previewBeats: reviewBeats' list ({ n, tlStart, len, pStart, pLen }). Returns [{ n, label, line, words: [{ word, tl, preview }] }], where tl is the timeline second
 * and preview the second in the preview video (kept inside the beat).
 */
export function planWordFrames({ raw, placed, previewBeats, scriptWordTimes, max = MAX_WORDS }) {
  const out = [];
  raw.beats.forEach((b, i) => {
    const line = String(b.voice ?? '').trim();
    const piece = placed.byBeat[i];
    const heard = placed.heard[i];
    if (!line || !piece || !heard?.length) return;
    const pb = previewBeats[i];
    const times = scriptWordTimes(line, heard);
    const keys = keyWords(line, max);
    const words = [];
    for (const k of keys) {
      const hit = times.find((t) => t.word.toLowerCase() === k.word.toLowerCase());
      if (!hit) continue;
      const tl = piece.toTimeline(hit.start);
      const rel = Math.min(Math.max(0, tl - pb.tlStart), Math.max(0, pb.len - 0.05));
      words.push({ word: k.word, tl: round3(tl), rel: round3(rel), preview: round3(pb.pStart + rel * (pb.pLen && pb.len ? pb.pLen / pb.len : 1)) });
    }
    if (words.length) out.push({ n: i + 1, label: b.label ?? '', line, words });
  });
  return out;
}

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * One beat's cache key: its line, its words with their time inside the beat (not on the timeline, so a beat that only moved keeps
 * its verdict) and a hash of the frames it is judged on (frames: one content hash per word, see frameHash). The whole preview's
 * stamp is not in it: that changes on every build.
 */
export const beatHash = (beat, frames) => crypto.createHash('sha256').update(JSON.stringify([beat.line, beat.words.map((w) => [w.word, w.rel ?? w.tl]), frames])).digest('hex').slice(0, 16);

export const SYSTEM = `You check a voice-over against the picture, cold. For each beat you get the spoken line and, for some words in it, one frame taken at the moment that word is said (the frames of a beat are tiles of one image, two columns, left to right then top to bottom). Say for each word whether that frame shows what the word names or does: "shows" (it is plainly on screen), "partly" (something close, or only a hint), or "does not show". Judge only the frame. A word that names an idea, a feeling or a connector rather than a thing or an action is "shows" when the picture is not at odds with it. Reply with only JSON: {"words":[{"beat":3,"word":"tanks","verdict":"shows"|"partly"|"does not show","why":"what the frame shows instead, in a few words"}]}.`;

/** The user text for a batch: each beat's line, then its words with the sheet (one per beat, in the order sent) and the tile of each frame (2 columns, left to right, top to bottom). */
export function batchPrompt(beats, firstSheet = 1) {
  return beats.map((b, k) => `Beat ${b.n}: "${b.line}"\n${b.words.map((w, j) => `- ${w.word} (at ${w.tl.toFixed(2)} s): image ${firstSheet + k}, tile ${j + 1}`).join('\n')}`).join('\n\n');
}

/** Verdicts from a reply: [{ beat, word, verdict, why }], only valid ones. */
export function parseReply(reply) {
  const list = Array.isArray(reply?.words) ? reply.words : [];
  return list.filter((x) => Number.isFinite(Number(x?.beat)) && typeof x?.word === 'string' && SHOWS.includes(x?.verdict)).map((x) => ({ beat: Number(x.beat), word: x.word, verdict: x.verdict, why: String(x.why ?? '') }));
}

/** Findings from verdicts: "partly" and "does not show" are findings (partly is a note, not shown as an error). [{ beat, label, rule, severity, evidence }] */
export function findings(beats, verdicts, { final = false } = {}) {
  const out = [];
  for (const b of beats) {
    for (const w of b.words) {
      const v = verdicts.find((x) => x.beat === b.n && x.word.toLowerCase() === w.word.toLowerCase());
      if (!v || v.verdict === 'shows') continue;
      out.push({ beat: b.n, label: b.label, rule: RULE, severity: v.verdict === 'does not show' ? (final ? 'error' : 'warning') : 'note', evidence: `"${w.word}" at ${w.tl.toFixed(2)} s: ${v.verdict}${v.why ? ` (${v.why})` : ''}` });
    }
  }
  return out;
}
