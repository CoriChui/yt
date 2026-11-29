// Speech intervals on the timeline, from the voice's heard words: what the music envelope ducks around
// (tools/audio/lib/music-duck.mjs) and what lint checks a music cue against.
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { musicSettings } from './music-library.mjs';
import { loadTiming } from './retime.mjs';
import { voicePlan } from '../../roughcut/lib/voice-mix.mjs';

/**
 * pieces: the voice pieces (retime.mjs voicePieces), each with from, to (recording seconds) and toTimeline. words: the heard
 * words of the recording, [{ word, start, end }]. Returns [{ start, end }] in timeline seconds, one per heard word inside a
 * piece, in the order of the words. A word outside every piece is not on the timeline and is dropped.
 */
export function speechIntervals({ pieces, words }) {
  const out = [];
  for (const w of words ?? []) {
    // a word that crosses a piece edge is in no piece and is dropped
    const p = pieces.find((x) => w.start >= x.from - 1e-6 && w.end <= x.to + 1e-6);
    if (p) out.push({ start: p.toTimeline(w.start), end: p.toTimeline(w.end) });
  }
  return out;
}

/**
 * The speech of a voice plan (voicePlan's result: file and pieces) as timeline intervals: the heard words named by the
 * recording's timing, each moved to the timeline with its piece. The one place the words are loaded.
 */
export function speechOfPlan({ config, plan }) {
  const timing = loadTiming(config, { voiceFile: plan.file });
  const words = JSON.parse(fs.readFileSync(timing.words, 'utf8'));
  return speechIntervals({ pieces: plan.pieces, words });
}

/**
 * The speech of the cut's voice recording as timeline intervals, or null when the cut has no voice file. read is the cut as
 * readCut gives it. Throws what voicePlan throws when the voice is set but not timed yet.
 */
export function speechOf({ root, config, raw, read }) {
  const plan = voicePlan({ root, config, raw }, read);
  return plan ? speechOfPlan({ config, plan }) : null;
}

/** The draft speech file (audio.music.draftSpeech), absolute (~ allowed, a relative path is inside the video folder), or null. */
export function draftSpeechFile({ root, config }) {
  const f = musicSettings(config).draftSpeech;
  return f ? path.resolve(root, expandHome(f)) : null;
}

/** The draft speech spans, [{ start, end }] in timeline seconds, from the file audio.music.draftSpeech names. Throws a plain message when it is unreadable or malformed. */
export function readDraftSpeech(file) {
  let spans;
  try {
    spans = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`audio.music.draftSpeech ${file} could not be read: ${e.message}`);
  }
  const ok = (x) => x && Number.isFinite(x.start) && Number.isFinite(x.end) && x.start >= 0 && x.end > x.start;
  if (!Array.isArray(spans) || !spans.every(ok)) throw new Error(`audio.music.draftSpeech ${file} must be a list of { "start": s, "end": s } in timeline seconds, end after start`);
  return spans.map((x) => ({ start: x.start, end: x.end })).sort((a, b) => a.start - b.start);
}

/**
 * The speech the music ducks around: the timed voice's words (speechOf) when the voice is timed, else the draft spans of
 * audio.music.draftSpeech, else null. A timed voice always wins. With no draft file this is speechOf: it still throws "not timed
 * yet" when voice.file is set and untimed. timedSpeech is speechOf (a test swaps it). onDraft(file) is called when the draft spans are the ones returned.
 */
export function musicSpeech({ root, config, raw, read, onDraft = null, timedSpeech = speechOf }) {
  const draft = draftSpeechFile({ root, config });
  if (!draft) return timedSpeech({ root, config, raw, read });
  let timed = null;
  try {
    timed = timedSpeech({ root, config, raw, read });
  } catch (e) {
    if (!/not timed yet/.test(e.message)) throw e;
  }
  if (timed) return timed;
  onDraft?.(draft);
  return readDraftSpeech(draft);
}

/** The one line that says the draft spans are in use. */
export const draftSpeechLine = (file) => `music ducks under the draft speech in ${file}, not the recorded voice`;
