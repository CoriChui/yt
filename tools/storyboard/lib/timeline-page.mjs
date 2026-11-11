// The timeline parts for the storyboard page. A timeline that cannot be built must never cost the owner the
// cards, so any throw here becomes one warning line and a null: the caller writes the page without it.
import { analyzeCut } from '../../roughcut/lib/story-inputs.mjs';
import { buildTimeline } from './timeline.mjs';
import { timelineHtml } from './timeline-html.mjs';

/**
 * ctx: { config, file, root, htmlDir, motion?, frames? } (motion is the motion list, frames the extracted tiles,
 * verify the parsed report.json rows, approval the approvalStatus answer, scratchpad the text of scratchpad.md).
 * hooks: { build, html, warn } (for tests). Returns { css, body, script } or null.
 */
export function timelinePage(raw, { config, file, root, htmlDir, motion = null, frames = [], verify = null, approval = null, scratchpad = null }, { build = buildTimeline, html = timelineHtml, warn = (m) => console.error(m) } = {}) {
  try {
    // the same numbers as yt cut story: the story result comes from analyzeCut, as that command builds it
    const story = analyzeCut(raw, { config, file, root });
    const timeline = build(raw, { config, file, root, motion, story, frames, verify, approval, scratchpad });
    return html(timeline, { config, htmlDir });
  } catch (e) {
    const first = String(e?.message ?? e).split('\n')[0];
    warn(`storyboard: the timeline was left out (${first}); run yt cut lint`);
    return null;
  }
}
