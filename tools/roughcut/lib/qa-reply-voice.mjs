// A reply or quote card with no voice. A beat whose picture is a reply card (a shot with a `rec` record, the header
// of what a model wrote, in one of qa.replyVoice.scenes) needs a voice line on it, or a line that runs over it (a
// voiceSpan or a continuing line, see voice-runs.mjs), or an explicit `silent: "<why>"` on the beat. Owner,
// 2026-12-15 (C394): "this shot is without voice" (the CLAUDE 1:41 reply card, dogs first try). Error; a draft
// build warns (the voice may not be written yet: DRAFT_WARN_RULES in qa-voice.mjs).
import { DEFAULT_QA } from './qa-config.mjs';
import { voiceRuns } from './voice-runs.mjs';

/**
 * The reply-card shots with the beat each draws. A card's own render (media file `<name>.mp4` or `<name>.draft.mp4`)
 * names its beat first: the `beat` number a shot carries goes stale when beats are added before it (card-27 said beat 36
 * and sat on beat 31). Without a render match the beat of `fallback` ([{ beat, shot }], as qa.mjs reads them) is used.
 */
export function replyCardItems(shots, beats, media, fallback = []) {
  const stem = (p) => String(p ?? '').split('/').pop().replace(/\.draft\.mp4$|\.mp4$/, '');
  const out = [];
  for (const shot of shots ?? []) {
    const hit = beats.find((b) => b.src && stem(media?.[b.src]) === shot.name);
    const beat = hit?.n ?? fallback.find((f) => f.shot.name === shot.name)?.beat;
    if (beat !== undefined) out.push({ beat, shot });
  }
  return out;
}

/**
 * items: [{ beat (n, 1-based), shot }] (shots as qa.mjs reads them), rawBeats: the cut list's beats (voice, voiceSpan,
 * voiceContinues, silent). Returns flags [{ beat, rule: 'reply-card-silent', severity: 'error', evidence }].
 */
export function checkReplyCardVoice(items, rawBeats, th = DEFAULT_QA.replyVoice) {
  const scenes = new Set(th?.scenes ?? []);
  if (!scenes.size) return [];
  const owner = voiceRuns(rawBeats).owner;
  const out = [];
  const seen = new Set();
  for (const { beat, shot } of items) {
    if (!scenes.has(shot?.composition) || !shot?.props?.rec || seen.has(beat)) continue;
    const i = beat - 1;
    const raw = rawBeats[i] ?? {};
    if (owner[i] >= 0) continue;
    const why = typeof raw.silent === 'string' ? raw.silent.trim() : '';
    if (why) continue;
    seen.add(beat);
    const who = [shot.props.rec.who, shot.props.rec.clock].filter(Boolean).join(' ');
    out.push({
      beat, rule: 'reply-card-silent', severity: 'error',
      evidence: `${shot.name ?? shot.composition} is a reply card${who ? ` (${who})` : ''} with no voice line on it or running over it${raw.silent !== undefined ? ' (`silent` needs a written reason, not true or empty)' : ''}; add a line, run the line before it over it (voiceSpan), or say why it is silent with "silent": "<why>"`,
    });
  }
  return out;
}
