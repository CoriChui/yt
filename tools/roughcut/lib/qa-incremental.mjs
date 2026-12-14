// Which beats a QA run reads again, and which it carries over from the last run.
//   mode      "full" (every beat), "incremental" (only beats that changed) or "beats" (the ones named). --final is always full.
//   beatSig   what a beat is made of apart from its render: its cut list entry (picture, voice, speed, waivers) and its
//             sound cues, with the cue's time taken from the start of the beat. A retime that only moves a later beat in
//             time leaves it the same.
//   modeLine  the words for the first line of the output.

import crypto from 'node:crypto';

/** What the run does: full, incremental or beats. A final gate and --full always read every beat. */
export function qaMode(opts = {}) {
  if (opts.beats) return 'beats';
  if (opts.full || opts.final) return 'full';
  return opts.changed ? 'incremental' : 'full';
}

/** The options with the mode applied: `changed` is on only for an incremental run. */
export function withMode(opts = {}) {
  const mode = qaMode(opts);
  return { ...opts, mode, changed: mode === 'incremental' };
}

/** A short hash of one beat's own content: the cut list entry and the sound cues that start inside it (time from the beat's start). */
export function beatSig(rawBeat, cues = []) {
  const h = crypto.createHash('sha1');
  h.update(JSON.stringify(rawBeat ?? {}));
  for (const c of cues) h.update(`|${c.file}@${Math.round((c.rel ?? 0) * 1000)}:${c.gain ?? ''}`);
  return h.digest('hex').slice(0, 16);
}

/** The first line of the output: the mode, how many beats were read and how many carried over. */
export function modeLine({ mode, scanned, total, noEarlier, rulesChanged, why }) {
  const carried = total - scanned;
  const n = (k) => `${k} beat${k === 1 ? '' : 's'}`;
  if (mode === 'incremental') {
    const tail = noEarlier ? ', no earlier run' : rulesChanged ? ', QA rules changed' : '';
    return `incremental: ${n(scanned)} scanned, ${n(carried)} carried over${tail}`;
  }
  if (mode === 'beats') return `beats: ${n(scanned)} scanned, ${n(carried)} carried over`;
  return `full: ${n(scanned)} scanned${why ? ` (${why})` : ''}`;
}
