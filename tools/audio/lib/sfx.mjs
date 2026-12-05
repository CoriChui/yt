// Sound cues: short effect sounds from the licensed library (the cue folder, config audio.sfx.dir; each sound has a line in the repo's SOURCES.md),
// one quiet cue per visual event. AGENTS.md: from the library only, each file with its SOURCES.md line. Generated effects
// are allowed when `yt audio sfx gen` filed them with a licence record (owner, 2026-12-05); other agent-made sound is not,
// except a data-sonification cue (owner exception 2026-11-19, kept in the video's own audio/sonification folder). A cue
// never peaks above the voice.
//
// In the cut list:
//   "sfx": [ { "at": "0:07.5", "file": "tick.wav", "gain": -9, "pitch": 2 } ]
// at is a timeline time (h:mm:ss, m:ss or seconds). file is a name in the library folder (config audio.sfx.dir).
// gain is in dB (default -6), pitch in semitones (default 0, -12 to 12). The mix gives each cue a short
// fade-out tail (audio.sfx.tailMs) and turns it down until its peak is at least audio.sfx.maxBelowVoiceDb under the
// voice's peak. The cues are mixed into the preview as one bed, next to the voice and the music bed. The loudness
// check hears the preview, so the cues count in it. yt cut timeline renders each cue to its own file with the same
// chain and level (renderCueFiles) and puts them on their own audio lane in the FCPXML.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { FOUNDATION_ROOT } from '../../core/lib/foundation.mjs';
import { memeDir } from '../../meme/lib/vault.mjs';
import { memeSettings } from '../../meme/lib/py.mjs';
import { fileSeconds } from '../../roughcut/lib/music.mjs';
import { parseTime } from '../../roughcut/lib/timeline.mjs';
import { capThreads } from '../../core/lib/ffthreads.mjs';

export const SFX_DEFAULTS = {
  dir: '~/Movies/yt/sfx/assets',
  sources: 'assets/sfx/SOURCES.md',
  library: '~/Movies/yt/sfx',
  downloads: '~/Downloads',
  alternatives: 8,
  studio: { idleMinutes: 60, port: 0 },
  freesound: { maxSec: 6 },
  house: { perKind: 16, kinds: ['tap', 'click', 'swish', 'whoosh', 'reveal', 'fail', 'impact', 'pop'] },
  maxBelowVoiceDb: 12,
  tailMs: 150,
};
const DEFAULT_GAIN = -6;

/** config audio.sfx with the defaults under it (studio, freesound and house merge key by key). */
export const sfxSettings = (config) => {
  const c = config?.audio?.sfx;
  return { ...SFX_DEFAULTS, ...c, studio: { ...SFX_DEFAULTS.studio, ...c?.studio }, freesound: { ...SFX_DEFAULTS.freesound, ...c?.freesound }, house: { ...SFX_DEFAULTS.house, ...c?.house } };
};

/** The cue folder, absolute (a relative dir is inside the foundation). It lives outside the repo by default. */
export const sfxDir = (config) => path.resolve(FOUNDATION_ROOT, expandHome(sfxSettings(config).dir));

/** The licence list (SOURCES.md), absolute. A relative path is inside the foundation. */
export const sfxSources = (config) => path.resolve(FOUNDATION_ROOT, expandHome(sfxSettings(config).sources));

/**
 * The names SOURCES.md lists under "## In the library" (lines "- name | URL | licence | date"): the cue files with a licence record.
 * null (no check) when there's no SOURCES.md, or when it lists none of the cue folder's files: then it isn't this folder's list
 * (a test's or a scratch folder).
 */
export function sourcedNames(config, dir = sfxDir(config)) {
  const file = sfxSources(config);
  if (!fs.existsSync(file) || !fs.existsSync(dir)) return null;
  const names = new Set();
  let inLib = false;
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (/^##\s/.test(line)) inLib = /^##\s+In the library\b/.test(line);
    else if (inLib) { const m = /^-\s+([^|\s][^|]*?)\s*\|/.exec(line); if (m) names.add(m[1]); }
  }
  return fs.readdirSync(dir).some((f) => names.has(f)) ? names : null;
}

