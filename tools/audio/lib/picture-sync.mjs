// Is what the voice says on screen while it is said? For every number and name in a voiced beat's line, taken
// from the real word times, the text must be on screen at some moment in [word start - beforeSec, word end +
// afterSec] on the timeline (config audio.pictureSync). Designed beats are read from the motion props with their
// reveal times (a Lines item, a Deck card, a Notes sheet comes in at its `at`, or at the scene's default time);
// footage beats from OCR of the frames in the window, through the caches the verify step keeps.
// AGENTS.md: "A number is spoken only when the picture shows it."
//
// What counts as a number or a name is not decided here: numbersIn, withoutAllowed (config story.numberAllow) and
// namesIn are the ones the line-vs-picture check (tools/roughcut/lib/picture.mjs) uses.
import crypto from 'node:crypto';

import { revealedItems } from '../../roughcut/lib/qa-guards.mjs';
import { namesIn } from '../../roughcut/lib/picture.mjs';
import { numberAllowRes, numbersIn, withoutAllowed } from '../../roughcut/lib/story.mjs';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';
import { strings } from '../../core/lib/strings.mjs';
import { normalizeWord, tokensFromWords } from './align.mjs';

/** The voiced lines of a cut, each on one line, in order. */
export const draftLines = (raw) => (raw.beats ?? []).map((b) => String(b.voice ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);

/** What a draft voice is asked to say: the lines with a pause between, so each starts clean. */
export const draftSpeech = (lines) => lines.join(' [[slnc 800]] ');

/** A key for the draft voice: it is out of date when a line or the voice name changes. */
export const linesHash = (lines, voiceName) => crypto.createHash('sha256').update(JSON.stringify([voiceName, lines])).digest('hex');

export const PICTURE_SYNC ={ beforeSec: 0.5, afterSec: 1, ocrStepSec: 0.5, level: 'error' };

const NUMBER_WORD = /^(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)$/;
const isNumeric = (w) => /\d/.test(w) || w.toLowerCase().split(/[-\s]+/).every((p) => NUMBER_WORD.test(p));

/** Runs of heard words that make one number: [{ words, text, start, end }]. */
function numberRuns(words) {
  const runs = [];
  let cur = null;
  const end = () => {
    if (cur) runs.push(cur);
    cur = null;
  };
  words.forEach((w, i) => {
    const bare = w.word.replace(/[^\p{L}\p{N}.,%-]/gu, '');
    const bridge = bare.toLowerCase() === 'and' && cur && /hundred|thousand|million/i.test(cur.text) && words[i + 1] && isNumeric(words[i + 1].word.replace(/[^\p{L}\p{N}.,%-]/gu, ''));
    if (bare && isNumeric(bare)) {
      if (!cur) cur = { text: '', start: w.start, end: w.end };
      cur.text = `${cur.text} ${bare.replace(/[.,]+$/, '')}`.trim();
      cur.end = w.end;
    } else if (bridge) {
      cur.text += ' and';
      cur.end = w.end;
    } else end();
  });
  end();
  return runs;
}

/**
 * The numbers and names a voice line says, with the times of the words that say them (in the words' own clock).
 * voice: the line as written; words: the heard words of that line [{ word, start, end }]. Returns
 * [{ kind: 'number'|'name', value, said, start, end }] by start. Things in the script that were not heard are
 * not here: yt audio script-check names those.
 */
export function saidTargets({ voice, words, config }) {
  const out = [];
  const needed = new Set(numbersIn(withoutAllowed(voice, numberAllowRes(config.story?.numberAllow))));
  for (const r of numberRuns(words)) {
    const value = numbersIn(r.text)[0];
    if (value !== undefined && needed.has(value)) out.push({ kind: 'number', value, said: r.text, start: r.start, end: r.end });
  }
  const toks = tokensFromWords(words);
  for (const name of namesIn(voice, config.picture?.ignoreWords ?? [])) {
    const want = name.split(/\s+/).flatMap(normalizeWord).join('');
    if (!want) continue;
    // the words run together, so "Kettlewick" is found when the transcript has "kettle wick"
    for (let i = 0; i < toks.length; i++) {
      let got = '';
      for (let len = 1; len <= 5 && i + len <= toks.length && want.startsWith(got + toks[i + len - 1].n); len++) {
        got += toks[i + len - 1].n;
        if (got !== want) continue;
        const hit = toks.slice(i, i + len);
        out.push({ kind: 'name', value: name, said: [...new Map(hit.map((t) => [t.wi, t.word])).values()].join(' ').replace(/[^\p{L}\p{N}%]+$/u, ''), start: hit[0].start, end: hit.at(-1).end });
        i += len - 1;
        break;
      }
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

// props keys that are never drawn text, and the number keys that are
const SKIP = new Set(['file', 'source', 'image', 'frames', 'trace', 'src', 'video', 'color', 'kind', 'composition', 'id', 'theme', 'format', 'tone', 'verbatim']);
const NUMBER_KEYS = new Set(['num', 'number', 'value', 'count']);

/**
 * What a designed shot draws and from when: [{ text, at }], `at` in seconds from the shot start. Text with no
 * reveal time of its own is there from 0; text inside an item that is revealed (qa-guards revealedItems: its `at`,
 * or the scene's default time) comes in with it. Every string counts, as in the line-vs-picture check, except
 * timing and file keys; a number counts only under num, number, value or count.
 */
export function shotTexts(shot, guards = {}) {
  const atOf = new Map(revealedItems(shot, guards).map((it) => [it.node, it.at]));
  const out = [];
  const walk = (v, key, at) => {
    if (typeof v === 'string') {
      if (!SKIP.has(key) && v.trim() && !/^(file|frame):/.test(v)) out.push({ text: v, at });
    } else if (typeof v === 'number') {
      if (NUMBER_KEYS.has(key)) out.push({ text: String(v), at });
    } else if (Array.isArray(v)) v.forEach((x) => walk(x, key, at));
    else if (v && typeof v === 'object') {
      const here = atOf.has(v) ? Math.max(at, atOf.get(v)) : at;
      for (const [k, x] of Object.entries(v)) if (!SKIP.has(k)) walk(x, k, here);
    }
  };
  walk(shot.props ?? {}, '', 0);
  return out;
}

const matches = (target, text) => (target.kind === 'number' ? numbersIn(text, { codes: true }).includes(target.value) : text.toLowerCase().includes(String(target.value).toLowerCase()));
const quoted = (list) => [...new Set(list)].slice(0, 4).map((t) => `"${String(t).replace(/\s+/g, ' ').trim().slice(0, 40)}"`).join(', ');

/**
 * beats: [{ n, label, start, end, kind }] on the timeline (seconds). raws: the cut's beats as written (voice, numbersShown, namesShown,
 * held). words: per beat, the heard words of its line (recording seconds), or null; toTimeline: per beat, a function from
 * recording seconds to timeline seconds. shotsOf(beat): its motion shots (props with the scene defaults merged); none means
 * footage. footageText(beat, from, to): OCR of the frames of a footage beat in [from, to] timeline seconds, as [{ t, text }].
 * Returns { problems: [{ beat, label, at, level, message }], checked } (checked: numbers and names tested).
 */
export async function checkVoicePicture({ beats, raws, words, toTimeline, config, shotsOf, footageText = null }) {
  const cfg = { ...PICTURE_SYNC, ...config.audio?.pictureSync };
  const guards = config.qa?.guards ?? {};
  const problems = [];
  let checked = 0;
  for (const [i, b] of beats.entries()) {
    const voice = String(raws[i]?.voice ?? '').trim();
    if (!voice || !words[i]?.length || !toTimeline[i]) continue;
    for (const t of saidTargets({ voice, words: words[i], config })) {
      checked++;
      const at = toTimeline[i](t.start);
      const from = at - cfg.beforeSec;
      const to = toTimeline[i](t.end) + cfg.afterSec;
      let seen = false;
      let late = null;
      const instead = [];
      for (const [j, o] of beats.entries()) {
        if (o.end <= from || o.start >= to) continue;
        const shots = shotsOf(o);
        if (shots.length) {
          for (const shot of shots) {
            const len = Math.min(o.end - o.start, shot.props?.seconds ?? Infinity);
            const last = o.start + len;
            for (const it of shotTexts(shot, guards)) {
              const abs = o.start + it.at;
              const visible = abs <= to && Math.max(abs, from) < Math.min(last, to);
              if (visible) instead.push(it.text);
              if (!matches(t, it.text)) continue;
              if (visible) seen = true;
              else if (abs > to && abs < last) late = Math.min(late ?? Infinity, abs);
            }
          }
          continue;
        }
        const claimed = [...strings(raws[j]?.numbersShown), ...strings(raws[j]?.namesShown), ...strings(raws[j]?.held)];
        if (claimed.some((x) => matches(t, x))) seen = true;
        if (footageText) {
          for (const s of await footageText(o, Math.max(from, o.start), Math.min(to, o.end))) {
            instead.push(s.text);
            if (matches(t, s.text)) seen = true;
          }
        }
      }
      if (seen) continue;
      const where = `beat ${b.n} "${b.label}" at ${fmtTimeline(b.start)}: "${t.said}" said at ${fmtTimeline(at)}`;
      const window = `${cfg.beforeSec} s before the word to ${cfg.afterSec} s after it`;
      const message = late !== null
        ? `${where} is on screen only from ${fmtTimeline(late)}, after ${fmtTimeline(to)} (the window is ${window})`
        : `${where} is not on screen between ${fmtTimeline(from)} and ${fmtTimeline(to)} (${window})${instead.length ? `; on screen instead: ${quoted(instead)}` : ''}`;
      problems.push({ beat: b.n, label: b.label, at, level: cfg.level, message });
    }
  }
  return { problems, checked };
}
