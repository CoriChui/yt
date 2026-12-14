// The music bed: one audio file as long as the timeline, with each music cue of the cut list placed
// under its beats, faded and turned down. roughcut puts it under the picture as a second audio track
// (FCPXML), and the preview mixes it in.
//
// In the cut list:
//   "music": [
//     { "src": "music-title", "from": 1, "to": 3, "gain": -8, "fadeIn": 0.5, "fadeOut": 1.5 },
//     { "src": "music-forgeLit", "from": 44, "gain": -6 }
//   ]
// src is a media key; from and to are beat numbers (1-based, inclusive). Without "to", the cue plays
// its whole file once (a sting). gain is in dB; fades in seconds (defaults 0.5 in, 1 out). A cue
// starts at the top of its file, or "in" seconds into it; "in": "continue" picks the track up where the cue before it on
// the same src stopped. "underVoice": true lets the cue play under the voice (audio.music.duck.depthDb down); without it the
// cue is held silent under speech. "dynamic" (default audio.music.dynamic.enabled) makes the cue follow the beats it plays
// under: off under an ownSound beat, dropped out around a peak beat, deeper under an explaining beat
// (tools/audio/lib/music-duck.mjs).
//
// The level of every cue (fades, gain, ducking under the voice) is one curve from musicEnvelope in music-duck.mjs.
// musicChain turns the curve into an ffmpeg volume expression; the preview and the Resolve render use that chain,
// so they play the same level. The bed's cache stamp includes the speech and the duck settings.
//
// Resolve gets no bed: musicClips makes one clip per cue (audio.music.resolveVolume). "keyframes" points the clip at the
// ready track from its in-point and writes the same curve as volume keyframes; "baked" renders each cue with musicChain to
// its own file. Baked stays the default until the owner's probe import (yt cut probe-music) shows Resolve reads keyframes.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { envelopeVolume, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { MUSIC_DEFAULTS } from '../../audio/lib/music-library.mjs';
import { frames } from './fcpxml.mjs';
import { layPieces, renderPiece } from '../../audio/lib/piece-bed.mjs';
import { capThreads } from '../../core/lib/ffthreads.mjs';

/**
 * Checks the cut list's music cues. Returns [{src, from, to, gain, fadeIn, fadeOut, inSec, underVoice, dynamic?, inContinue?}]
 * and pushes problems. dynamic is there only when the cue sets it. beatsSec: each beat's length on the timeline, in order;
 * a cue with "in": "continue" needs it: it starts where the cue before it on the same src stopped (that cue's inSec plus its
 * length on the timeline, which already has the beats' speed in it; a cue with no "to" counts for its first beat).
 */
export function readMusic(list, media, beatCount, problems, { beatsSec = null } = {}) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    problems.push('music must be a list of cues');
    return [];
  }
  const read = [];
  const played = (c) => {
    let sum = 0;
    for (let b = c.from; b <= (c.to ?? c.from); b++) sum += beatsSec?.[b - 1] ?? 0;
    return sum;
  };
  return list.map((m, i) => {
    const where = `music cue ${i + 1}`;
    if (!m || typeof m !== 'object') {
      problems.push(`${where}: must be an object`);
      return null;
    }
    if (!media[m.src]) problems.push(`${where}: src "${m.src}" is not in media`);
    const okBeat = (n) => Number.isInteger(n) && n >= 1 && n <= beatCount;
    if (!okBeat(m.from)) problems.push(`${where}: from must be a beat number from 1 to ${beatCount}`);
    if (m.to !== undefined && (!okBeat(m.to) || m.to < m.from)) problems.push(`${where}: to must be a beat number from "from" to ${beatCount}`);
    const num = (v, d, name, ok) => {
      if (v === undefined) return d;
      if (typeof v !== 'number' || !Number.isFinite(v) || !ok(v)) problems.push(`${where}: ${name} is out of range`);
      return v;
    };
    const bool = (v, name) => {
      if (v === undefined) return false;
      if (typeof v !== 'boolean') problems.push(`${where}: ${name} must be true or false`);
      return v === true;
    };
    if (m.dynamic !== undefined && typeof m.dynamic !== 'boolean') problems.push(`${where}: dynamic must be true or false`);
    let inSec;
    const cont = m.in === 'continue';
    if (cont) {
      const before = read.filter((c) => c.src === m.src).at(-1);
      if (!before) {
        problems.push(`${where}: in "continue" needs an earlier cue of the same track (${m.src})`);
        inSec = 0;
      } else if (!beatsSec) {
        inSec = 0;
      } else inSec = before.inSec + played(before);
    } else inSec = num(m.in, 0, 'in', (v) => v >= 0);
    const cue = {
      src: m.src,
      from: m.from,
      to: m.to ?? null,
      gain: num(m.gain, 0, 'gain', (v) => v >= -60 && v <= 6),
      fadeIn: num(m.fadeIn, 0.5, 'fadeIn', (v) => v >= 0 && v <= 30),
      fadeOut: num(m.fadeOut, 1, 'fadeOut', (v) => v >= 0 && v <= 30),
      inSec,
      underVoice: bool(m.underVoice, 'underVoice'),
      ...(typeof m.dynamic === 'boolean' ? { dynamic: m.dynamic } : {}),
      ...(cont ? { inContinue: true } : {}),
    };
    read.push(cue);
    return cue;
  }).filter(Boolean);
}