/** The sound library folder (inbox, index, cue folder), absolute. */
export const sfxLibrary = (config) => path.resolve(FOUNDATION_ROOT, expandHome(sfxSettings(config).library));

/**
 * The folder that holds the tones of data-sonification shots for one video: <output>/audio/sonification. These are the one agent-made
 * sound allowed (AGENTS.md, owner exception 2026-11-19). A cue names its shot in "sonification" and its file is in this folder.
 */
export const sonificationDir = (config) => path.join(config.paths.output, 'audio', 'sonification');

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * Checks the cut list's sfx cues. Returns [{ at, file, gain, pitch }] (plus meme for a meme cue, whose file is looked up in memeDir, or sonification for a data-sonification cue, whose file is looked up in sonificationDir) and pushes problems. totalSec: the cut's length;
 * fps: the timeline's frame rate, when totalSec is whole frames. A cue up to one frame past the end is let through: the studio saves
 * the end as the total rounded to 3 places, which can be a hair past it, and placeSfx drops a cue that starts at or after the end anyway.
 * dir and has(file) say what the library holds (the defaults read config and the disk).
 */
export function readSfx(list, { config = null, dir = sfxDir(config), has = (f) => fs.existsSync(path.join(dir, f)), sourced = null, memeDir = null, hasMeme = (f) => fs.existsSync(path.join(memeDir, f)), sonificationDir = null, hasSonification = (f) => fs.existsSync(path.join(sonificationDir, f)), totalSec = Infinity, fps = null, problems }) {
  const endSec = totalSec + (fps ? 1 / fps : 0);
  if (list === undefined) return [];
  if (!Array.isArray(list)) {
    problems.push('sfx must be a list of cues');
    return [];
  }
  const out = [];
  list.forEach((c, i) => {
    const where = `sfx cue ${i + 1}`;
    if (!c || typeof c !== 'object' || Array.isArray(c)) return problems.push(`${where}: must be an object`);
    let ok = true;
    const bad = (msg) => {
      problems.push(`${where}: ${msg}`);
      ok = false;
    };
    let at = null;
    if (c.at === undefined) bad('at is missing: the timeline time of the cue');
    else {
      try {
        at = parseTime(c.at, 'at');
        if (at > endSec + 1e-6) bad(`at ${c.at} is after the end of the cut`);
      } catch (e) {
        bad(e.message);
      }
    }
    if (c.meme !== undefined && (typeof c.meme !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(c.meme))) bad('meme must be a vault id (lowercase letters, digits and dashes)');
    if (c.sonification !== undefined && (typeof c.sonification !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(c.sonification))) bad('sonification must be a shot id (lowercase letters, digits and dashes)');
    if (c.meme !== undefined && c.sonification !== undefined) bad('a cue cannot be both a meme and a sonification');
    // a meme cue's file is in the video's meme folder, a sonification cue's in its sonification folder, not in the sound library
    if (c.meme !== undefined && c.sonification !== undefined) {
      // already named above
    } else if (c.sonification !== undefined) {
      if (typeof c.file !== 'string' || !c.file || c.file !== path.basename(c.file)) bad('file must be a name in the sonification folder, with no path');
      else if (!sonificationDir) bad('no output folder to find the sonification file in');
      else if (!hasSonification(c.file)) bad(`sonification file "${c.file}" at ${c.at} is not in the sonification folder (${sonificationDir}); it must be a data-sonification tone made for this video`);
    } else if (c.meme !== undefined) {
      if (typeof c.file !== 'string' || !c.file || c.file !== path.basename(c.file)) bad('file must be a name in the meme folder, with no path');
      else if (!memeDir) bad('no output folder to find the meme file in');
      else if (!hasMeme(c.file)) bad(`meme file "${c.file}" at ${c.at} is not in the meme folder (${memeDir}); run yt meme get`);
    } else if (typeof c.file !== 'string' || !c.file || c.file !== path.basename(c.file)) bad('file must be a name in the library folder, with no path');
    else if (!has(c.file)) bad(`file "${c.file}" is not in the sound library (${dir}); see ${sfxSources(config)}`);
    else if (sourced && !sourced.has(c.file)) bad(`file "${c.file}" has no line in ${sfxSources(config)}: a sound with no licence record (a loose or agent-made file) can't be a cue; file it through the library (yt audio sfx index, then apply)`);
    const num = (v, d, name, lo, hi) => {
      if (v === undefined) return d;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) bad(`${name} is out of range (${lo} to ${hi})`);
      return v;
    };
    const gain = num(c.gain, DEFAULT_GAIN, 'gain', -60, 0);
    const pitch = num(c.pitch, 0, 'pitch', -12, 12);
    if (ok) out.push({ at, file: c.file, gain, pitch, ...(c.meme !== undefined ? { meme: c.meme } : {}), ...(c.sonification !== undefined ? { sonification: c.sonification } : {}) });
  });
  return out;
}

