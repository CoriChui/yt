// The word hand-off to the scenes. For each motion shot on a voiced beat: the start of every script word on the
// timeline, as seconds from the shot start, so a scene can land a word's text or move on the word, not on a fixed step.
//
// Written during the build (yt audio times) to <output>/audio/word-times.json:
//   { "voice": "real" | "draft", "note": "...", "shots": { "<shot name>": { "beat": 2, "times": [ { "word": "Open", "at": 0.25 } ] } } }
// The scenes get it as the `times` prop of the shot: a list of { word, at } in seconds from the shot start. A shot that
// has its own `times` in motion.json keeps them. A script word that was not heard has no entry, so nothing is
// invented: the scene falls back to its own steps for it.
//
// Where the words come from is wave 4's work and is not redone here: the heard words of the recording (real, timed by
// yt audio retime) or of the draft voice (yt audio picture --draft), the voice pieces (retime.mjs voicePieces) that move
// the recording onto the timeline, and the script alignment (align.mjs).
import fs from 'node:fs';
import path from 'node:path';

import { shotsByBeat } from '../../roughcut/lib/shot-beats.mjs';
import { diffTokens, tokensFromScript, tokensFromWords } from './align.mjs';
import { audioDir } from './args.mjs';

const round3 = (x) => Math.round(x * 1000) / 1000;
const clean = (w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%]+$/gu, '');

/**
 * The words of one voice line with the time each was said: [{ word, start, end }] in the words' own clock, in script
 * order. voice: the line as written; words: the heard words of that line. A word that was misheard takes the time of
 * what was heard in its place (as the script check does); a word that was not heard is left out.
 */
export function scriptWordTimes(voice, words) {
  const script = tokensFromScript(voice).tokens;
  const spoken = tokensFromWords(words);
  const matched = [];
  const ops = diffTokens(script, spoken);
  for (let k = 0; k < ops.length; ) {
    if (ops[k].op === 'eq') {
      matched[ops[k].s] = spoken[ops[k].t];
      k++;
      continue;
    }
    const dels = [];
    const inss = [];
    while (k < ops.length && ops[k].op !== 'eq') (ops[k].op === 'del' ? dels : inss).push(ops[k++]);
    if (dels.length && inss.length) dels.forEach((o, x) => { matched[o.s] = spoken[inss[Math.min(x, inss.length - 1)].t]; });
  }
  const out = new Map();
  script.forEach((t, i) => {
    const m = matched[i];
    if (!m) return;
    const w = out.get(t.wi) ?? { word: clean(t.word), start: m.start, end: m.end };
    w.start = Math.min(w.start, m.start);
    w.end = Math.max(w.end, m.end);
    out.set(t.wi, w);
  });
  return [...out.values()].filter((w) => w.word);
}

/**
 * beats: [{ n, start, end }] on the timeline (seconds). raws: the cut's beats as written (voice, label). shots: the motion
 * list's shots ({ name, beat, props? }). words: per beat the heard words of its line, or null. toTimeline: per beat a
 * function from recording seconds to timeline seconds, or null. Returns { <shot name>: { beat, times: [{ word, at }] } }
 * for each shot on a voiced beat that has no times of its own.
 */
export function shotWordTimes({ beats, raws, shots, words, toTimeline }) {
  const out = {};
  for (const shot of shots ?? []) {
    if (shot.props?.times !== undefined) continue;
    const [n] = shotsByBeat([shot], raws).keys();
    const i = n - 1;
    const voice = String(raws[i]?.voice ?? '').replace(/\s+/g, ' ').trim();
    if (!voice || !words[i]?.length || !toTimeline[i] || !beats[i]) continue;
    const times = scriptWordTimes(voice, words[i]).map((w) => ({ word: w.word, at: Math.max(0, round3(toTimeline[i](w.start) - beats[i].start)) }));
    if (times.length) out[shot.name] = { beat: n, times };
  }
  return out;
}

/** Where the hand-off lives: <output>/audio/word-times.json. */
export const wordTimesFile = (config) => path.join(audioDir(config), 'word-times.json');

/** Writes the hand-off; voice is 'real' or 'draft' (a draft voice is made with say and is never the owner's recording). */
export function writeWordTimes(config, { voice, shots }) {
  const file = wordTimesFile(config);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const note = voice === 'draft' ? 'word times of a draft voice made with say, not a recording; they move when the real voice is timed' : 'word times of the recording timed by yt audio retime';
  fs.writeFileSync(file, `${JSON.stringify({ voice, note, shots }, null, 1)}\n`);
  return file;
}

/** The hand-off, or null when there is none or it can't be read. */
export function readWordTimes(config) {
  try {
    const doc = JSON.parse(fs.readFileSync(wordTimesFile(config), 'utf8'));
    return doc && typeof doc.shots === 'object' ? doc : null;
  } catch {
    return null;
  }
}

/** The `times` prop for a shot, [{ word, at }], or undefined when the hand-off has none for it. */
export const timesProp = (config, shotName) => readWordTimes(config)?.shots?.[shotName]?.times;
