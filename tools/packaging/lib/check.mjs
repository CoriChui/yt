// The packaging check, run before the owner uploads. It holds the rules from AGENTS.md (Disclosure,
// Privacy, Outward text) and the platform's own: no AI model or vendor name in the title, the description
// or the thumbnail text (unless the video.json carries the owner's packaging.allowModelName exception); no private word; no em-dash or stock phrase; the title within its limit; chapters the platform
// shows, in the description where it reads them; the same rules on the text read off the thumbnail; an answer to the synthetic or altered content question; a 1280x720 thumbnail. Every problem
// names where it is. Beats marked `synthetic` get a warning, and fail only with the upload answer "no". Pure: the CLI reads the files.
import fs from 'node:fs';
import path from 'node:path';

import { FOUNDATION_ROOT, makerName, runtimeName } from '../../core/lib/foundation.mjs';
import { expandHome } from '../../core/lib/project.mjs';
import { findEmDashes } from '../../core/lib/text-rules.mjs';
import { isAiHeadline } from '../../hook/lib/score.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { footageProblems } from '../../roughcut/lib/footage-dates.mjs';
import { musicIndexNote, musicNotes, musicRoots } from '../../audio/lib/mixcheck.mjs';
import { musicSettings } from '../../audio/lib/music-library.mjs';
import { leakFlat, leakHits, leakKey, parseLeakWords } from '../../roughcut/lib/leak-words.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { chapterProblems, parseChapter } from './chapters.mjs';
import { foldTerms } from './fold.mjs';
import { notRead } from '../../motion/check.mjs';

export const THUMB = { width: 1280, height: 720 };

export { musicNotes };

/**
 * Subscription music in the cut (the same notes yt audio mixcheck prints): { notes, problems: [{ where: 'music', message }] }.
 * The notes never block. A problem comes only when audio.music.subscriptionUntil is set and today is after it.
 * entries: the music index's entries, or null when the index can't be loaded (then a cut with music gets one note saying
 * so, `why` naming the reason); today: YYYY-MM-DD or a Date. A cue file under the music library or the sound library's
 * inbox/epidemic/ that the index does not name counts as subscription music; base: the folder relative media paths read from.
 */
export function musicCheck({ cut, config, entries, today, why = 'there is no music index', base }) {
  if (entries === null || entries === undefined) {
    const hasMusic = Array.isArray(cut?.music) && cut.music.length > 0;
    return { notes: hasMusic ? [musicIndexNote(why)] : [], problems: [] };
  }
  const r = musicNotes({ cut, entries, today, until: musicSettings(config).subscriptionUntil, roots: musicRoots(config), base });
  return { notes: r.notes, problems: r.problems.map((message) => ({ where: 'music', message })) };
}

