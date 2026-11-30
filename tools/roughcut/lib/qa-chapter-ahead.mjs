// chapter-ahead: a beat's picture shows a later chapter of its film than the one its voice line names.
// Beats: { n, src, inSec, durSec, voice }; durSec is source time, so a speed change never alters the range. Spans (qa.chapterAhead.spans): { <src>: [{ name, from, to, words: [...] }] },
// in film order. A beat is flagged when the middle of its source range sits in a span whose words the voice does not say,
// while the voice does say the words of an earlier span of the same film.
import { DEFAULT_QA } from './qa-config.mjs';

const says = (voice, span) => (span.words ?? [span.name]).some((w) => new RegExp(`\\b${String(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(voice));

export function checkChapterAhead(beats, th = DEFAULT_QA.chapterAhead) {
  const out = [];
  for (const b of beats) {
    const spans = th?.spans?.[b.src];
    if (!spans || !b.voice || b.inSec == null || !(b.durSec > 0)) continue;
    const mid = b.inSec + b.durSec / 2;
    const at = spans.findIndex((s) => mid >= s.from && mid < s.to);
    if (at < 1 || says(b.voice, spans[at])) continue;
    const named = spans.slice(0, at).filter((s) => says(b.voice, s));
    if (!named.length) continue;
    out.push({ beat: b.n, rule: 'chapter-ahead', severity: 'warn', evidence: `beat ${b.n} shows "${spans[at].name}" of ${b.src} (at ${mid.toFixed(1)} s) while its voice names "${named[named.length - 1].name}", an earlier chapter: move the beat's start back into that chapter` });
  }
  return out;
}
