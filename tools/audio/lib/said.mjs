// A built video (a guide draft, or a final) checked by what it says: every line whole, in its own beat, its own words, once.
// words are the transcript of the video's own sound, so their times are timeline times.
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs';
import { diffTokens, tokensFromScript, tokensFromWords } from './align.mjs';
import { voicedBeats } from './retime.mjs';

/** The share of a line's words that must be heard (a transcript mishears names), and the seconds its edges may be off. */
export const MIN_HEARD = 0.8;
export const SLACK_SEC = 0.5;

/** [{ beat, label, start, text, heard, total, missing: [words], doubled, problems: [text] }], one per voiced beat. */
export function saidLines(words, raw, { config, minHeard = MIN_HEARD, slack = SLACK_SEC } = {}) {
  const starts = timelineStarts(readCut(raw, { config }));
  const runs = voiceRuns(raw.beats);
  const voiced = voicedBeats(raw.beats);
  const spoken = tokensFromWords(words);
  const { tokens: script } = tokensFromScript(voiced.map((v) => v.voice).join('\n\n'));
  const ops = diffTokens(script, spoken);
  const match = new Map(ops.filter((o) => o.op === 'eq').map((o) => [o.s, o.t]));
  const extras = new Set(ops.filter((o) => o.op === 'ins').map((o) => o.t));
  return voiced.map((v, k) => {
    const mine = script.map((t, i) => ({ t, i })).filter((x) => x.t.para === k);
    const hit = mine.filter((x) => match.has(x.i)).map((x) => spoken[match.get(x.i)]);
    const missing = [...new Map(mine.filter((x) => !match.has(x.i)).map((x) => [x.t.wi, x.t.word])).values()];
    const from = starts[v.i].start;
    const to = starts[Math.max(v.i, runs.groupEnd[v.i])].end;
    const problems = [];
    // a stray match of one common word far away is no word of this line: the line's own words sit together
    const inside = hit.filter((h) => h.start >= from - slack && h.end <= to + slack);
    if (!hit.length) problems.push('not heard');
    else if (inside.length < hit.length * minHeard) problems.push(`heard at ${hit[0].start.toFixed(1)} to ${hit.at(-1).end.toFixed(1)} s, outside its beat (${from.toFixed(1)} to ${to.toFixed(1)} s)`);
    if (hit.length && inside.length < mine.length * minHeard && !problems.length) problems.push(`${inside.length} of ${mine.length} words heard, missing: ${missing.join(' ')}`);
    const tail = mine.slice(-2);
    if (hit.length && !problems.length && mine.length > 3 && !tail.some((x) => match.has(x.i))) problems.push(`its end was not heard: ${tail.map((x) => x.t.word).join(' ')}`);
    // said again: a run of words in this beat that the script has once
    const again = spoken.filter((s, i) => extras.has(i) && s.start >= from && s.end <= to).map((s) => s.n);
    const doubled = again.length >= 3 && again.length >= mine.length * 0.6 && again.every((n) => mine.some((x) => x.t.n === n));
    if (doubled) problems.push('said twice');
    return { beat: v.i + 1, label: raw.beats[v.i].label, start: from, text: v.voice, heard: hit.length, total: mine.length, missing, doubled, problems };
  });
}
