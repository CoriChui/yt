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

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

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

/** The ffmpeg filter graph that lays the placed cues into one stereo track `totalSec` long. */
export function bedFilter(placed, totalSec) {
  const parts = placed.map((p, i) => {
    const ms = Math.round(p.startSec * 1000);
    return (
      `[${i}:a]atrim=start=${p.inSec.toFixed(3)}:duration=${p.durSec.toFixed(3)},asetpts=PTS-STARTPTS,` +
      `aresample=48000,aformat=channel_layouts=stereo,` +
      // afade with d=0 falls back to its default length, so a zero fade is left out
      (p.fadeIn > 0 ? `afade=t=in:d=${p.fadeIn.toFixed(3)},` : '') +
      (p.fadeOut > 0 ? `afade=t=out:st=${(p.durSec - p.fadeOut).toFixed(3)}:d=${p.fadeOut.toFixed(3)},` : '') +
      `volume=${p.gain}dB,adelay=${ms}|${ms}[m${i}]`
    );
  });
  const mix = placed.length > 1 ? `${placed.map((_, i) => `[m${i}]`).join('')}amix=inputs=${placed.length}:normalize=0:dropout_transition=0,` : `[m0]`;
  return `${parts.join(';')};${mix}${placed.length > 1 ? '' : 'anull,'}apad=whole_dur=${totalSec.toFixed(3)},atrim=duration=${totalSec.toFixed(3)}[bed]`;
}

/** Renders the bed to `out` (48 kHz stereo WAV). files: src -> path. */
export function renderBed(placed, files, totalSec, out) {
  const args = ['-v', 'error', '-y'];
  for (const p of placed) args.push('-i', files[p.src]);
  args.push('-filter_complex', bedFilter(placed, totalSec), '-map', '[bed]', '-c:a', 'pcm_s16le', '-ar', '48000', `${out}.part.wav`);
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (music bed): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(`${out}.part.wav`, out);
  return out;
}

/** A media file's length in seconds (audio-only files too). */
export function fileSeconds(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${(r.stderr || '').trim()}`);
  return Number(r.stdout.trim());
}

/**
 * The bed for a cut (from readCut) whose beats last beatsSec on the timeline, written to `out`.
 * Returns { file, sec, placed } or null when the cut has no music. Reuses `out` when it was made
 * from the same cues, timings and files.
 */
export function musicBed(cut, beatsSec, out) {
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
  const stamp = JSON.stringify([placed, sec, Object.values(files).map((f) => [f, fs.statSync(f).mtimeMs])]);
  if (!(fs.existsSync(out) && fs.existsSync(`${out}.json`) && fs.readFileSync(`${out}.json`, 'utf8') === stamp)) {
    renderBed(placed, files, sec, out);
    fs.writeFileSync(`${out}.json`, stamp);
  }
  return { file: out, sec, placed };
}
