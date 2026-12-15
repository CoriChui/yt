// The voice pieces on the cut's timeline, and per beat the heard words of its line. Shared by yt audio picture and yt cut wordframes.
// Throws on a bad cut or timing (the callers decide how to fail).
import { matchSpans, voicePieces, voiceSpans } from './retime.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';

/** v: { timing, words }. Returns { read, starts, beats, pieces, byBeat, heard }. */
export function placeVoiceOf({ config, raw }, v) {
  const a = config.audio;
  const read = readCut(raw, { config });
  const spans = v.timing ? matchSpans(raw, v.timing.spans, { config }) : voiceSpans(v.words, raw.beats.map((b) => b.voice ?? ''), raw.beats);
  const pieces = voicePieces(raw, read, spans, { lead: v.timing?.lead ?? a.lead, tail: v.timing?.tail ?? a.tail, joinGap: a.joinGapSec });
  const starts = timelineStarts(read);
  const beats = read.beats.map((b, i) => ({ n: i + 1, label: b.label ?? '', start: starts[i].start, end: starts[i].end, kind: b.kind }));
  const byBeat = raw.beats.map((_, i) => pieces.find((p) => p.beat === i + 1) ?? null);
  const heard = byBeat.map((p) => (p ? v.words.filter((w) => w.start >= p.from - 0.011 && w.end <= p.to + 0.011) : null));
  return { read, starts, beats, pieces, byBeat, heard };
}
