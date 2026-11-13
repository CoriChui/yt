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
// starts at the top of its file, or "in" seconds into it. "underVoice": true lets the cue play 10 dB down under
// the voice; without it the cue is held silent under speech (tools/audio/lib/music-duck.mjs).
//
// The level of every cue (fades, gain, ducking under the voice) is one curve from musicEnvelope in music-duck.mjs.
// musicChain turns the curve into an ffmpeg volume expression; the preview and the Resolve render use that chain,
// so they play the same level. The bed's cache stamp includes the speech and the duck settings.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { envelopeExpr, musicEnvelope } from '../../audio/lib/music-duck.mjs';
import { MUSIC_DEFAULTS } from '../../audio/lib/music-library.mjs';

/** Checks the cut list's music cues. Returns [{src, from, to, gain, fadeIn, fadeOut, inSec, underVoice}] and pushes problems. */
export function readMusic(list, media, beatCount, problems) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    problems.push('music must be a list of cues');
    return [];
  }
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
    return {
      src: m.src,
      from: m.from,
      to: m.to ?? null,
      gain: num(m.gain, 0, 'gain', (v) => v >= -60 && v <= 6),
      fadeIn: num(m.fadeIn, 0.5, 'fadeIn', (v) => v >= 0 && v <= 30),
      fadeOut: num(m.fadeOut, 1, 'fadeOut', (v) => v >= 0 && v <= 30),
      inSec: num(m.in, 0, 'in', (v) => v >= 0),
      underVoice: bool(m.underVoice, 'underVoice'),
    };
  }).filter(Boolean);
}

/**
 * Where each cue sits on the timeline. beatsSec: each beat's length on the timeline, in order.
 * fileSec(src) -> the file's length. Returns [{src, startSec, durSec, gain, fadeIn, fadeOut, inSec}].
 */
export function placeMusic(cues, beatsSec, fileSec) {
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
    return { ...c, startSec, durSec, fadeIn: Math.min(c.fadeIn, durSec / 2), fadeOut: Math.min(c.fadeOut, durSec / 2) };
  });
}

/**
 * One cue's ffmpeg chain: from its in-point for its length, 48 kHz stereo, then the level from the envelope (the fades,
 * the gain and the ducking are all in the points), then delayed to its start. points: musicEnvelope's points for this
 * cue, in timeline seconds. The one place the curve is applied, shared with the Resolve render.
 */
export function musicChain(p, points) {
  const ms = Math.round(p.startSec * 1000);
  return (
    `atrim=start=${p.inSec.toFixed(3)}:duration=${p.durSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
    `aresample=48000,aformat=channel_layouts=stereo,` +
    `volume=eval=frame:volume='${envelopeExpr(points, p.startSec)}',adelay=${ms}|${ms}`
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
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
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
 * musicEnvelope of its placed times and the speech. Returns { file, sec, placed } or null when the cut has no music.
 * Reuses `out` when it was made from the same cues, timings, speech, duck and files.
 */
export function musicBed(cut, beatsSec, out, { speech = null, duck = MUSIC_DEFAULTS.duck } = {}) {
  if (!cut.music?.length) return null;
  const files = {};
  for (const c of cut.music) {
    const f = cut.media[c.src];
    if (!fs.existsSync(f)) throw new Error(`music file missing: ${f} (audio chip makes the game's tunes)`);
    files[c.src] = f;
  }
  const lens = {};
  const placed = placeMusic(cut.music, beatsSec, (src) => (lens[src] ??= fileSeconds(files[src])));
  const sec = beatsSec.reduce((a, b) => a + b, 0);
  const heard = speech ?? [];
  const curves = placed.map((p) => musicEnvelope(p, heard, duck));
  const stamp = JSON.stringify([placed, sec, heard, duck, Object.values(files).map((f) => [f, fs.statSync(f).mtimeMs])]);
  if (!(fs.existsSync(out) && fs.existsSync(`${out}.json`) && fs.readFileSync(`${out}.json`, 'utf8') === stamp)) {
    renderBed(placed, files, sec, out, curves);
    fs.writeFileSync(`${out}.json`, stamp);
  }
  return { file: out, sec, placed };
}
