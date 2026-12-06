// A stand-in never reaches a final (rule standin-in-final, never waivable). Read by the final gate in qa.mjs.
// A stand-in is a motion shot with `standin: true` that draws a beat, a beat whose own `standin` says
// why its shot is not the real one, or a placeholder still in the cut (the slate).
import { isStandin, standinFlagProblem } from '../../motion/lib/standin.mjs';

/**
 * Problems for the final gate: [{ beat, evidence }] with `beat` the beat object. beats: the read beats (kind, n);
 * shotFor: Map of beat number to the motion shot that draws it. A truthy flag that is not `true` counts as a stand-in
 * and is named as a wrong flag, so a typo cannot hide one.
 */
export function standinProblems({ beats, shotFor, raw = null }) {
  const out = [];
  for (const b of beats) {
    if (b.kind === 'placeholder') out.push({ beat: b, evidence: 'a placeholder is still in the cut: shoot or build the real beat before a final' });
    const why = raw?.beats?.[b.i]?.standin;
    if (why) out.push({ beat: b, evidence: `the beat is marked as a stand-in (${why}): put the real shot in and remove the mark before a final` });
    const shot = shotFor.get(b.n);
    if (!shot) continue;
    const wrong = standinFlagProblem(shot);
    if (wrong) out.push({ beat: b, evidence: wrong });
    if (isStandin(shot)) out.push({ beat: b, evidence: `shot "${shot.name}" is a stand-in (standin flag): replace it with the real scene and remove the flag before a final` });
  }
  return out;
}
