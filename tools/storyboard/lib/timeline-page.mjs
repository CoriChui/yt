// The timeline parts for the storyboard page. A timeline that cannot be built must never cost the owner the
// cards, so any throw here becomes one warning line and a null: the caller writes the page without it.
import { readCut } from '../../roughcut/lib/cut.mjs';
import { analyzeCut } from '../../roughcut/lib/story-inputs.mjs';
import { timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { draftState } from './draft.mjs';
import { buildTimeline } from './timeline.mjs';
import { hrefTo, timelineHtml } from './timeline-html.mjs';

/**
 * ctx: { config, file, root, htmlDir, motion?, frames? } (motion is the motion list, frames the extracted tiles,
 * verify the parsed report.json rows, approval the approvalStatus answer, scratchpad the text of scratchpad.md,
 * draft the sidecar from readDraft, or null when there is none).
 * hooks: { build, html, warn, state } (for tests). Returns { css, body, script } or null.
 */
export function timelinePage(raw, { config, file, root, htmlDir, motion = null, frames = [], verify = null, approval = null, scratchpad = null, draft = null }, { build = buildTimeline, html = timelineHtml, warn = (m) => console.error(m), state = draftState } = {}) {
  try {
    // the same numbers as yt cut story: the story result comes from analyzeCut, as that command builds it
    const story = analyzeCut(raw, { config, file, root });
    // is the draft current? A check that fails is a reason on the page, never a crash.
    let ok = false;
    let why = null;
    if (draft) {
      try {
        const totalSec = timelineStarts(readCut(raw, { config })).at(-1).end;
        const s = state(draft, { raw, file, root, totalSec, maxDiffSec: config?.preview?.maxLengthDiffSec ?? 0.5 });
        ok = s.ok === true;
        why = ok ? null : s.why;
      } catch {
        why = 'the draft could not be checked, run yt storyboard --draft';
      }
    }
    // measured voice only from a current draft (the lengths belong to the voice lines of that draft); a draft
    // with no voice lines hands its own reason to the voice lane, which then shows the estimate
    const notes = Array.isArray(draft?.notes) ? draft.notes.filter((n) => typeof n === 'string' && n) : [];
    const voiceLines = Array.isArray(draft?.voiceLines) ? draft.voiceLines : [];
    const noVoice = notes.find((n) => n.startsWith('no draft voice')) ?? 'the draft has no voice';
    const voiceDraft = !draft ? null : !ok ? { ok: false } : voiceLines.length ? { ok: true, voiceLines } : { ok: true, voiceLines, why: noVoice };
    const timeline = build(raw, { config, file, root, motion, story, frames, verify, approval, scratchpad, draft: voiceDraft });
    let pageDraft = null;
    if (draft && ok) {
      const tb = timeline.beats ?? [];
      const videoHref = htmlDir ? hrefTo(htmlDir, draft.video) : draft.video;
      pageDraft = { ok: true, videoHref, notes, beats: draft.beats.map((d, i) => ({ start: tb[i]?.start, end: tb[i]?.end, previewStart: d.previewStart, previewLen: d.previewLen })) };
    } else if (draft) {
      pageDraft = { ok: false, why };
    }
    return html(timeline, { config, htmlDir, draft: pageDraft });
  } catch (e) {
    const first = String(e?.message ?? e).split('\n')[0];
    warn(`storyboard: the timeline was left out (${first}); run yt cut lint`);
    return null;
  }
}