/** AI model and vendor names: packaging.vendorNames, privacy.blurWords, and the runtime and its maker (built, never written). */
export function vendorWords(config) {
  return [...new Set([...(config.packaging?.vendorNames ?? []), ...(config.privacy?.blurWords ?? []), runtimeName(), makerName()])];
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The vendor words seen in a text. A word matches as a whole word, or with a version glued on ("GPT4o"). The
 * runtime and maker names (glued) also match inside another word ("<Name>Code"). When a longer name matches
 * ("Opus 5.5"), the shorter one inside it ("Opus") is not named again.
 */
export function vendorHits(text, words, glued = [runtimeName(), makerName()]) {
  const t = Array.isArray(text) ? text.join(' ') : String(text);
  const spaced = ` ${leakFlat(t)} `;
  const joined = spaced.replace(/ /g, '');
  const whole = new Set(leakHits(t, words));
  const gluedKeys = new Set(glued.map(leakKey));
  const hits = words.filter((w) => {
    if (whole.has(w)) return true;
    const k = leakKey(w);
    if (!k || !/^[a-z0-9 ]+$/.test(k)) return false;
    if (new RegExp(` ${escapeRe(k)}\\d`).test(spaced)) return true;
    return gluedKeys.has(k) && joined.includes(k.replace(/ /g, ''));
  });
  const keys = hits.map(leakKey);
  return hits.filter((w, i) => !keys.some((k, j) => j !== i && k !== keys[i] && ` ${k} `.includes(` ${keys[i]} `)));
}

const inside = (p, dir) => p === dir || p.startsWith(dir + path.sep);

/** The owner's private words (packaging.privacyWordsFile, a file outside any repo): { words, problem }. */
export function privacyWords(config, { root, foundation = FOUNDATION_ROOT }) {
  const f = config.packaging?.privacyWordsFile;
  if (!f) return { words: [], problem: 'packaging.privacyWordsFile is not set: point it at your list of private words (a file outside the repo) so the check can look for them' };
  const p = path.resolve(root, expandHome(f));
  if (inside(p, path.resolve(root)) || inside(p, path.resolve(foundation))) return { words: [], problem: `packaging.privacyWordsFile ${p} is inside the repo; keep the list outside it` };
  if (!fs.existsSync(p)) return { words: [], problem: `packaging.privacyWordsFile is ${p}, but there is no such file` };
  return { words: parseLeakWords(fs.readFileSync(p, 'utf8')), problem: null };
}

const stockRe = (phrase) => new RegExp(`(^|[^a-z0-9])${escapeRe(phrase.toLowerCase()).replace(/'/g, "['’]")}(?=$|[^a-z0-9])`);

/** The text rules on one line of outward text. */
export function lineProblems(where, line, { vendors, privacy, stock }) {
  const out = [];
  if (findEmDashes(line).length) out.push({ where, message: 'an em-dash; use a comma, brackets or two sentences' });
  const low = line.toLowerCase();
  for (const s of stock) if (stockRe(s).test(low)) out.push({ where, message: `a stock phrase ("${s}"); say it plainly` });
  const v = vendorHits(line, vendors);
  if (v.length) out.push({ where, message: `names an AI model or vendor (${v.join(', ')}); "AI agents" is enough` });
  const p = leakHits(line, privacy);
  if (p.length) out.push({ where, message: `a private word (${p.join(', ')}); take it out` });
  return out;
}

/**
 * The rules the shown text is held to (title, description, chapters, thumbnail words): vendor names drop out under the owner's
 * model name exception (local: the video's own video.json as written). `privacy`: the owner's private words.
 */
export function shownRules(config, local, privacy = []) {
  const rules = { vendors: vendorWords(config), privacy, stock: config.packaging?.stockPhrases ?? [] };
  return modelNameException(config, local).note ? { ...rules, vendors: [] } : rules;
}

/** The text rules on a field; a text of several lines names the line. */
function textProblems(where, text, rules) {
  const lines = String(text ?? '').split('\n');
  if (lines.length === 1) return lineProblems(where, lines[0], rules);
  return lines.flatMap((l, i) => lineProblems(`${where} line ${i + 1}`, l, rules));
}

export const flat = (s) => String(s ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const tokens = (s) => String(s ?? '').toLowerCase().replace(/[‘’']/g, '').match(/[a-z0-9]+/g) ?? [];

/** The beats marked `synthetic`, each as 'beat N "Label" at <timeline time> (what)', joined by "; ". "" when none. */
function syntheticBeats(cut, config) {
  const marked = (cut?.beats ?? []).map((b, i) => ({ b, i })).filter(({ b }) => typeof b?.synthetic === 'string' && b.synthetic.trim());
  if (!marked.length) return '';
  const starts = timelineStarts(readCut(cut, { config }));
  return marked.map(({ b, i }) => `beat ${i + 1}${b.label ? ` "${b.label}"` : ''} at ${fmtTimeline(starts[i].start)} (${b.synthetic.trim()})`).join('; ');
}

/**
 * Beats marked `synthetic` (realistic AI-made media a viewer could take for real): one warning naming each
 * beat at its timeline time and what is synthetic, or none. The owner ticks the platform's box at upload,
 * and nothing goes in the voice or the description for it. checkPackaging fails when the answer is "no".
 */
export function syntheticWarnings(cut, config) {
  const what = syntheticBeats(cut, config);
  return what ? [`tick 'Altered or synthetic content' in YouTube Studio at upload: ${what}`] : [];
}

/** The chapter lines in the description (the platform reads chapters there), checked, and upload.chapters found in them. */
function descriptionChapters(description, upload, total) {
  const lines = String(description).split('\n').map((l) => l.trim()).filter((l) => parseChapter(l));
  const where = 'description chapters';
  if (!lines.length) return [{ where, message: 'none; the platform reads chapters from the description: paste the chapter lines from upload.json into it' }];
  const out = chapterProblems(lines, total).map((message) => ({ where, message }));
  const flatLine = (l) => flat(l);
  for (const c of Array.isArray(upload.chapters) ? upload.chapters : []) {
    if (!lines.some((l) => flatLine(l) === flatLine(c))) out.push({ where, message: `"${c}" from upload.json is not in the description; paste the chapter lines as they are there` });
  }
  return out;
}

/** The rules on the text read off the thumbnail image, and any word there that thumbnailText does not list. */
function imageProblems(lines, thumbnailText, rules) {
  const where = 'thumbnail image';
  const text = lines.join(' ');
  const out = lineProblems(where, text, rules);
  const listed = new Set(tokens(thumbnailText));
  const extra = [...new Set(tokens(text).filter((w) => !listed.has(w)))];
  if (extra.length) out.push({ where, message: `words on the image that thumbnailText does not list (${extra.join(', ')}); list every word on the image there` });
  return out;
}

/**
 * The owner's per-video exception to the model and vendor name rule. config: the merged config; local: the video's own
 * video.json as written. The exception counts only when that file carries it exactly as the merged config does, so one
 * set in the foundation defaults is refused. Returns { note, problem }: the note (with the owner's why and date) is
 * printed on every run; a problem keeps the rule and fails the check.
 */
export function modelNameException(config, local) {
  const a = config.packaging?.allowModelName;
  if (a === undefined) return { note: null, problem: null };
  const own = local?.packaging?.allowModelName;
  if (own === undefined || JSON.stringify(own) !== JSON.stringify(a)) {
    return { note: null, problem: "set outside this video's own video.json (the foundation defaults or another layer); only the owner adds it, in the video's video.json, so the rule stays" };
  }
  const why = String(a?.why ?? '').trim();
  const date = String(a?.date ?? '').trim();
  if (!why || !date) return { note: null, problem: "needs the owner's words in why and the day in date, so the rule stays" };
  return { note: `model and vendor names allowed in the title, description, chapters and thumbnail by the owner's exception of ${date}: "${why}"`, problem: null };
}

/**
 * The owner's per-video exception to R35 (a title that opens with AI as the headline), read the same way as the model name
 * exception: only from the video's own video.json. Returns { note, problem }.
 */
export function aiHeadlineException(config, local) {
  const a = config.packaging?.allowAiHeadline;
  if (a === undefined) return { note: null, problem: null };
  const own = local?.packaging?.allowAiHeadline;
  if (own === undefined || JSON.stringify(own) !== JSON.stringify(a)) {
    return { note: null, problem: "packaging.allowAiHeadline: set outside this video's own video.json; only the owner adds it there, so the R35 warning stays" };
  }
  const why = String(a?.why ?? '').trim();
  const date = String(a?.date ?? '').trim();
  if (!why || !date) return { note: null, problem: "packaging.allowAiHeadline: needs the owner's words in why and the day in date, so the R35 warning stays" };
  return { note: `AI as the title headline allowed (R35) by the owner's exception of ${date}: "${why}"`, problem: null };
}

/**
 * upload: packaging/upload.json. description: the description file's text, or null when it is missing.
 * cut: the raw cut list. thumbnail: { width, height } of the image, or null when it is missing. privacy:
 * the owner's private words. thumbnailOcr: the text lines read off the thumbnail image (null: not read). local: the
 * video's own video.json as written (for the model name exception).
 * Returns [{ where, message }], empty when the set may go up.
 */
/** The share of the thumbnail's words (folded, generic words left out) that are also in the title; 0 for a thumbnail with no words. */
export function thumbnailRepeat(words, title, genericWords = []) {
  const w = foldTerms(words, genericWords);
  if (!w.length) return 0;
  const inTitle = new Set(foldTerms(title, genericWords));
  return w.filter((t) => inTitle.has(t)).length / w.length;
}

const repeatMessage = (where, share, words, titleWhere, genericWords, title) => {
  const inTitle = new Set(foldTerms(title, genericWords));
  const hit = foldTerms(words, genericWords).filter((t) => inTitle.has(t));
  return `${where}: ${Math.round(share * 100)}% of its words are in ${titleWhere} (${hit.join(', ')}); let the picture say what the title does not (R10)`;
};

/** R123: no shouting words and no exclamation mark in a title. Returns warning lines that start with `where`. */
export function titleStyleWarnings(where, title, cfg = {}) {
  const min = cfg.capsMinLetters ?? 4;
  const allow = new Set((cfg.capsAllow ?? []).map((w) => w.toUpperCase()));
  const out = [];
  for (const w of String(title ?? '').match(/\p{L}+/gu) ?? []) {
    if (w.length >= min && w === w.toUpperCase() && w !== w.toLowerCase() && !allow.has(w)) out.push(`${where}: "${w}" in capitals; write it in normal case (R123)`);
  }
  if (String(title ?? '').includes('!')) out.push(`${where}: an exclamation mark; let the words carry it (R123)`);
  return out;
}

/** Warnings on the upload that are creator advice, never errors (R10 thumbnail words repeat the title). */
export function packagingWarnings({ upload, config, local }) {
  const cfg = config.packaging?.candidates ?? {};
  const out = [];
  const share = thumbnailRepeat(upload.thumbnailText, upload.title, cfg.genericWords);
  if (share >= (cfg.thumbnailRepeatShare ?? 0.5)) out.push(repeatMessage('thumbnail', share, upload.thumbnailText, 'the title', cfg.genericWords, upload.title));
  out.push(...titleStyleWarnings('title', upload.title, cfg));
  // R35: ride a known thing, not the AI. The same pattern the hook score and the pitch check use.
  const ai = aiHeadlineException(config, local);
  if (ai.problem) out.push(ai.problem);
  if (!ai.note && isAiHeadline(String(upload.title ?? ''), config.hook?.aiHeadline?.pattern)) {
    out.push('title: opens with AI as the headline; ride the known thing and put the AI after it (R35)');
  }
  return out;
}

/**
 * R12: the thumbnail words must read back from the 320x180 copy a phone's list shows. `small` is what OCR made of that copy:
 * { lines, problem }. When OCR could not run it warns; it never passes silently. A thumbnail with no words has nothing to read.
 */
export function phoneSizeWarnings(thumbnailText, small, minTextPx = 12) {
  const words = String(thumbnailText ?? '').split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (!small || small.lines == null) return [`thumbnail not read at phone size (${small?.problem ?? 'no OCR result'}); check it by eye at 320x180 (R12)`];
  const texts = small.lines.map((l) => (typeof l === 'string' ? l : l.text));
  const missing = notRead(words, texts);
  if (missing.length) return [`thumbnail words not read at phone size (320x180): ${missing.join(', ')}; make them bigger or fewer (R12)`];
  // OCR reads text a person can't at this size, so a line holding thumbnail words must also be tall enough.
  const wanted = new Set(words.map((w) => w.toLowerCase()));
  const out = [];
  for (const l of small.lines) {
    if (typeof l === 'string' || !l.box) continue;
    const px = Math.round(l.box[3] * THUMB.height / 4);
    const hit = l.text.toLowerCase().split(/\s+/).some((w) => wanted.has(w));
    if (hit && px < minTextPx) out.push(`thumbnail text too small at phone size (320x180): "${l.text}" is ${px} px high, under ${minTextPx}; make it bigger (R12)`);
  }
  return out;
}

export function checkPackaging({ upload, description, cut, config, thumbnail, privacy = [], thumbnailOcr = null, footageDates = null, local }) {
  const pk = config.packaging ?? {};
  const rules = { vendors: vendorWords(config), privacy, stock: pk.stockPhrases ?? [] };
  // with the owner's exception the vendor words drop out of the title, description, chapters and thumbnail; the pinned
  // question and every other rule stay
  const exception = modelNameException(config, local);
  const shown = shownRules(config, local, privacy);
  const out = [];
  if (exception.problem) out.push({ where: 'packaging.allowModelName', message: exception.problem });
  const title = String(upload.title ?? '');
  if (!title.trim()) out.push({ where: 'title', message: 'empty' });
  else if (title.length > (pk.titleMax ?? 60)) out.push({ where: 'title', message: `${title.length} characters; the limit is ${pk.titleMax ?? 60}` });
  out.push(...textProblems('title', title, shown));

  if (description == null) out.push({ where: 'description', message: `no ${upload.description ?? 'description file'} next to upload.json` });
  else out.push(...textProblems('description', description, shown));

  // a recording from another day than the story is said in the voice or the description (a warning in yt cut honesty, an error here)
  if (footageDates) out.push(...footageProblems(cut, { config, dates: footageDates, description }).map((message) => ({ where: 'footage dates', message: message.replace(/^footage dates: /, '') })));

  if (typeof upload.thumbnailText !== 'string') out.push({ where: 'upload.json', message: 'no thumbnailText (the words on the thumbnail, "" for none)' });
  else {
    out.push(...textProblems('thumbnail text', upload.thumbnailText, shown));
    if (Array.isArray(thumbnailOcr)) out.push(...imageProblems(thumbnailOcr, upload.thumbnailText, shown));
  }
  if (!thumbnail) out.push({ where: 'thumbnail', message: `no ${upload.thumbnail ?? 'thumbnail file'} next to upload.json` });
  else if (thumbnail.width !== THUMB.width || thumbnail.height !== THUMB.height) out.push({ where: 'thumbnail', message: `${thumbnail.width}x${thumbnail.height}; the platform wants ${THUMB.width}x${THUMB.height}` });

  const total = timelineStarts(readCut(cut, { config })).at(-1).end;
  if (description != null) out.push(...descriptionChapters(description, upload, total));
  if (!Array.isArray(upload.chapters)) out.push({ where: 'upload.json', message: 'no chapters; run yt packaging chapters --write' });
  else {
    out.push(...chapterProblems(upload.chapters, total).map((message) => ({ where: 'chapters', message })));
    upload.chapters.forEach((c, k) => out.push(...textProblems(`chapter ${k + 1}`, c, shown)));
  }

  if (!String(upload.pinned ?? '').trim()) out.push({ where: 'upload.json', message: 'no pinned question' });
  else out.push(...textProblems('pinned', upload.pinned, rules));

  const syn = upload.synthetic;
  if (!syn || syn.answer == null) out.push({ where: 'upload.json', message: 'no answer to the synthetic or altered content question (synthetic: { answer: "yes" or "no", why })' });
  else {
    if (!['yes', 'no'].includes(syn.answer)) out.push({ where: 'upload.json', message: 'synthetic.answer must be "yes" or "no"' });
    if (!String(syn.why ?? '').trim()) out.push({ where: 'upload.json', message: "synthetic.why: say why, in the owner's words" });
    // a "yes" with no marked beat is fine: the owner may know of media the cut does not mark
    const marked = syn.answer === 'no' ? syntheticBeats(cut, config) : '';
    if (marked) out.push({ where: 'upload.json', message: `synthetic.answer is "no", but the cut marks realistic AI media: ${marked}; answer "yes" and tick the box at upload` });
  }
  return out;
}
