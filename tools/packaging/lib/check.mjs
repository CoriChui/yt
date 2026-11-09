// The packaging check, run before the owner uploads. It holds the rules from AGENTS.md (Disclosure,
// Privacy, Outward text) and the platform's own: no AI model or vendor name in the title, the description
// or the thumbnail text; the disclosure in the description and spoken before the close, never as the last
// words; no private word; no em-dash or stock phrase; the title within its limit; chapters the platform
// shows; an answer to the synthetic or altered content question; a 1280x720 thumbnail. Every problem
// names where it is. Pure: the CLI reads the files.
import fs from 'node:fs';
import path from 'node:path';

import { FOUNDATION_ROOT, makerName, runtimeName } from '../../core/lib/foundation.mjs';
import { expandHome } from '../../core/lib/project.mjs';
import { findEmDashes } from '../../core/lib/text-rules.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { leakHits, parseLeakWords } from '../../roughcut/lib/leak-words.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { chapterProblems } from './chapters.mjs';

export const THUMB = { width: 1280, height: 720 };

/** AI model and vendor names: packaging.vendorNames, privacy.blurWords, and the runtime and its maker (built, never written). */
export function vendorWords(config) {
  return [...new Set([...(config.packaging?.vendorNames ?? []), ...(config.privacy?.blurWords ?? []), runtimeName(), makerName()])];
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

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stockRe = (phrase) => new RegExp(`(^|[^a-z0-9])${escapeRe(phrase.toLowerCase()).replace(/'/g, "['’]")}(?=$|[^a-z0-9])`);

/** The text rules on one line of outward text. */
function lineProblems(where, line, { vendors, privacy, stock }) {
  const out = [];
  if (findEmDashes(line).length) out.push({ where, message: 'an em-dash; use a comma, brackets or two sentences' });
  const low = line.toLowerCase();
  for (const s of stock) if (stockRe(s).test(low)) out.push({ where, message: `a stock phrase ("${s}"); say it plainly` });
  const v = leakHits(line, vendors);
  if (v.length) out.push({ where, message: `names an AI model or vendor (${v.join(', ')}); "AI agents" is enough` });
  const p = leakHits(line, privacy);
  if (p.length) out.push({ where, message: `a private word (${p.join(', ')}); take it out` });
  return out;
}

/** The text rules on a field; a text of several lines names the line. */
function textProblems(where, text, rules) {
  const lines = String(text ?? '').split('\n');
  if (lines.length === 1) return lineProblems(where, lines[0], rules);
  return lines.flatMap((l, i) => lineProblems(`${where} line ${i + 1}`, l, rules));
}

const flat = (s) => String(s ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const tokens = (s) => String(s ?? '').toLowerCase().replace(/[‘’']/g, '').match(/[a-z0-9]+/g) ?? [];

/** Where the spoken disclosure is in the cut's voice lines, by timeline time. */
function spokenProblems(raw, config, closeSec) {
  const spoken = config.disclosure?.spoken;
  if (!spoken) return [{ where: 'video.json', message: 'no disclosure.spoken; the owner approves the spoken wording per video' }];
  const read = readCut(raw, { config });
  const starts = timelineStarts(read);
  const said = raw.beats.flatMap((b, i) => tokens(b.voice).map((w) => ({ w, i })));
  const want = tokens(spoken);
  let at = -1;
  for (let k = 0; k + want.length <= said.length && at < 0; k++) if (want.every((w, j) => said[k + j].w === w)) at = k;
  if (at < 0) return [{ where: 'voice', message: "the spoken disclosure from video.json is in no beat's voice line; say it before the close" }];
  const i = said[at].i;
  const beat = `beat ${i + 1}${raw.beats[i].label ? ` "${raw.beats[i].label}"` : ''} at ${fmtTimeline(starts[i].start)}`;
  const closeAt = starts.at(-1).end - closeSec;
  const out = [];
  if (starts[i].start >= closeAt - 1e-6) out.push({ where: 'voice', message: `${beat}: the disclosure is spoken in the last ${closeSec} s; move it before ${fmtTimeline(Math.max(0, closeAt))}` });
  if (at + want.length === said.length) out.push({ where: 'voice', message: `${beat}: the disclosure is the last thing said; end on the artifact instead` });
  return out;
}

/**
 * upload: packaging/upload.json. description: the description file's text, or null when it is missing.
 * cut: the raw cut list. thumbnail: { width, height } of the image, or null when it is missing. privacy:
 * the owner's private words. Returns [{ where, message }], empty when the set may go up.
 */
export function checkPackaging({ upload, description, cut, config, thumbnail, privacy = [] }) {
  const pk = config.packaging ?? {};
  const rules = { vendors: vendorWords(config), privacy, stock: pk.stockPhrases ?? [] };
  const out = [];
  const title = String(upload.title ?? '');
  if (!title.trim()) out.push({ where: 'title', message: 'empty' });
  else if (title.length > (pk.titleMax ?? 60)) out.push({ where: 'title', message: `${title.length} characters; the limit is ${pk.titleMax ?? 60}` });
  out.push(...textProblems('title', title, rules));

  if (description == null) out.push({ where: 'description', message: `no ${upload.description ?? 'description file'} next to upload.json` });
  else {
    out.push(...textProblems('description', description, rules));
    if (!config.disclosure?.description) out.push({ where: 'video.json', message: 'no disclosure.description; the owner approves the wording per video' });
    else if (!flat(description).includes(flat(config.disclosure.description))) out.push({ where: 'description', message: 'the disclosure from video.json is not in it; paste it as written there' });
  }

  out.push(...spokenProblems(cut, config, pk.closeSec ?? 20));

  if (typeof upload.thumbnailText !== 'string') out.push({ where: 'upload.json', message: 'no thumbnailText (the words on the thumbnail, "" for none)' });
  else out.push(...textProblems('thumbnail text', upload.thumbnailText, rules));
  if (!thumbnail) out.push({ where: 'thumbnail', message: `no ${upload.thumbnail ?? 'thumbnail file'} next to upload.json` });
  else if (thumbnail.width !== THUMB.width || thumbnail.height !== THUMB.height) out.push({ where: 'thumbnail', message: `${thumbnail.width}x${thumbnail.height}; the platform wants ${THUMB.width}x${THUMB.height}` });

  if (!Array.isArray(upload.chapters)) out.push({ where: 'upload.json', message: 'no chapters; run yt packaging chapters --write' });
  else {
    const total = timelineStarts(readCut(cut, { config })).at(-1).end;
    out.push(...chapterProblems(upload.chapters, total).map((message) => ({ where: 'chapters', message })));
    upload.chapters.forEach((c, k) => out.push(...textProblems(`chapter ${k + 1}`, c, rules)));
  }

  if (!String(upload.pinned ?? '').trim()) out.push({ where: 'upload.json', message: 'no pinned question' });
  else out.push(...textProblems('pinned', upload.pinned, rules));

  const syn = upload.synthetic;
  if (!syn || syn.answer == null) out.push({ where: 'upload.json', message: 'no answer to the synthetic or altered content question (synthetic: { answer: "yes" or "no", why })' });
  else {
    if (!['yes', 'no'].includes(syn.answer)) out.push({ where: 'upload.json', message: 'synthetic.answer must be "yes" or "no"' });
    if (!String(syn.why ?? '').trim()) out.push({ where: 'upload.json', message: "synthetic.why: say why, in the owner's words" });
  }
  return out;
}