/** A timeline time as a time in the preview: the same offset into the same beat. Times are seconds. */
export function toPreviewTime(t, timelineStarts, previewStarts) {
  let i = 0;
  while (i + 1 < timelineStarts.length && timelineStarts[i + 1] <= t + 1e-9) i++;
  return previewStarts[i] + (t - timelineStarts[i]);
}

/** Cues placed in the preview, by start: [{ ...cue, startSec, durSec }]; a cue is cut off at the end of the preview. */
export function placeSfx(cues, { timelineStarts, previewStarts, fileSec, totalSec }) {
  return cues
    .map((c) => {
      const startSec = round3(toPreviewTime(c.at, timelineStarts, previewStarts));
      return { ...c, startSec, durSec: round3(Math.min(fileSec(c.file, c), totalSec - startSec)) };
    })
    .filter((c) => c.durSec > 0)
    .sort((a, b) => a.startSec - b.startSec);
}

/** Where a cue's peak must stay under: the voice's peak minus maxBelow dB, or null with no voice. */
export const cueCeilingDb = (voicePeak, maxBelow) => (Number.isFinite(voicePeak) ? voicePeak - maxBelow : null);

/**
 * The voice peak the cues are held under: { peak, assumed }. A voice file that exists is measured. With no voice yet
 * (none set, or the file is missing) it is the peak yt audio brings a voice to (audio.peakDbtp minus audio.peakMargin),
 * so effects on a temp or no voice play at the level they will have under the real one, not at whatever they were written.
 */
export function voicePeakFor(file, config, measure = peakDb) {
  if (file && fs.existsSync(file)) return { peak: measure(file), assumed: false };
  const a = config?.audio ?? {};
  return { peak: (a.peakDbtp ?? -1) - (a.peakMargin ?? 0), assumed: true };
}

/** The key a cue's file has in the peaks map: a meme or sonification cue's file is in another folder than a library one, so the names may repeat. */
export const peakKey = (c) => (c.meme !== undefined ? `meme:${c.file}` : c.sonification !== undefined ? `sonification:${c.file}` : c.file);

/**
 * Turns down any cue whose peak (file peak plus its gain) is over its ceiling, never turns one up. peaks: peakKey(cue) -> peak dB.
 * ceilingOf: a number or null (one ceiling for all cues), or a function cue -> number or null.
 * Returns { cues, notes }. With no ceiling (no voice) the cues are as asked and a note says the levels were not checked.
 */
export function limitCues(placed, peaks, ceilingOf) {
  const of = typeof ceilingOf === 'function' ? ceilingOf : () => ceilingOf;
  if (placed.length && placed.every((c) => of(c) === null)) return { cues: placed, notes: ['no voice to compare the sound cues with: their levels are as written, not checked'] };
  const notes = [];
  const cues = placed.map((c) => {
    const ceiling = of(c);
    if (ceiling === null) return c;
    const peak = peaks[peakKey(c)];
    const over = peak + c.gain - ceiling;
    if (over <= 0) return c;
    notes.push(`${c.file} at ${c.startSec.toFixed(1)} s turned down ${over.toFixed(1)} dB to stay under the voice (peak ${(peak + c.gain).toFixed(1)} dB, ceiling ${ceiling.toFixed(1)} dB)`);
    return { ...c, gain: round3(c.gain - over) };
  });
  return { cues, notes };
}

