// The packaging check, run before the owner uploads. It holds the rules from AGENTS.md (Disclosure,
// Privacy, Outward text) and the platform's own: no AI model or vendor name in the title, the description
// or the thumbnail text; the disclosure in the description and spoken before the close, never as the last
// words; no private word; no em-dash or stock phrase; the title within its limit; chapters the platform
// shows, in the description where it reads them; the same rules on the text read off the thumbnail; an answer to the synthetic or altered content question; a 1280x720 thumbnail. Every problem
// names where it is. Pure: the CLI reads the files.
import fs from 'node:fs';
import path from 'node:path';

import { FOUNDATION_ROOT, makerName, runtimeName } from '../../core/lib/foundation.mjs';
import { expandHome } from '../../core/lib/project.mjs';
import { findEmDashes } from '../../core/lib/text-rules.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { footageProblems } from '../../roughcut/lib/footage-dates.mjs';
import { voicePieces } from '../../audio/lib/retime.mjs';
import { musicIndexNote, musicNotes, musicRoots } from '../../audio/lib/mixcheck.mjs';
import { musicSettings } from '../../audio/lib/music-library.mjs';
import { leakFlat, leakHits, leakKey, parseLeakWords } from '../../roughcut/lib/leak-words.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { chapterProblems, parseChapter } from './chapters.mjs';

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
function lineProblems(where, line, { vendors, privacy, stock }) {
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

/** The text rules on a field; a text of several lines names the line. */
function textProblems(where, text, rules) {
  const lines = String(text ?? '').split('\n');
  if (lines.length === 1) return lineProblems(where, lines[0], rules);
  return lines.flatMap((l, i) => lineProblems(`${where} line ${i + 1}`, l, rules));
}

const flat = (s) => String(s ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * True when the disclosure stands in the text as written: as whole lines, so nothing on its lines can change
 * what it says ("...are mine. Not." does not count). It may wrap over several lines.
 */
export function hasDisclosure(text, disclosure) {
  const want = flat(disclosure);
  const lines = String(text ?? '').split('\n').map(flat);
  for (let i = 0; i < lines.length; i++) {
    let got = '';
    for (let j = i; j < lines.length && lines[j] && got.length < want.length; j++) {
      got = got ? `${got} ${lines[j]}` : lines[j];
      if (got === want) return true;
    }
  }
  return false;
}
const tokens = (s) => String(s ?? '').toLowerCase().replace(/[‘’']/g, '').match(/[a-z0-9]+/g) ?? [];

/**
 * The timeline time word number k of beat i's voice line is said, from the timed voice (the same pieces the
 * voice track has): the k-th heard word inside the beat's span, or a share of the span when the words are
 * not given. null when the beat's line was not heard.
 */
function saidAt(raw, read, voice, i, k, n) {
  const pieces = voicePieces(raw, read, voice.spans, { lead: voice.lead, tail: voice.tail, joinGap: voice.joinGap });
  const p = pieces.find((x) => x.beat === i + 1);
  if (!p) return null;
  const inSpan = (voice.words ?? []).filter((w) => w.start >= p.from - 1e-6 && w.start <= p.to + 1e-6 && tokens(w.word).length);
  const sec = inSpan.length ? inSpan[Math.min(k, inSpan.length - 1)].start : p.from + ((p.to - p.from) * k) / Math.max(1, n);
  return p.toTimeline(sec);
}

/**
 * Where the spoken disclosure is in the cut's voice lines, by timeline time. voice: { spans, words, lead, tail }
 * once yt audio retime has timed the recording (spans placed on this cut); then the time is when its first
 * word is said, else the start of its beat.
 */
function spokenProblems(raw, config, closeSec, voice = null) {
  const spoken = config.disclosure?.spoken;
  if (!spoken) return [{ where: 'video.json', message: 'no disclosure.spoken; the owner approves the spoken wording per video' }];
  const read = readCut(raw, { config });
  const starts = timelineStarts(read);
  const said = raw.beats.flatMap((b, i) => tokens(b.voice).map((w, k) => ({ w, i, k })));
  const want = tokens(spoken);
  let at = -1;
  for (let k = 0; k + want.length <= said.length && at < 0; k++) if (want.every((w, j) => said[k + j].w === w)) at = k;
  if (at < 0) return [{ where: 'voice', message: "the spoken disclosure from video.json is in no beat's voice line; say it before the close" }];
  const i = said[at].i;
  const beat = `beat ${i + 1}${raw.beats[i].label ? ` "${raw.beats[i].label}"` : ''} at ${fmtTimeline(starts[i].start)}`;
  const closeAt = starts.at(-1).end - closeSec;
  const timed = voice ? saidAt(raw, read, voice, i, said[at].k, tokens(raw.beats[i].voice).length) : null;
  const out = [];
  if (timed != null) {
    if (timed >= closeAt - 1e-6) out.push({ where: 'voice', message: `${beat}: the disclosure is said at ${fmtTimeline(timed)}, in the last ${closeSec} s; move it before ${fmtTimeline(Math.max(0, closeAt))}` });
  } else if (starts[i].start >= closeAt - 1e-6) out.push({ where: 'voice', message: `${beat}: the disclosure is spoken in the last ${closeSec} s; move it before ${fmtTimeline(Math.max(0, closeAt))}` });
  if (at + want.length === said.length) out.push({ where: 'voice', message: `${beat}: the disclosure is the last thing said; end on the artifact instead` });
  return out;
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
 * upload: packaging/upload.json. description: the description file's text, or null when it is missing.
 * cut: the raw cut list. thumbnail: { width, height } of the image, or null when it is missing. privacy:
 * the owner's private words. thumbnailOcr: the text lines read off the thumbnail image (null: not read).
 * voice: { spans, words, lead, tail } once the voice is timed (spans placed on this cut), else null.
 * Returns [{ where, message }], empty when the set may go up.
 */
export function checkPackaging({ upload, description, cut, config, thumbnail, privacy = [], thumbnailOcr = null, voice = null, footageDates = null }) {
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
    else if (!hasDisclosure(description, config.disclosure.description)) out.push({ where: 'description', message: 'the disclosure from video.json is not in it on its own lines; paste it as written there, with nothing else on its lines' });
  }

  out.push(...spokenProblems(cut, config, pk.closeSec ?? 20, voice));
  // a recording from another day than the story is said in the voice or the description (a warning in yt cut honesty, an error here)
  if (footageDates) out.push(...footageProblems(cut, { config, dates: footageDates, description }).map((message) => ({ where: 'footage dates', message: message.replace(/^footage dates: /, '') })));

  if (typeof upload.thumbnailText !== 'string') out.push({ where: 'upload.json', message: 'no thumbnailText (the words on the thumbnail, "" for none)' });
  else {
    out.push(...textProblems('thumbnail text', upload.thumbnailText, rules));
    if (Array.isArray(thumbnailOcr)) out.push(...imageProblems(thumbnailOcr, upload.thumbnailText, rules));
  }
  if (!thumbnail) out.push({ where: 'thumbnail', message: `no ${upload.thumbnail ?? 'thumbnail file'} next to upload.json` });
  else if (thumbnail.width !== THUMB.width || thumbnail.height !== THUMB.height) out.push({ where: 'thumbnail', message: `${thumbnail.width}x${thumbnail.height}; the platform wants ${THUMB.width}x${THUMB.height}` });

  const total = timelineStarts(readCut(cut, { config })).at(-1).end;
  if (description != null) out.push(...descriptionChapters(description, upload, total));
  if (!Array.isArray(upload.chapters)) out.push({ where: 'upload.json', message: 'no chapters; run yt packaging chapters --write' });
  else {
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