/** The beat tags the dynamic envelope follows, from readCut's beats: [{ ownSound, peak, shows }] (a key only where the beat has it). */
export const beatTags = (beats) => (beats ?? []).map((b) => ({ ...(b.ownSound ? { ownSound: true } : {}), ...(b.peak ? { peak: b.peak } : {}), ...(b.shows ? { shows: b.shows } : {}) }));

/**
 * Where each cue sits on the timeline. beatsSec: each beat's length on the timeline, in order.
 * fileSec(src) -> the file's length. Returns [{src, startSec, durSec, gain, fadeIn, fadeOut, inSec}].
 * A dynamic cue (its own "dynamic", else dynamicDefault) also gets dynamic: true and beats: [{ start, end, ownSound?, peak?,
 * shows? }], the tagged beats from its "from" to its "to" (its first beat for a sting) on the timeline, for musicEnvelope.
 * tags: beatTags of the cut's beats.
 */
export function placeMusic(cues, beatsSec, fileSec, { tags = null, dynamicDefault = false } = {}) {
  const starts = [];
  let t = 0;
  for (const d of beatsSec) {
    starts.push(t);
    t += d;
  }
  return cues.map((c) => {
    const startSec = starts[c.from - 1];
    const left = fileSec(c.src) - c.inSec;
    const want = c.to ? starts[c.to - 1] + beatsSec[c.to - 1] - startSec : left;
    const durSec = Math.min(want, left, t - startSec);
    const out = { ...c, startSec, durSec, fadeIn: Math.min(c.fadeIn, durSec / 2), fadeOut: Math.min(c.fadeOut, durSec / 2) };
    if (!(c.dynamic ?? dynamicDefault)) return out;
    const beats = [];
    for (let b = c.from; b <= (c.to ?? c.from); b++) {
      const tag = tags?.[b - 1];
      if (tag && (tag.ownSound || tag.peak || tag.shows)) beats.push({ start: starts[b - 1], end: starts[b - 1] + beatsSec[b - 1], ...tag });
    }
    return { ...out, dynamic: true, beats };
  });
}

/**
 * One cue's ffmpeg chain: from its in-point for its length, 48 kHz stereo, then the level from the envelope (the fades,
 * the gain and the ducking are all in the points), then delayed to its start. points: musicEnvelope's points for this
 * cue, in timeline seconds. The one place the curve is applied, shared with the Resolve render.
 * The times are counted again after the delay: ffmpeg 8.1 keeps the old ones for a cue with an in-point, and bedFilter's
 * atrim then drops the delay (the cue played at 0 s).
 */