const n2 = (x) => String(Number(x.toFixed(2)));

/** One placed cue's ffmpeg chain from input inputIndex: trim, 48 kHz stereo, pitch, the fade-out tail and gain, with no delay and no output label. */
export function cueChain(c, inputIndex, { tailMs = SFX_DEFAULTS.tailMs } = {}) {
  const tail = Math.min(tailMs / 1000, c.durSec);
  const ratio = 2 ** (c.pitch / 12);
  const pitched = c.pitch ? `asetrate=${Math.round(48000 * ratio)},aresample=48000,atempo=${Number((1 / ratio).toFixed(4))},` : '';
  return (
    `[${inputIndex}:a]atrim=duration=${c.durSec.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo,${pitched}` +
    // afade with d=0 falls back to its default length, so a zero tail is left out
    (tail > 0 ? `afade=t=out:st=${(c.durSec - tail).toFixed(3)}:d=${tail.toFixed(3)},` : '') +
    `volume=${n2(c.gain)}dB`
  );
}

/** The ffmpeg graph that lays the placed cues (input i is cue i's file) into one stereo track totalSec long, as [sfx]. */
export function sfxFilter(placed, totalSec, { tailMs = SFX_DEFAULTS.tailMs } = {}) {
  const parts = placed.map((c, i) => {
    const ms = Math.round(c.startSec * 1000);
    return `${cueChain(c, i, { tailMs })},adelay=${ms}|${ms}[c${i}]`;
  });
  const mix = placed.length > 1 ? `${placed.map((_, i) => `[c${i}]`).join('')}amix=inputs=${placed.length}:normalize=0:dropout_transition=0,` : '[c0]anull,';
  return `${parts.join(';')};${mix}apad=whole_dur=${totalSec.toFixed(3)},atrim=duration=${totalSec.toFixed(3)}[sfx]`;
}

/** The highest sample of an audio file, in dB (ffmpeg volumedetect). */
export function peakDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  const m = /max_volume:\s*(-?[\d.]+|-inf)\s*dB/.exec(r.stderr ?? '');
  if (r.status !== 0 || !m) throw new Error(`could not measure the level of ${file}: ${String(r.stderr ?? '').trim().split('\n').slice(-2).join(' ')}`);
  return m[1] === '-inf' ? -Infinity : Number(m[1]);
}

/**
 * The cut's cues (from readCut) placed and held under the voice, the same way for the preview and the FCPXML: { cues, notes, files, tailMs },
 * or null without cues. cues: placed and limited ([{ ...cue, startSec, durSec }], gain turned down where needed). files: peakKey(cue) -> absolute
 * source file. timelineStarts and previewStarts: each beat's start on the timeline and where it plays, seconds. voicePeak: the voice's peak in dB,
 * or null with no voice. A meme cue's file is in the video's meme folder and is held memes.maxBelowVoiceDb under the voice; a library cue keeps
 * audio.sfx.maxBelowVoiceDb. A sonification cue's file is in the video's audio/sonification folder and is held audio.sfx.maxBelowVoiceDb under the voice, like a library cue.
 */
export function limitedSfx(cut, { config, voicePeak, timelineStarts, previewStarts, totalSec }) {
  if (!cut.sfx?.length) return null;
  const s = sfxSettings(config);
  const dir = sfxDir(config);
  const mdir = cut.sfx.some((c) => c.meme !== undefined) ? memeDir(config) : null;
  const files = {};
  const sdir = cut.sfx.some((c) => c.sonification !== undefined) ? sonificationDir(config) : null;
  for (const c of cut.sfx) files[peakKey(c)] = path.join(c.meme !== undefined ? mdir : c.sonification !== undefined ? sdir : dir, c.file);
  for (const f of Object.values(files)) if (!fs.existsSync(f)) throw new Error(`sound file missing: ${f} (see ${sfxSources(config)})`);
  const lens = {};
  const placed = placeSfx(cut.sfx, { timelineStarts, previewStarts, fileSec: (f, c) => (lens[peakKey(c)] ??= fileSeconds(files[peakKey(c)])), totalSec });
  const peaks = Object.fromEntries(Object.entries(files).map(([k, p]) => [k, peakDb(p)]));
  const memeBelow = cut.sfx.some((c) => c.meme !== undefined) ? memeSettings(config).maxBelowVoiceDb : null;
  const { cues, notes } = limitCues(placed, peaks, (c) => cueCeilingDb(voicePeak, c.meme === undefined ? s.maxBelowVoiceDb : memeBelow));
  return { cues, notes, files, tailMs: s.tailMs };
}

