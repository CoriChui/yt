// Speech intervals on the timeline, from the voice's heard words: what the music envelope ducks around
// (tools/audio/lib/music-duck.mjs) and what lint checks a music cue against.
import fs from 'node:fs';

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
