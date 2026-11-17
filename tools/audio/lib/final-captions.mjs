// The final captions, from the real voice. Each word moves from its time in the recording to its time on the
// timeline through the same voice pieces the FCPXML voice track uses (retime.mjs voicePieces), so a caption
// shows while its words play. Captions are cut per beat with splitCaptions (2 lines of 42, 1 to 7 s) and never
// cross a beat cut by more than the slack (config audio.captionSlack). Words the voice track leaves out (said
// between two lines) are not captioned; they are returned so the tool can name them. A run-on line (lib/voice-runs.mjs) is
// captioned across its whole reading: the cut inside a group or between the halves of a pair does not break a cue.
import { splitCaptions } from './captions.mjs';
import { voicePieces } from './retime.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { isRunOn, voiceRuns } from '../../roughcut/lib/voice-runs.mjs';

/**
 * words: the transcript. raw / read: the cut list as written and as readCut reads it. spans: the voice timing.
 * Returns { cues: [{ start, end, lines }] in timeline seconds, dropped: [words not on the timeline] }.
 * split: how a group of words becomes cues (a Short's word chunks, lib/chunks.mjs); skipBeats: beat numbers (1-based) whose
 * words get no caption (a Card or Lines beat in a portrait list, whose words are the frame's text), dropped with why
 * 'designed beat'; skipWord(beat, word): true for a word the frame already shows on that beat (a Short's type column),
 * dropped with why 'type column'.
 */
export function finalCaptions(words, raw, read, spans, { lead, tail, slack, joinGap, split = splitCaptions, skipBeats = new Set(), skipWord = () => false }) {
  const { fps } = read;
  const pieces = voicePieces(raw, read, spans, { lead, tail, joinGap });
  const starts = timelineStarts(read);
  const runs = voiceRuns(raw.beats);
  const groups = new Map();
  const dropped = [];
  for (const w of words) {
    const f = w.start * fps;
    const k = pieces.findIndex((p) => f >= p.srcFrame - 1e-6 && f < p.srcFrame + p.durFrames);
    if (k < 0) {
      dropped.push(w);
      continue;
    }
    const at = { word: w.word, start: pieces[k].toTimeline(w.start), end: pieces[k].toTimeline(w.end) };
    // a line that runs past its beat is cut at the beat: its words there make captions of their own
    const beat = Math.max(0, starts.findLastIndex((s) => s.start <= at.start + 1e-9));
    if (skipBeats.has(beat + 1)) {
      dropped.push({ ...w, timeline: at.start, why: 'designed beat' });
      continue;
    }
    if (skipWord(beat + 1, w.word)) {
      dropped.push({ ...w, timeline: at.start, why: 'type column' });
      continue;
    }
    // a run-on reading's words on its own beats are one stretch, cut only at the reading's end
    const h = runs.reading[pieces[k].beat - 1];
    const runOn = isRunOn(runs, h) && runs.reading[beat] === h;
    const key = runOn ? `r${h}` : `${k}:${beat}`;
    if (!groups.has(key)) groups.set(key, { last: runOn ? runs.readingEnd[h] : beat, words: [] });
    groups.get(key).words.push(at);
  }
  const cues = [...groups.values()]
    .flatMap((g) => split(g.words).map((c) => ({ ...c, end: Math.min(c.end, starts[g.last].end + slack) })))
    .sort((a, b) => a.start - b.start);
  // two pieces that overlap (a line not yet retimed) would show two captions at once: the earlier one gives way
  for (let i = 0; i + 1 < cues.length; i++) cues[i].end = Math.min(cues[i].end, cues[i + 1].start);
  // a caption with no time left is named with its timeline time instead of lost without a word
  for (const c of cues.filter((x) => x.end <= x.start)) dropped.push({ word: c.lines.join(' '), timeline: c.start });
  return { cues: cues.filter((c) => c.end > c.start), dropped };
}