/**
 * The sfx bed for a cut (from readCut) as one 48 kHz stereo WAV `out`, totalSec long: { file, placed, notes, sec }, or null
 * without cues. timelineStarts and previewStarts: each beat's start on the timeline and in the preview, seconds.
 * voiceFile: the voice recording the cues are held under, or null; voicePeak: its peak in dB when the caller already measured it.
 * The cues are placed and held under the voice by limitedSfx. Reuses `out` when it was made from the same cues, levels and files.
 */
export function sfxBed(cut, { config, voiceFile = null, voicePeak = undefined, timelineStarts, previewStarts, totalSec, out }) {
  if (!cut.sfx?.length) return null;
  const s = sfxSettings(config);
  const voice = voicePeak !== undefined ? voicePeak : voiceFile ? peakDb(voiceFile) : null;
  const { cues, notes, files } = limitedSfx(cut, { config, voicePeak: voice, timelineStarts, previewStarts, totalSec });
  const stamp = JSON.stringify([cues, totalSec, s.tailMs, Object.values(files).map((f) => [f, fs.statSync(f).mtimeMs])]);
  if (!(fs.existsSync(out) && fs.existsSync(`${out}.json`) && fs.readFileSync(`${out}.json`, 'utf8') === stamp)) {
    const args = ['-v', 'error', '-y'];
    for (const c of cues) args.push('-i', files[peakKey(c)]);
    args.push('-filter_complex', sfxFilter(cues, totalSec, { tailMs: s.tailMs }), '-map', '[sfx]', '-c:a', 'pcm_s16le', '-ar', '48000', `${out}.part.wav`);
    const r = spawnSync('ffmpeg', capThreads(args), { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`ffmpeg (sfx bed): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
    fs.renameSync(`${out}.part.wav`, out);
    fs.writeFileSync(`${out}.json`, stamp);
  }
  return { file: out, placed: cues, notes, sec: totalSec };
}

/**
 * Each placed, limited cue (from limitedSfx) rendered on its own: one 48 kHz stereo WAV in outDir with the trim, tail fade, pitch and gain
 * baked in, the same chain the preview mix uses. files: peakKey(cue) -> source file. Returns [{ ...cue, file, durSec }] with file the
 * rendered WAV and durSec its length. A file is named by the source's name and a hash of the chain, the source and its mtime, so an
 * unchanged cue reuses it.
 */
export function renderCueFiles(cues, files, { tailMs = SFX_DEFAULTS.tailMs, outDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const lens = {};
  return cues.map((c) => {
    const src = files[peakKey(c)];
    const chain = cueChain(c, 0, { tailMs });
    const hash = crypto.createHash('sha1').update(JSON.stringify([chain, src, fs.statSync(src).mtimeMs])).digest('hex').slice(0, 16);
    // Resolve shows the file name, not the clip name: keep the source's name in front of the hash
    const out = path.join(outDir, `${path.basename(c.file, path.extname(c.file))}-${hash}.wav`);
    if (!fs.existsSync(out)) {
      const part = `${out}.part.wav`;
      const r = spawnSync('ffmpeg', capThreads(['-v', 'error', '-y', '-i', src, '-filter_complex', `${chain}[cue]`, '-map', '[cue]', '-c:a', 'pcm_s16le', '-ar', '48000', '-ac', '2', part]), { encoding: 'utf8' });
      if (r.error || r.status !== 0) throw new Error(`ffmpeg (sound cue ${c.file}): ${(r.stderr || String(r.error)).trim().split('\n').slice(-3).join('\n')}`);
      fs.renameSync(part, out);
    }
    return { ...c, file: out, durSec: (lens[out] ??= fileSeconds(out)) };
  });
}
