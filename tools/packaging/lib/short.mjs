// The packaging of a Short: shorts/<name>/packaging.json. A Short has no thumbnail, chapters or pinned question; it has a
// title, one or two plain lines naming the model and what it built, a link, 3 to 6 hashtags and the answer to the synthetic
// content question. The text rules are the long video's (lineProblems), and so is the disclosure rule. Pure: the CLI reads
// the files. Counts come from config packaging.short (owner research 2026-11-30, 38 similar Shorts; no dates line).
import { validate } from '../../core/lib/validate.mjs';
import { lineProblems, shownRules, syntheticBeats, titleStyleWarnings } from './check.mjs';

export const SHORT_PACKAGING = 'packaging.json';

const HASHTAG = /^#[\p{L}\p{N}_]+$/u;
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_LINE = new RegExp(`\\b\\d{4}-\\d{2}-\\d{2}\\b|\\b\\d{1,2}[./]\\d{1,2}[./]\\d{2,4}\\b|\\b${MONTH}\\.? \\d{1,2}\\b|\\b\\d{1,2} ${MONTH}\\b|^(?:recorded|filmed|shot|made) (?:on|in)\\b`, 'i');

/** The description text of a Short: intro lines, credits, the link, then the hashtags. Ends with a newline. */
export function shortDescription(doc) {
  const parts = [(doc.intro ?? []).join('\n')];
  if ((doc.credits ?? []).length) parts.push(doc.credits.join('\n'));
  parts.push(doc.link, (doc.hashtags ?? []).join(' '));
  return `${parts.join('\n\n')}\n`;
}

const lines = (where, arr, rules) => arr.flatMap((l, i) => lineProblems(`${where} line ${i + 1}`, l, rules));

/**
 * The problems in a Short's packaging file, as [{ where, message }]; empty when it may go up. doc: the parsed file, or
 * null when there is none. cut: the Short's raw cut list (beats marked `synthetic`). privacy: the owner's private words.
 */
export function checkShortPackaging({ doc, cut, config, privacy = [] }) {
  const file = SHORT_PACKAGING;
  if (doc == null) return [{ where: file, message: `no file; write shorts/<name>/${file} (schema/short-packaging.schema.json)` }];
  const shape = validate('short-packaging', doc);
  if (shape.length) return shape.map((m) => ({ where: file, message: m.replace(/^short-packaging\.json: /, '').replace(/^packaging\.json: /, '') }));
  const cfg = config.packaging?.short ?? {};
  const rules = shownRules(config, privacy);
  const out = [];

  const title = doc.title;
  const titleMax = cfg.titleMax ?? config.packaging?.titleMax ?? 60;
  if (!title.trim()) out.push({ where: 'title', message: 'empty' });
  else if (title.length > titleMax) out.push({ where: 'title', message: `${title.length} characters; the limit is ${titleMax}` });
  out.push(...lineProblems('title', title, rules));

  const max = cfg.introLinesMax ?? 2;
  if (!doc.intro.length) out.push({ where: 'intro', message: 'no lines; name the model and what it built in one or two plain lines' });
  else if (doc.intro.length > max) out.push({ where: 'intro', message: `${doc.intro.length} lines; the limit is ${max}` });
  doc.intro.forEach((l, i) => {
    if (!l.trim()) out.push({ where: `intro line ${i + 1}`, message: 'empty' });
    else if (DATE_LINE.test(l)) out.push({ where: `intro line ${i + 1}`, message: 'a dates line; a Short description carries none' });
  });
  out.push(...lines('intro', doc.intro, rules));
  out.push(...lines('credits', doc.credits ?? [], rules));

  if (!doc.link.trim()) out.push({ where: 'link', message: 'empty' });
  else if (!/^https:\/\/\S+$/.test(doc.link)) out.push({ where: 'link', message: 'not an https address' });

  const lo = cfg.hashtagsMin ?? 3;
  const hi = cfg.hashtagsMax ?? 6;
  if (doc.hashtags.length < lo || doc.hashtags.length > hi) out.push({ where: 'hashtags', message: `${doc.hashtags.length}; want ${lo} to ${hi}` });
  const seen = new Map();
  doc.hashtags.forEach((h, i) => {
    const n = i + 1;
    if (!HASHTAG.test(h)) {
      out.push({ where: `hashtag ${n}`, message: `"${h}" must start with # and hold letters, digits or underscores` });
      return;
    }
    const key = h.toLowerCase();
    if (seen.has(key)) out.push({ where: `hashtag ${n}`, message: `repeats ${seen.get(key)}` });
    else seen.set(key, h);
    out.push(...lineProblems(`hashtag ${n}`, h.slice(1), rules));
  });

  const syn = doc.synthetic;
  if (syn.answer == null) out.push({ where: file, message: 'no answer to the synthetic or altered content question (synthetic: { answer: "yes" or "no", why })' });
  else {
    if (!['yes', 'no'].includes(syn.answer)) out.push({ where: file, message: 'synthetic.answer must be "yes" or "no"' });
    if (!String(syn.why ?? '').trim()) out.push({ where: file, message: "synthetic.why: say why, in the owner's words" });
    const marked = syn.answer === 'no' ? syntheticBeats(cut, config) : '';
    if (marked) out.push({ where: file, message: `synthetic.answer is "no", but the cut marks realistic AI media: ${marked}; answer "yes" and tick the box at upload` });
  }
  return out;
}

/** Creator-advice warnings on the title (shouting words, exclamation marks). Never errors. */
export function shortPackagingWarnings({ doc, config }) {
  return titleStyleWarnings('title', doc?.title, config.packaging?.candidates ?? {});
}
