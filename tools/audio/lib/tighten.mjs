// yt audio tighten: closes the dead air after a line once the voice is timed (yt audio retime). Ported from the episode 1 tool
// (nes-rebuild tools/voice/tighten.py). For each line whose next line starts more than audio.tighten.targetPauseSec after it
// ends, the tail of the line's own beat is:
//   trimmed, when the picture there is idle (mean frame-to-frame change under motionThreshold), or
//   sped up (at most maxSpeed), when it moves (a fall, an animation) or when the next beat goes on from where this one ends
//   (a slice of one recording: trimming would jump over footage), so nothing that happens is lost.
// Never below keepSec after the voice, never a beat under minBeatSec, never before a sound cue in the beat, never a beat marked
// ownSound. A line with voiceSpan (lib/voice-runs.mjs) has its group's time, so its pause is closed on the group's last beat.
// It only proposes; yt audio tighten --write applies it, with the sound cues moved along (retime's moveCues).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

import { readCut } from '../../roughcut/lib/cut.mjs';
import { fmtTimeline, parseTime, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { moveCues, speedForFrames, voicePieces, withLength } from './retime.mjs';
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs';

const DEFAULTS = JSON.parse(fs.readFileSync(new URL('../../../config/defaults.json', import.meta.url), 'utf8')).audio.tighten;

/** A gap only this much over the target is left alone: under 0.1 s it is not heard. */
export const MIN_CLOSE_SEC = 0.1;
/** Defaults for audio.tighten.cueHoldSec and joinedSec (config/defaults.json has them with their whys). */
export const CUE_HOLD_SEC = 0.6;
export const JOINED_SEC = 0.25;

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Mean frame-to-frame change (0 to 255) of a recording between two source times, from ffmpeg's frame difference on a
 * 320 px wide gray copy; null when the file can't be read or has no video there.
 */
export function measureMovement(file, fromSec, toSec) {
  if (!file || !fs.existsSync(file) || !(toSec > fromSec)) return null;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(fromSec), '-to', String(toSec), '-i', file, '-vf', 'scale=320:-1,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) return null;
  const v = String(r.stdout).split('\n').filter((l) => l.includes('YAVG=')).map((l) => Number(l.split('=')[1])).filter(Number.isFinite);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/**
 * spans: the voice's saved spans on this cut (matchSpans). opts: { lead, tail, config, cfg (audio.tighten), motion(file, from, to) }.
 * Returns { cut (a new raw cut list), changes: [{ beat, label, at, action: 'trim' | 'speed', trimSec?, speed?, savedSec, tailMotion,
 * gapBefore, gapAfter, why }], skipped: [{ beat, label, at, gap, why }], cues, changed, report }.
 */
export function tightenPlan(raw, spans, { lead, tail, config = null, cfg = config?.audio?.tighten ?? DEFAULTS, motion = measureMovement } = {}) {
  const read = readCut(raw, { config });
  const { fps } = read;
  const starts = timelineStarts(read);
  const cut = JSON.parse(JSON.stringify(raw));
  const pieces = voicePieces(raw, read, spans, { lead, tail, joinGap: config?.audio?.joinGapSec }).map((p) => ({ beat: p.beat, start: p.toTimeline(p.from), end: p.toTimeline(p.to) })).sort((a, b) => a.start - b.start);
  const cueAts = (Array.isArray(raw.sfx) ? raw.sfx : []).map((c) => parseTime(c.at, 'at'));
  const changes = [];
  const skipped = [];
  const runs = voiceRuns(raw.beats);
  const label = (k) => (raw.beats[k].label ? ` "${raw.beats[k].label}"` : '');
  for (let n = 0; n + 1 < pieces.length; n++) {
    const a = pieces[n];
    const b = pieces[n + 1];
    const gap = b.start - a.end;
    if (gap - cfg.targetPauseSec <= MIN_CLOSE_SEC) continue;
    if (runs.continues[b.beat - 1] === a.beat - 1) continue; // the halves of one sentence: their gap is audio.joinGapSec
    const k = Math.max(a.beat - 1, runs.groupEnd[a.beat - 1]);
    const rb = read.beats[k];
    const frames = starts[k].endFrame - starts[k].startFrame;
    const length = frames / fps;
    const skip = (why) => skipped.push({ beat: k + 1, label: raw.beats[k].label ?? '', at: round3(starts[k].end), gap: round3(gap), why });
    if (raw.beats[k].ownSound === true) { skip('marked ownSound: its own sound is the point, so no trim and no speed change'); continue; }
    if (rb.kind !== 'clip') { skip('not footage (a placeholder or a designed scene): change its length by hand'); continue; }
    if (b.beat === a.beat) continue;
    const excess = gap - cfg.targetPauseSec;
    const voiceEnd = a.end - starts[k].start;
    const bounds = [['keepSec after the voice', length - (voiceEnd + cfg.keepSec)], ['minBeatSec', length - cfg.minBeatSec]];
    const cue = Math.max(-Infinity, ...cueAts.filter((t) => t >= starts[k].start - 1e-9 && t < starts[k].end - 1e-9).map((t) => t - starts[k].start));
    if (Number.isFinite(cue)) bounds.push([`the sound cue at ${cue.toFixed(2)} s into the beat`, length - (cue + (cfg.cueHoldSec ?? CUE_HOLD_SEC))]);
    const [limit, room] = bounds.reduce((m, x) => (x[1] < m[1] ? x : m));
    const cutSec = Math.min(excess, room);
    if (cutSec < MIN_CLOSE_SEC) { skip(`no room: ${limit} leaves ${Math.max(0, room).toFixed(2)} s to take`); continue; }
    const cutFrames = Math.floor(cutSec * fps + 1e-6);
    const speed0 = rb.speed ?? 1;
    const nb = read.beats[k + 1];
    const joined = nb?.kind === 'clip' && nb.src === rb.src && Math.abs(nb.inSec - (rb.inSec + rb.durSec)) <= (cfg.joinedSec ?? JOINED_SEC);
    let m = null;
    if (!joined) {
      const t1 = rb.inSec + length * speed0;
      m = motion(read.media[rb.src], rb.inSec + (length - cutSec) * speed0, Math.min(t1, rb.inSec + rb.durSec));
      if (m === null) { skip('its footage could not be read to measure the tail'); continue; }
    }
    const before = round3(gap);
    const set = {};
    let change;
    if (!joined && m <= cfg.motionThreshold) {
      const newFrames = frames - cutFrames;
      const c = withLength(raw.beats[k], (newFrames / fps) * speed0);
      set[c.field] = [c.from, c.to];
      const savedSec = round3(cutFrames / fps);
      change = { beat: k + 1, label: raw.beats[k].label ?? '', at: round3(starts[k].end - savedSec), action: 'trim', trimSec: savedSec, savedSec, tailMotion: round3(m), gapBefore: before, gapAfter: round3(gap - savedSec), why: `the tail is idle (mean frame change ${m.toFixed(2)}, under ${cfg.motionThreshold}): trimmed ${savedSec.toFixed(2)} s` };
    } else {
      const factor = Math.min(cfg.maxSpeed, frames / (frames - cutFrames));
      const newFrames = Math.ceil(frames / factor - 1e-6);
      const savedSec = round3((frames - newFrames) / fps);
      if (savedSec < MIN_CLOSE_SEC) { skip(`sped up to at most ${cfg.maxSpeed} it would save only ${savedSec.toFixed(2)} s`); continue; }
      const speed = speedForFrames(rb.durSec, fps, newFrames);
      set.speed = [raw.beats[k].speed, speed];
      set.speedBy = [raw.beats[k].speedBy, { by: 'tighten', speed }];
      change = { beat: k + 1, label: raw.beats[k].label ?? '', at: round3(starts[k].end - savedSec), action: 'speed', speed, savedSec, tailMotion: m === null ? null : round3(m), gapBefore: before, gapAfter: round3(gap - savedSec), why: `${joined ? `beat ${k + 2} goes on from the same recording, so trimming would jump over footage` : `the tail moves (mean frame change ${m.toFixed(2)}, over ${cfg.motionThreshold})`}: played at speed ${speed} (was ${speed0}), ${savedSec.toFixed(2)} s shorter` };
    }
    for (const [key, [, v]] of Object.entries(set)) cut.beats[k][key] = v;
    changes.push({ ...change, set });
  }
  const cues = changes.length ? moveCues(cut, starts, config) : [];
  const total = starts.at(-1).end;
  const saved = changes.reduce((s, c) => s + c.savedSec, 0);
  const lines = [...changes.map((c) => ({ at: c.at, text: `${fmtTimeline(c.at)}  beat ${c.beat}${c.label ? ` "${c.label}"` : ''}: ${c.why}; the pause to the next line goes from ${c.gapBefore.toFixed(2)} s to ${c.gapAfter.toFixed(2)} s` })), ...skipped.map((s) => ({ at: s.at, text: `${fmtTimeline(s.at)}  beat ${s.beat}${s.label ? ` "${s.label}"` : ''}: left alone, ${s.why} (the pause to the next line is ${s.gap.toFixed(2)} s)` }))].sort((x, y) => x.at - y.at).map((l) => l.text);
  lines.push(changes.length ? `${changes.length} beat${changes.length > 1 ? 's' : ''} change, the cut goes from ${fmtTimeline(total)} to ${fmtTimeline(total - saved)}` : `nothing to tighten: every pause is within ${cfg.targetPauseSec} s or cannot be closed`);
  if (cues.length) lines.push(`${cues.length === 1 ? '1 sound cue moves' : `${cues.length} sound cues move`} with the beats (the first: ${cues[0].file} ${fmtTimeline(parseTime(cues[0].at, 'at'))} -> ${fmtTimeline(cues[0].to)})`);
  return { cut, changes, skipped, cues, changed: changes.length > 0, report: lines.join('\n') };
}
