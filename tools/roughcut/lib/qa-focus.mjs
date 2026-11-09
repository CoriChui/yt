// Checks on the props of a Focus shot (the push-in and highlight scene), for `yt cut qa`. Pure
// functions of the shot's props, so tests feed them made-up props.

import { HIGHLIGHT_KINDS } from './focus.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

const KINDS = new Set(HIGHLIGHT_KINDS);

/** A footage beat's highlight is the same underline: no speaker tag, no fill, nothing dimmed. */
export function checkFocusProps(props) {
  const out = [];
  if (props.kind !== undefined && !KINDS.has(props.kind) && props.kind !== 'number') out.push({ rule: 'highlight-style', severity: 'error', evidence: `highlight kind "${props.kind}" is not one of ${[...KINDS].join(', ')}` });
  if (props.speaker) out.push({ rule: 'highlight-style', severity: 'error', evidence: 'a footage highlight carries a speaker tag: the highlight is an underline and nothing else' });
  return out;
}

/**
 * Every highlight must be finished by qa.focus.lateAt of its beat (70%), or the viewer is looking at a
 * finished picture. The underline takes qa.focus.drawAfterKind seconds to draw from `kindAt`.
 */
export function lateHighlights(props, th = DEFAULT_QA.focus) {
  const out = [];
  const seconds = props.seconds;
  if (!(seconds > 0)) return out;
  if (props.kind && props.kindAt !== undefined && props.kindAt + th.drawAfterKind > th.lateAt * seconds + 0.01) {
    out.push({ rule: 'highlight-late', severity: 'error', evidence: `the ${props.kind} underline finishes at ${(props.kindAt + th.drawAfterKind).toFixed(2)} s of a ${seconds.toFixed(2)} s beat: it must finish by ${Math.round(th.lateAt * 100)}% of the beat` });
  }
  return out;
}
