// What yt export check judges beyond mixcheck's lines: the export's length against the timeline the build made, and the
// loudness steps between beats on the real mix (the same rule as QA's loudness-step, lib/qa-guards.mjs). Also which file
// to check when none is named, and the summary line. Nothing here runs ffmpeg; videoDuration reads one header with ffprobe.
import { spawnSync } from 'node:child_process';

import { beatLoudness } from '../../roughcut/lib/loudness.mjs';
import { loudnessSteps } from '../../roughcut/lib/qa-guards.mjs';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';

export { newestExport } from './newest.mjs';

/**
 * The video stream's length in seconds from ffprobe (a header read, not a scan), or null when the file has no video stream
 * or ffprobe cannot read it. The container's length is the longest stream, and an AAC track runs past the picture by its
 * encoder padding (often 20 to 50 ms), so the picture is what matches the timeline.
 */
export function videoDuration(file, spawn = spawnSync) {
  const r = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (r.error || r.status !== 0) return null;
  const d = Number.parseFloat(String(r.stdout).trim().split('\n')[0]);
  return Number.isFinite(d) ? d : null;
}

const TOLERANCE = { frames: 2, ms: 50 };

/**
 * A draft timeline (yt build --draft) fails the export check, so packaging never takes it: its "I" lines and voice
 * approvals were only warnings. A normal timeline is ok.
 */
export function judgeDraft(timeline) {
  if (!timeline?.draft) return { name: 'draft', level: 'ok', text: 'draft       no, a full build' };
  return { name: 'draft', level: 'fail', text: `draft       the draft timeline "${timeline.timelineName}" never counts as final; build without --draft (yt build --resolve), export that timeline and check again` };
}

/**
 * A final built with --skip (yt build --skip honesty,qa --why "...") names the steps it left out in its timeline record.
 * The export check lists them as a warning, so a skipped check never passes silently. A normal build is ok.
 */
export function judgeSkipped(timeline) {
  const steps = timeline?.skipped?.steps ?? [];
  if (!steps.length) return { name: 'skipped', level: 'ok', text: 'skipped     no, every build step ran' };
  return { name: 'skipped', level: 'warn', steps, text: `skipped     the build left out ${steps.join(', ')} on the owner's words${timeline.skipped.why ? ` ("${timeline.skipped.why}")` : ''}; those checks did not run for "${timeline.timelineName}"` };
}

/**
 * The export's length against the timeline record. Off by more than tolerance.frames frames or tolerance.ms ms, whichever
 * is larger (export.lengthTolerance), fails naming both lengths.
 */
export function judgeLength(durationSec, timeline, tolerance = TOLERANCE) {
  const { fps, frames, totalSec, timelineName } = timeline;
  const tl = `the timeline "${timelineName}" is ${totalSec.toFixed(2)} s (${frames} frames)`;
  if (!Number.isFinite(durationSec)) return { name: 'length', level: 'fail', value: null, timelineSec: totalSec, text: `length      could not read the export's length; ${tl}` };
  const allow = Math.max((tolerance.frames ?? TOLERANCE.frames) / fps, (tolerance.ms ?? TOLERANCE.ms) / 1000);
  const off = Math.abs(durationSec - totalSec) > allow + 1e-6;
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
