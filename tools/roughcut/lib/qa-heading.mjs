// heading-overlap: a designed shot's heading must not overlap its content. The heading ("illustration" on a made-up picture) is an
// honesty label, so it has to stay readable: nothing of the shot's content may sit under it.
// Worked out from the layout data of the scenes (tools/motion/lib/heading.mjs, the numbers the scene draws from), not from pixels or OCR.
// Boxes are vertical spans in the 1080 design units. The rule is an error; waive it per beat with a reason like any other.
import { HEADING, headingFit, headingLayout, headingRows } from '../../motion/lib/heading.mjs';
import { ratioOf } from '../../motion/hf/_shared/look.mjs';
import { isHf } from './qa-guards.mjs';

/** how many design units two vertical spans share (0 when they only touch or sit apart) */
export const overlapOf = (a, b) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * A HyperFrames shot's layout: the scene's own content boxes (the same helpers the scene builds from), but the heading box is as
 * tall as the heading really is in the shot's face. A heading that wraps in the look's font is taller than the one row the scene
 * leaves room for, so it runs into the content; the props check stops that shot at render, and this finds it earlier on a list
 * that was never checked. `look` is the shot's look (its theme merged over look.motion); without one the default face counts.
 */
export function hfHeadingLayout(composition, props, look) {
  const out = headingLayout(composition, props);
  if (!out.heading) return out;
  const ratio = ratioOf(look, 'font');
  // a long heading shrinks to one row down to 75 percent of its size (headingFit); only a longer one wraps
  const fit = headingFit(props.heading, ratio);
  if (fit.fits) return { ...out, heading: { ...out.heading, y1: Math.ceil(HEADING.top + fit.size * HEADING.line), rows: 1 } };
  const rows = headingRows(props.heading, ratio);
  return { ...out, heading: { ...out.heading, y1: Math.ceil(HEADING.top + rows * HEADING.size * HEADING.line), rows } };
}

/**
 * items: [{ beat, shot: { name, composition, props } }]. One error per shot whose content box overlaps its heading box.
 * opts.layoutOf(composition, props) is the layout source for a Remotion shot (the scenes' own by default); a HyperFrames shot
 * (engine: hyperframes) is measured with its own look (shot.look) by hfHeadingLayout.
 */
export function checkHeadingOverlap(items, { layoutOf = headingLayout } = {}) {
  const flags = [];
  for (const { beat, shot } of items) {
    const { heading, boxes } = isHf(shot) ? hfHeadingLayout(shot.composition, shot.props ?? {}, shot.look) : layoutOf(shot.composition, shot.props ?? {});
    if (!heading) continue;
    const hit = boxes.map((b) => ({ b, px: overlapOf(heading, b) })).find((v) => v.px > 0);
    const rows = heading.rows > 1 ? ` (the heading wraps to ${heading.rows} rows in this face)` : '';
    if (hit) flags.push({ beat, rule: 'heading-overlap', severity: 'error', evidence: `${shot.name}: the ${hit.b.what} runs ${Math.round(hit.px)} px under the heading${rows} (heading ${Math.round(heading.y0)} to ${Math.round(heading.y1)}, ${hit.b.what} from ${Math.round(hit.b.y0)} of 1080): the heading is an honesty label and must stay readable; start the content below it` });
  }
  return flags;
}
