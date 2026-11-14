// The voiceover script and its cue sheet, from the cut list. The script is what the owner reads into the
// microphone: one paragraph per beat with a voice line, in timeline order, separated by blank lines (the
// format yt audio script-check and retime read). The cue sheet says, per beat, where it sits on the
// timeline, how long it is, how many words its line takes to say (numerals read out, spokenWords), the
// words per minute that needs, and flags: a silent beat, a line too fast for its beat (over audio.maxWpm). A run-on line
// (lib/voice-runs.mjs) is timed over its group, a pair as one reading: both halves show the reading's words per minute.
import { readCut } from '../../roughcut/lib/cut.mjs';
import { spokenWords } from '../../roughcut/lib/story.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** { text, cues, lines: [{ beat, label, start, length, voice, words, wpm, flags }] } */
export function voiceoverScript(raw, { maxWpm = 180, config = null } = {}) {
  const starts = timelineStarts(readCut(raw, { config }));
  const runs = voiceRuns(raw.beats);
  const readingWords = new Map();
  raw.beats.forEach((b, i) => {
    if (runs.groupEnd[i] >= 0) readingWords.set(runs.reading[i], (readingWords.get(runs.reading[i]) ?? 0) + spokenWords(oneLine(b.voice)));
  });
  const lines = raw.beats.map((b, i) => {
    const voice = oneLine(b.voice);
    const length = starts[Math.max(i, runs.groupEnd[i])].end - starts[i].start;
    const words = spokenWords(voice);
    const h = runs.reading[i];
    const wpm = voice ? Math.round((readingWords.get(h) * 60) / (starts[runs.readingEnd[h]].end - starts[h].start)) : null;
    const flags = !voice ? [runs.owner[i] >= 0 ? 'runs on' : 'silent'] : wpm > maxWpm ? ['too fast'] : [];
    return { beat: i + 1, label: String(b.label ?? ''), start: starts[i].start, length, voice, words, wpm, flags };
  });
  const voiced = lines.filter((l) => l.voice);
  const text = voiced.length ? `${voiced.map((l) => l.voice).join('\n\n')}\n` : '';
  const cell = (s) => String(s).replace(/\|/g, '\\|');
  const cues = [
    '# Voiceover cues',
    '',
    `${voiced.length} voice lines over ${lines.length} beats. Times are timeline times. A line over ${maxWpm} wpm is flagged too fast: shorten it or lengthen the beat.`,
    '',
    '| Time | Beat | Length | Words | WPM | Flags | Line |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...lines.map((l) => `| ${fmtTimeline(l.start)} | ${l.beat} ${cell(l.label)} | ${l.length.toFixed(1)} s | ${l.words} | ${l.wpm ?? '-'} | ${l.flags.join(', ')} | ${cell(l.voice)} |`),
    '',
  ].join('\n');
  return { text, cues, lines };
}
