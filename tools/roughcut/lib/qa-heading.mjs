// heading-overlap: a designed shot's heading must not overlap its content. The heading ("illustration" on a made-up picture) is an
// honesty label, so it has to stay readable: nothing of the shot's content may sit under it.
// Worked out from the layout data of the scenes (tools/motion/lib/heading.mjs, the numbers the scene draws from), not from pixels or OCR.
// Boxes are vertical spans in the 1080 design units. The rule is an error; waive it per beat with a reason like any other.
import { headingLayout } from '../../motion/lib/heading.mjs';

/** how many design units two vertical spans share (0 when they only touch or sit apart) */
export const overlapOf = (a, b) => Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * items: [{ beat, shot: { name, composition, props } }]. One error per shot whose content box overlaps its heading box.
 * opts.layoutOf(composition, props) is the layout source (the scenes' own by default).
 */
export function checkHeadingOverlap(items, { layoutOf = headingLayout } = {}) {
  const flags = [];
  for (const { beat, shot } of items) {
    const { heading, boxes } = layoutOf(shot.composition, shot.props ?? {});
    if (!heading) continue;
    const hit = boxes.map((b) => ({ b, px: overlapOf(heading, b) })).find((v) => v.px > 0);
    if (hit) flags.push({ beat, rule: 'heading-overlap', severity: 'error', evidence: `${shot.name}: the ${hit.b.what} runs ${Math.round(hit.px)} px under the heading (heading ${Math.round(heading.y0)} to ${Math.round(heading.y1)}, ${hit.b.what} from ${Math.round(hit.b.y0)} of 1080): the heading is an honesty label and must stay readable; start the content below it` });
  }
  return flags;
}
