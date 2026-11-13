// QA rules about words. Pure functions of the cut's data; the word lists come from config.
//   banned-design-word   a word from story.bannedWords in the text a motion shot draws
//   banned-voice-word    the same list in a beat's voice line
//   illustration-label   a beat marked as an illustration (evidence "illustration" in the cut list, or props.illustration
//                        on its motion shot) says so in a line on screen or in the voice (words: qa.illustration.words)
//   quote-source        a Quote shot without who said it and where the words are copied from (props.who, props.source)
// A shot's props.verbatim lists the dotted paths of text that is quoted as it was written; those are exempt from the word list.
// All three are warnings; qa.severity can promote one.

import { standInHeading } from '../../motion/lib/standin.mjs';

const SKIP_KEYS =new Set(['file', 'source', 'image', 'frames', 'trace', 'src', 'video', 'color', 'kind', 'composition', 'id']);
const escape = (w) => String(w).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/** A regex for whole words (a plural s allowed) or phrases, or null for an empty list. */
function wordsRegex(words) {
  const list = (words ?? []).filter((w) => String(w).trim());
  return list.length ? new RegExp(`(?<![A-Za-z0-9])(${list.map(escape).join('|')})s?(?![A-Za-z0-9])`, 'i') : null;
}

/** The listed word in one string as it is written there, or null. */
export function bannedIn(text, words) {
  const m = wordsRegex(words)?.exec(String(text));
  return m ? m[0] : null;
}

/** Strings of a shot's props that carry a listed word: [{ path, text, word }]. */
export function bannedInShot(shot, words) {
  if (!wordsRegex(words)) return [];
  const exempt = new Set(shot.props?.verbatim ?? []);
  // a Quote scene's words are quoted as they were written, so they are exempt without being listed
  const quoted = (p) => shot.composition === 'Quote' && (p === 'text' || p.startsWith('highlight['));
  const out = [];
  const walk = (o, p) => {
    if (typeof o === 'string') {
      const w = bannedIn(o, words);
      if (w && !exempt.has(p) && !quoted(p)) out.push({ path: p, text: o, word: w });
    } else if (Array.isArray(o)) o.forEach((v, i) => walk(v, `${p}[${i}]`));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!SKIP_KEYS.has(k) && k !== 'verbatim') walk(v, p ? `${p}.${k}` : k);
  };
  walk(shot.props ?? {}, '');
  return out;
}

/** items: [{ beat, shot }], the motion shots with the number of the beat each draws. */
export function checkDesignWords(items, words) {
  const flags = [];
  for (const { beat, shot } of items) for (const h of bannedInShot(shot, words)) flags.push({ beat, rule: 'banned-design-word', severity: 'warn', evidence: `"${h.word}" is on the banned word list (story.bannedWords) and is in the designed text of shot ${shot.name} (${h.path || 'props'}): "${h.text.slice(0, 50)}". If it is a quote, list its path in the shot's props.verbatim` });
  return flags;
}

/** beats: [{ n, voice }]. */
export function checkVoiceWords(beats, words) {
  return beats.filter((b) => b.voice && bannedIn(b.voice, words)).map((b) => ({ beat: b.n, rule: 'banned-voice-word', severity: 'warn', evidence: `the voice line says "${bannedIn(b.voice, words)}", which is on the banned word list (story.bannedWords): "${b.voice.slice(0, 60)}"` }));
}

/** Strings a shot draws, without the mark itself. */
function drawn(props) {
  const out = [];
  const walk = (o, key) => {
    if (typeof o === 'string') {
      if (key !== 'illustration') out.push(o);
    } else if (Array.isArray(o)) o.forEach((v) => walk(v, key));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (!SKIP_KEYS.has(k)) walk(v, k);
  };
  walk(props ?? {}, '');
  return out;
}

/**
 * beats: [{ n, voice, evidence }]; items: [{ beat, shot }]; words: what counts as saying so. One flag per marked beat
 * whose own lines on screen and voice use none of them.
 */
export function checkIllustrations(beats, items, words) {
  const re = wordsRegex(words);
  const flags = [];
  for (const b of beats) {
    const mine = items.filter((x) => x.beat === b.n).map((x) => x.shot);
    const marked = b.evidence === 'illustration' || mine.some((s) => s.props?.illustration);
    if (!marked || !re) continue;
    // a StandIn scene writes its own heading ("STAND-IN, illustration: ..."), which is not in its props
    const headed = (s) => s.composition === 'StandIn' && re.test(standInHeading(s.props?.forWhat));
    if (re.test(b.voice ?? '') || mine.some((s) => headed(s) || drawn(s.props).some((t) => re.test(t)))) continue;
    flags.push({ beat: b.n, rule: 'illustration-label', severity: 'warn', evidence: `beat ${b.n} is marked as an illustration but no line on screen says so and the voice does not (one of: ${words.join(', ')}): put it in the graphic's own heading or in the voice` });
  }
  return flags;
}

/**
 * Quote shots (composition "Quote") need who said it and a source: where the words are copied from (a file, a log line,
 * a message id). Words with no record behind them are not a quote. items: [{ beat, shot }]; defaults: the motion list's
 * defaults by composition. An error, because a quote with no source cannot be checked against the record.
 */
export function checkQuoteSources(items, defaults = {}) {
  const flags = [];
  for (const { beat, shot } of items) {
    if (shot.composition !== 'Quote') continue;
    const p = { ...(defaults.Quote ?? {}), ...(shot.props ?? {}) };
    const missing = ['who', 'source'].filter((k) => typeof p[k] !== 'string' || !p[k].trim());
    if (missing.length) flags.push({ beat, rule: 'quote-source', severity: 'error', evidence: `${shot.name}: a Quote needs ${missing.map((k) => `props.${k}`).join(' and ')} (who said it, and where the words are copied from: a file, a log line, a message id)` });
  }
  return flags;
}
