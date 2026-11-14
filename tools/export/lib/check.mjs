// What yt export check judges beyond mixcheck's lines: the export's length against the timeline the build made, and the
// loudness steps between beats on the real mix (the same rule as QA's loudness-step, lib/qa-guards.mjs). Also which file
// to check when none is named, and the summary line. Nothing here runs ffmpeg.
import fs from 'node:fs';
import path from 'node:path';

import { beatLoudness } from '../../roughcut/lib/loudness.mjs';
import { loudnessSteps } from '../../roughcut/lib/qa-guards.mjs';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';

const EXPORT = /\.(mp4|mov)$/i;

/** The newest .mp4 or .mov in the export folder (dotfiles left out): { file }, or { error } naming what is missing. */
export function newestExport(dir) {
  if (!fs.existsSync(dir)) return { error: `no export folder ${dir}; export from Resolve into it (export.dir), or name the file` };
  const files = fs.readdirSync(dir)
    .filter((n) => EXPORT.test(n) && !n.startsWith('.'))
    .map((n) => path.join(dir, n))
    .filter((f) => fs.statSync(f).isFile());
  if (!files.length) return { error: `no .mp4 or .mov in ${dir}; export from Resolve into it, or name the file` };
  const mtime = (f) => fs.statSync(f).mtimeMs;
  return { file: files.reduce((best, f) => (mtime(f) > mtime(best) ? f : best)) };
}

/** The export's length against the timeline record: more than one frame off fails, naming both lengths. */
export function judgeLength(durationSec, timeline) {
  const { fps, frames, totalSec, timelineName } = timeline;
  const tl = `the timeline "${timelineName}" is ${totalSec.toFixed(2)} s (${frames} frames)`;
  if (!Number.isFinite(durationSec)) return { name: 'length', level: 'fail', value: null, timelineSec: totalSec, text: `length      could not read the export's length; ${tl}` };
  const off = Math.abs(durationSec - totalSec) > 1 / fps + 1e-6;
  const own = `${durationSec.toFixed(2)} s (${Math.round(durationSec * fps)} frames)`;
  return {
    name: 'length', level: off ? 'fail' : 'ok', value: Math.round(durationSec * 1000) / 1000, timelineSec: totalSec,
    text: off ? `length      the export is ${own}, ${tl}: export the newest timeline whole` : `length      ${own}, the same as the timeline "${timelineName}"`,
  };
}

/**
 * The loudness steps between neighbouring beats on the export. frames: measureMix's momentary loudness; the beats come
 * from the timeline record. maxStepLu null: the largest step is a warning; a number: every step above it fails.
 */
export function judgeSteps(frames, timeline, maxStepLu, windowSec) {
  const beats = timeline.beats;
  const lufs = beatLoudness(frames, beats, { windowSec });
  const steps = loudnessSteps(lufs, maxStepLu ?? null);
  const limit = maxStepLu ?? null;
  if (!steps.length) return { name: 'steps', level: 'ok', steps: [], text: `steps       none between beats${limit === null ? '' : ` over ${limit} LU`}` };
  const say = (s) => {
    const b = beats[s.beat - 1];
    return `${Math.abs(s.step).toFixed(1)} LU ${s.step > 0 ? 'louder' : 'quieter'} at beat ${s.beat}${b.label ? ` "${b.label}"` : ''} (${fmtTimeline(b.start)}) than beat ${s.beat - 1} (${s.from.toFixed(1)} to ${s.to.toFixed(1)} LUFS)`;
  };
  const out = steps.map((s) => ({ beat: s.beat, at: beats[s.beat - 1].start, from: s.from, to: s.to, step: s.step }));
  if (limit === null) return { name: 'steps', level: 'warn', steps: out, text: `steps       ${say(steps[0])}; the largest step, a warning until loudness.maxStepLu is set` };
  return { name: 'steps', level: 'fail', steps: out, text: `steps       ${steps.length} over ${limit} LU: ${steps.map(say).join('; ')}` };
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The last line: PASS or FAIL, the counts, the file and the timeline. */
export function summary({ checks, file, timelineName }) {
  const fails = checks.filter((c) => c.level === 'fail').length;
  const warns = checks.filter((c) => c.level === 'warn').length;
  const counts = [...(fails ? [count(fails, 'fail')] : []), ...(warns ? [count(warns, 'warning')] : [])];
  return `export check: ${fails ? 'FAIL' : 'PASS'}${counts.length ? ` (${counts.join(', ')})` : ''} for ${file}, timeline "${timelineName}"`;
}