export function musicChain(p, points) {
  const ms = Math.round(p.startSec * 1000);
  return (
    `atrim=start=${p.inSec.toFixed(3)}:duration=${p.durSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
    `aresample=48000,aformat=channel_layouts=stereo,` +
    `${envelopeVolume(points, p.startSec)},adelay=${ms}|${ms},asetpts=N/SR/TB`
  );
}

/** The ffmpeg filter graph that lays the placed cues into one stereo track `totalSec` long. curves: each cue's envelope points. */
export function bedFilter(placed, totalSec, curves) {
  const parts = placed.map((p, i) => `[${i}:a]${musicChain(p, curves[i])}[m${i}]`);
  const mix = placed.length > 1 ? `${placed.map((_, i) => `[m${i}]`).join('')}amix=inputs=${placed.length}:normalize=0:dropout_transition=0,` : `[m0]`;
  return `${parts.join(';')};${mix}${placed.length > 1 ? '' : 'anull,'}apad=whole_dur=${totalSec.toFixed(3)},atrim=duration=${totalSec.toFixed(3)}[bed]`;
}

/** Renders the bed to `out` (48 kHz stereo WAV). files: src -> path. */
export function renderBed(placed, files, totalSec, out, curves) {
  const args = ['-v', 'error', '-y'];
  for (const p of placed) args.push('-i', files[p.src]);
  args.push('-filter_complex', bedFilter(placed, totalSec, curves), '-map', '[bed]', '-c:a', 'pcm_s16le', '-ar', '48000', `${out}.part.wav`);
  const r = spawnSync('ffmpeg', capThreads(args), { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (music bed): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(`${out}.part.wav`, out);
  return out;
}

/**
 * Notes for underVoice cues that sit too close to the voice: the cue's ducked loudness (its track's measured LUFS from the
 * music index, plus the cue's gain, plus the duck depth) must be at least belowVoiceLu under voiceLufs. cues: the cut's
 * music cues; media: key -> file; index: the music index, or null. A cue whose file is not in the index, or has no measured
 * loudness, is skipped; so is everything when the voice's loudness is unknown. Returns plain-text notes.
 */
export function belowVoiceNotes({ cues, media, index, libraryDir, voiceLufs, belowVoiceLu, depthDb }) {
  if (!index?.entries || !Number.isFinite(voiceLufs)) return [];
  const notes = [];
  cues.forEach((c, i) => {
    if (!c.underVoice || !media[c.src]) return;
    const file = path.resolve(media[c.src]);
    const entry = index.entries.find((e) => e.ready && path.resolve(libraryDir, e.ready) === file);
    if (!entry || !Number.isFinite(entry.lufs)) return;
    const under = voiceLufs - (entry.lufs + (c.gain ?? 0) + depthDb);
    if (under < belowVoiceLu) {
      notes.push(`music cue ${i + 1} (${entry.title}) is only ${under.toFixed(1)} LU under the voice when ducked; aim for ${belowVoiceLu} LU or more (lower its gain)`);
    }
  });
  return notes;
}

/** A media file's length in seconds (audio-only files too). */
export function fileSeconds(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${(r.stderr || '').trim()}`);
  return Number(r.stdout.trim());
}

/**
 * The bed for a cut (from readCut) whose beats last beatsSec on the timeline, written to `out`.
 * speech: [{ start, end }] on the same timeline (null: nothing to duck around); duck: audio.music.duck. Each cue's level is
 * musicEnvelope of its placed times and the speech (and, for a dynamic cue, the beats' tags: dynamic is audio.music.dynamic). Returns { file, sec, placed } or null when the cut has no music.
 * Reuses `out` when it was made from the same cues, timings, speech, duck and files.
 */
export function musicBed(cut, beatsSec, out, { speech = null, duck = MUSIC_DEFAULTS.duck, dynamic = MUSIC_DEFAULTS.dynamic, full = false } = {}) {
  if (!cut.music?.length) return null;
  const files = {};
  for (const c of cut.music) {
    const f = cut.media[c.src];
    if (!fs.existsSync(f)) throw new Error(`music file missing: ${f} (audio chip makes the game's tunes)`);
    files[c.src] = f;
  }
  const lens = {};
  const placed = placeMusic(cut.music, beatsSec, (src) => (lens[src] ??= fileSeconds(files[src])), { tags: beatTags(cut.beats ?? []), dynamicDefault: dynamic.enabled });
  const sec = beatsSec.reduce((a, b) => a + b, 0);
  const heard = speech ?? [];
  const curves = placed.map((p) => musicEnvelope(p, heard, duck, dynamic));
  // each cue alone from time 0 (cached), then laid at its start: shifting or editing one cue renders that cue only
  const stats = { rebuilt: 0, reused: 0 };
  const dir = path.join(path.dirname(out), 'music-pieces');
  const pieces = placed.map((p, i) => {
    const chain = musicChain({ ...p, startSec: 0 }, curves[i].map((q) => ({ t: q.t - p.startSec, db: q.db })));
    const src = files[p.src];
    return { file: renderPiece({ chain, src, dir, name: path.basename(src, path.extname(src)), full, stats }), startSec: p.startSec };
  });
  const laid = layPieces(pieces, sec, out, { full, head: [placed, sec, heard] });
  return { file: out, sec, placed, pieces: { ...stats, laid } };
}

/** A level as a keyframe value: "-12dB" (form "db"), or the linear gain factor, "0.251189" (form "linear"). */
export const keyframeValue = (db, form = 'db') =>
  form === 'linear' ? String(Number((10 ** (db / 20)).toFixed(6))) : `${Number(db.toFixed(2))}dB`;

