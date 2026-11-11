// Caption cues from timed words: max 2 lines of 42 characters, 1 to 7 seconds, breaks at phrase ends.

export const LINE_MAX = 42;
export const DUR_MIN = 1;
export const DUR_MAX = 7;

const SENTENCE = /[.!?]["')\]]*$/;
const PHRASE = /[,;:–-]["')\]]*$/;

const textOf = (ws) => ws.map((w) => w.word).join(' ');

/** Split text into at most two lines of LINE_MAX, as even as possible, preferring a break after punctuation. Null if it can't fit. */
export function wrapLines(text, max = LINE_MAX) {
  if (text.length <= max) return [text];
  const ws = text.split(' ');
  let best = null;
  for (let i = 1; i < ws.length; i++) {
    const a = ws.slice(0, i).join(' ');
    const b = ws.slice(i).join(' ');
    if (a.length > max || b.length > max) continue;
    let score = Math.abs(a.length - b.length);
    if (SENTENCE.test(a)) score -= 12;
    else if (PHRASE.test(a)) score -= 6;
    if (!best || score < best.score) best = { score, lines: [a, b] };
  }
  return best ? best.lines : null;
}

const fits = (ws) => wrapLines(textOf(ws)) !== null && ws[ws.length - 1].end - ws[0].start <= DUR_MAX;

export function splitCaptions(words) {
  const cues = [];
  let cur = [];
  const close = (n = cur.length) => {
    const head = cur.slice(0, n);
    if (head.length) cues.push(head);
    cur = cur.slice(n);
  };
  for (const w of words) {
    if (cur.length && !fits([...cur, w])) {
      // Overflow: cut at the latest sentence end, else phrase end, if that leaves a cue worth showing.
      const worth = (n) => cur[n - 1].end - cur[0].start >= DUR_MIN && textOf(cur.slice(0, n)).length >= 14;
      let cut = 0;
      for (const re of [SENTENCE, PHRASE]) {
        for (let n = cur.length; n >= 1 && !cut; n--) if (re.test(cur[n - 1].word) && worth(n)) cut = n;
        if (cut) break;
      }
      close(cut || cur.length);
    }
    cur.push(w);
    const dur = cur[cur.length - 1].end - cur[0].start;
    if (SENTENCE.test(w.word) && dur >= DUR_MIN) close();
  }
  close();
  const out = cues.map((ws) => ({ start: ws[0].start, end: ws[ws.length - 1].end, lines: wrapLines(textOf(ws)) ?? [textOf(ws)] }));
  // Short cues stay up at least a second, as long as the next cue hasn't started.
  for (let i = 0; i < out.length; i++) {
    if (out[i].end - out[i].start < DUR_MIN) {
      const limit = i + 1 < out.length ? out[i + 1].start : Infinity;
      out[i].end = Math.min(out[i].start + DUR_MIN, limit);
    }
  }
  return out;
}

const pad = (n, l = 2) => String(n).padStart(l, '0');
export function srtTime(sec) {
  const ms = Math.round(sec * 1000);
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

export function toSrt(cues) {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.lines.join('\n')}\n`).join('\n');
}
