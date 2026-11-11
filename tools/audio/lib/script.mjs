// The voiceover script and its cue sheet, from the cut list. The script is what the owner reads into the
// microphone: one paragraph per beat with a voice line, in timeline order, separated by blank lines (the
// format yt audio script-check and retime read). The cue sheet says, per beat, where it sits on the
// timeline, how long it is, how many words its line takes to say (numerals read out, spokenWords), the
// words per minute that needs, and flags: a silent beat, a line too fast for its beat (over audio.maxWpm).
import { readCut } from '../../roughcut/lib/cut.mjs';
import { spokenWords } from '../../roughcut/lib/story.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** { text, cues, lines: [{ beat, label, start, length, voice, words, wpm, flags }] } */
export function voiceoverScript(raw, { maxWpm = 180, config = null } = {}) {
  const starts = timelineStarts(readCut(raw, { config }));
  const lines = raw.beats.map((b, i) => {
    const voice = oneLine(b.voice);
    const length = starts[i].end - starts[i].start;
    const words = spokenWords(voice);
    const wpm = voice ? Math.round((words * 60) / length) : null;
    const flags = !voice ? ['silent'] : wpm > maxWpm ? ['too fast'] : [];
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
