// Does the highlight on screen belong to the words being said? A shot that lights a line, spotlights a
// target or pops a card should do it while the voice is saying something about that thing. The check
// reads the caption timing (the pacing of the voice lines) and compares the words in each beat's highlight
// target with the words spoken while the beat is on screen. Words that can't match literally (a command
// line that stands for "its own tool") are named in the beat's `about` field, which is compared instead.

const STOP = new Set('a an and are as at be but by do did for from has have i in is it its it\'s my of on or so that the their then there this to was we what which who with you your'.split(' '));
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];

const clock = (s) => (typeof s === 'string' ? s : '').trim();

/** Content words of a text: lower case, small numerals as words, plural s dropped, filler words out. */
export function contentWords(text) {
  const out = new Set();
  for (let w of clock(text).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)) {
    if (/^\d+$/.test(w) && Number(w) <= 20) w = NUM[Number(w)];
    if (STOP.has(w) || w.length < 2) continue;
    out.add(w.length > 3 ? w.replace(/s$/, '') : w);
  }
  return out;
}

const seconds = (s) => {
  const m = /^(\d+):(\d+):(\d+)[,.](\d+)$/.exec(s.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + Number(`0.${m[4]}`) : NaN;
};

/** Captions from an .srt file: [{ from, to, text }]. */
export function readCaptions(srt) {
  return srt
    .trim()
    .split(/\n\s*\n/)
    .map((blk) => blk.split('\n'))
    .filter((l) => l.length >= 3 && l[1].includes('-->'))
    .map((l) => {
      const [a, b] = l[1].split('-->');
      return { from: seconds(a), to: seconds(b), text: l.slice(2).join(' ') };
    });
}

/** The caption lines that run for at least `min` seconds inside [from, to]. */
export function spokenDuring(caps, from, to, min = 0.4) {
  return caps.filter((c) => Math.min(c.to, to) - Math.max(c.from, from) >= min);
}

/**
 * beats: [{ n, label, start, end, fx, about }]. Returns warnings for beats whose highlight target shares
 * no content word with the voice during the beat (or with `about`, when the beat names what it is about).
 */
export function highlightVoice(beats, caps) {
  const out = [];
  for (const b of beats) {
    // a clock or a bare number has no words to compare
    const targets = [].concat(b.fx?.target ?? []).filter((t) => typeof t === 'string' && /[a-z]/i.test(t));
    if (!targets.length && !b.about) continue;
    const said = spokenDuring(caps, b.start, b.end);
    if (!said.length) continue; // silent stretch: nothing is being said over it
    const spoken = contentWords(said.map((c) => c.text).join(' '));
    const want = b.about ? contentWords(b.about) : new Set(targets.flatMap((t) => [...contentWords(t)]));
    if (!want.size) continue; // a clock or a file path has no words to compare
    if ([...want].some((w) => spoken.has(w))) continue;
    out.push({
      beat: b.n,
      rule: 'highlight-voice',
      severity: 'warn',
      evidence: `the highlight is on "${targets.join(' / ') || b.about}" but the voice says "${said.map((c) => c.text).join(' ')}"${b.about ? ` (about: ${b.about})` : ''}; retarget it, retime it, or name what it is about in the beat's "about"`,
    });
  }
  return out;
}

/**
 * When the words a highlight marks start being spoken, in seconds from `from` (a beat's start): the first
 * caption in [from, to] that holds one of the target's content words, and that word's place in the caption
 * (a caption's words are spread evenly over its time, the pacing the captions are made with). null when no
 * caption in the window has any of them.
 */
export function wordStart(caps, from, to, text) {
  const want = contentWords(text);
  if (!want.size) return null;
  let best = null;
  for (const c of spokenDuring(caps, from, to, 0.1)) {
    const ws = clock(c.text).split(/\s+/).filter(Boolean);
    const hits = ws.map((w, i) => ([...contentWords(w)].some((x) => want.has(x)) ? i : -1)).filter((i) => i >= 0);
    if (!hits.length) continue;
    const t = c.from + ((c.to - c.from) * hits[0]) / ws.length;
    // the caption with the most of the target's words wins; on a tie, the earlier one
    if (best === null || hits.length > best.n || (hits.length === best.n && t < best.t)) best = { t, n: hits.length };
  }
  return best === null ? null : Math.max(0, +(best.t - from).toFixed(2));
}

/**
 * When the words a highlight marks are spoken, as { start, end } in seconds from `from`: in the first caption of the
 * window that has any of the target's content words, from the first matching word's start to the last matching
 * word's end (a caption's words are spread evenly over its time). null when no caption has any of them.
 */
export function wordSpan(caps, from, to, text) {
  const want = contentWords(text);
  if (!want.size) return null;
  let best = null;
  for (const c of spokenDuring(caps, from, to, 0.1)) {
    const ws = clock(c.text).split(/\s+/).filter(Boolean);
    const idx = ws.map((w, i) => ([...contentWords(w)].some((x) => want.has(x)) ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) continue;
    const per = (c.to - c.from) / ws.length;
    const start = c.from + idx[0] * per;
    const end = c.from + (idx[idx.length - 1] + 1) * per;
    if (best === null || idx.length > best.n || (idx.length === best.n && start < best.start)) best = { start, end, n: idx.length };
  }
  return best === null ? null : { start: Math.max(0, +(best.start - from).toFixed(2)), end: Math.max(0, +(best.end - from).toFixed(2)) };
}

/**
 * Every beat's voice line must be the owner-approved one (approved: { beat label: line }). An approved line that
 * reverted, a line nobody approved and a beat with no approved line are all errors.
 */
export function checkApprovedVoice(beats, approved) {
  const out = [];
  const clip = (s) => (s.length > 70 ? `${s.slice(0, 67)}...` : s);
  for (const b of beats) {
    const have = (b.voice ?? '').trim();
    if (!have) continue;
    if (!Object.hasOwn(approved, b.label)) out.push({ beat: b.n, rule: 'voice-approved', severity: 'error', evidence: `the voice line "${clip(have)}" has no approved line for this beat; add it to the voice changes file and run yt voice approve` });
    else if (approved[b.label] !== have) out.push({ beat: b.n, rule: 'voice-approved', severity: 'error', evidence: `the voice line is not the approved one: it says "${clip(have)}", the approved line is "${clip(approved[b.label])}"` });
  }
  return out;
}

/** The QA rules that judge a voice the owner has not recorded or approved yet: a draft build (yt build --draft) warns on them. */
export const DRAFT_WARN_RULES = new Set(['voice-approved', 'reply-card-silent']);

/** The flags of a draft build: an error of a DRAFT_WARN_RULES rule becomes a warning marked "draft:". Every other flag is kept as it is. */
export function draftFlags(flags) {
  return flags.map((f) => (DRAFT_WARN_RULES.has(f.rule) && f.severity === 'error' ? { ...f, severity: 'warn', evidence: `draft: ${f.evidence}` } : f));
}