/**
 * The music cues as Resolve clips, one per placed cue (placeMusic), in cut order: [{ file, startFrame, durFrames, inFrame,
 * name, lane, fileFrames?, points? }] for buildFcpxml's extras.music. Each cue's level is musicEnvelope of its times and the
 * speech, the same curve the preview plays.
 *   mode "keyframes": the ready file itself from the in-point (inFrame), the curve as keyframes in the clip's own time, each
 *     value in `form` ("db" or "linear", what the probe showed Resolve reads). Nothing is rendered.
 *   mode "baked": each cue rendered once with musicChain alone to <outDir>/<track>-<hash>.wav (48 kHz stereo 24-bit), its
 *     level in the file, inFrame 0. The hash covers the chain (so the curve), the track and its time stamp.
 * Lanes: -1, or -4 for a cue that starts before the cue on lane -1 ends (then -5 and on, if -4 is busy too).
 * titleOf(src) names the track in the clip name ("Music 2-5 <title>"); without it, the file's name stands in.
 */
export function musicClips(cut, placed, { mode = 'baked', form = 'db', speech = [], duck = MUSIC_DEFAULTS.duck, dynamic = MUSIC_DEFAULTS.dynamic, fps = cut.fps, outDir, titleOf = null } = {}) {
  const lanes = new Array(placed.length);
  const laneEnd = new Map();
  const byStart = placed.map((_, i) => i).sort((a, b) => placed[a].startSec - placed[b].startSec || a - b);
  for (const i of byStart) {
    const s = Math.round(placed[i].startSec * fps);
    let lane = -1;
    if (laneEnd.get(lane) > s) for (lane = -4; laneEnd.get(lane) > s; lane--);
    laneEnd.set(lane, s + Math.max(1, frames(placed[i].durSec, fps)));
    lanes[i] = lane;
  }
  const lens = {};
  return placed.map((p, i) => {
    const file = cut.media[p.src];
    if (!file || !fs.existsSync(file)) throw new Error(`music file missing: ${file ?? p.src}`);
    const curve = musicEnvelope(p, speech ?? [], duck, dynamic);
    const startFrame = Math.round(p.startSec * fps);
    const title = (titleOf && titleOf(p.src)) || path.basename(file, path.extname(file));
    const name = `Music ${p.to ? `${p.from}-${p.to}` : p.from} ${title}`;
    if (mode === 'keyframes') {
      const fileFrames = frames((lens[file] ??= fileSeconds(file)), fps);
      const inFrame = Math.round(p.inSec * fps);
      const durFrames = Math.max(1, Math.min(frames(p.durSec, fps), fileFrames - inFrame));
      // whole frames: two points that land in one frame keep the later level, so a fade shorter than a frame starts at the
      // level the preview reaches within that frame
      const points = [];
      for (const q of curve) {
        const frame = inFrame + Math.round((q.t - p.startSec) * fps);
        const value = keyframeValue(q.db, form);
        if (points.length && points[points.length - 1].frame === frame) points[points.length - 1] = { frame, value };
        else points.push({ frame, value });
      }
      return { file, startFrame, durFrames, inFrame, fileFrames, name, lane: lanes[i], points };
    }
    if (mode !== 'baked') throw new Error(`audio.music.resolveVolume must be "keyframes" or "baked", not "${mode}"`);
    // the cue on its own: the chain from time 0, with the curve moved to the cue's start
    const chain = musicChain({ ...p, startSec: 0 }, curve.map((q) => ({ t: q.t - p.startSec, db: q.db })));
    const hash = crypto.createHash('sha1').update(JSON.stringify([chain, file, fs.statSync(file).mtimeMs])).digest('hex').slice(0, 16);
    fs.mkdirSync(outDir, { recursive: true });
    // Resolve shows the file name, not the clip name: keep the track's name in front of the hash
    const out = path.join(outDir, `${path.basename(file, path.extname(file))}-${hash}.wav`);
    if (!fs.existsSync(out)) {
      const part = `${out}.part.wav`;
      const r = spawnSync('ffmpeg', capThreads(['-v', 'error', '-y', '-i', file, '-filter_complex', `[0:a]${chain}[m]`, '-map', '[m]', '-c:a', 'pcm_s24le', '-ar', '48000', '-ac', '2', part]), { encoding: 'utf8' });
      if (r.error || r.status !== 0) throw new Error(`ffmpeg (music cue ${i + 1}): ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join('\n')}`);
      fs.renameSync(part, out);
    }
    const durFrames = Math.max(1, Math.min(frames(p.durSec, fps), frames((lens[out] ??= fileSeconds(out)), fps)));
    return { file: out, startFrame, durFrames, inFrame: 0, name, lane: lanes[i] };
  });
}
