// The cut list: a JSON file that says, beat by beat, which recording to use and where.
// The full shape is schema/cut.schema.json.
//
// {
//   "name": "Sample rough cut",
//   "fps": 60, "width": 3840, "height": 2160,         (the timeline; defaults from config "timeline")
//   "media": { "A": "~/Movies/yt/sample/raw/session.mp4" },
//   "beats": [
//     { "scene": "S02", "label": "The timer rings", "src": "A", "in": "1:27:51", "dur": 12, "note": "..." },
//     { "scene": "S01", "label": "Hook", "placeholder": 25 }
//   ],
//   "music": [ { "src": "music-title", "from": 1, "to": 3, "gain": -8 } ]   (optional, lib/music.mjs)
//   "sfx": [ { "at": "0:07.5", "file": "tick.wav", "gain": -9 } ]   (optional, tools/audio/lib/sfx.mjs)
//   "screens": { "A": { "crop": [x, y, w, h], "sharp": true } }   (optional, lib/screen.mjs: crop a screen or pixel-art recording to its picture)
// }
//
// "in" is a timecode (h:mm:ss, m:ss, or seconds, decimals allowed) inside the source; "dur" is
// seconds, or "out" a timecode instead. "pad" (seconds, default 0) starts that much earlier, for
// sources whose timecodes are approximate.

import path from 'node:path';

import { configRoot, expandHome } from '../../core/lib/project.mjs';
import { readSfx, sonificationDir, sourcedNames } from '../../audio/lib/sfx.mjs';
import { memeDir } from '../../meme/lib/vault.mjs';
import { readMusic } from './music.mjs';
import { readScreens } from './screen.mjs';
import { voiceRunProblems } from './voice-runs.mjs';
import { beatFrames, beatWhere, fmtTimeline, parseTime, rawStarts, timelineStarts } from './timeline.mjs';

export { parseTime };


/**
 * Checks a cut list and returns it normalized:
 * { name, fps, width, height, media: {key: absPath}, beats: [{scene, label, note, kind, src?, inSec?, durSec}] }
 * Throws one Error listing every problem found, each placed by beat number, label and timeline time.
 * The timeline size defaults to config.timeline.
 */
export function readCut(cut, { config = null, root = configRoot(config) } = {}) {
  const problems = [];
  const size = config?.timeline ?? { fps: 60, width: 3840, height: 2160 };
  const fps = cut.fps ?? size.fps;
  const width = cut.width ?? size.width;
  const height = cut.height ?? size.height;
  if (!Number.isInteger(fps) || fps < 1 || fps > 120) problems.push(`fps must be a whole number from 1 to 120, got ${cut.fps}`);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16) problems.push('width and height must be whole numbers of pixels');
  const media = {};
  for (const [k, p] of Object.entries(cut.media ?? {})) {
    if (typeof p !== 'string' || !p) problems.push(`media "${k}" needs a file path`);
    else {
      // a relative path is read against the video folder, the way Short lint reads it, never against the shell's folder
      const e = expandHome(p);
      media[k] = root && !path.isAbsolute(e) ? path.resolve(root, e) : e;
    }
  }
  if (!Array.isArray(cut.beats) || !cut.beats.length) problems.push('beats must be a non-empty list');
  const screens = readScreens(cut.screens, media, problems);
  // the terminal recordings (media keys): the import sets the terminal-neutral LUT on their clips (resolve.lut.terminals)
  const terminals = [];
  if (cut.terminals !== undefined) {
    if (!Array.isArray(cut.terminals) || !cut.terminals.every((k) => typeof k === 'string')) problems.push('terminals is a list of media keys: ["A", "B"]');
    else for (const k of cut.terminals) (k in media ? terminals.push(k) : problems.push(`terminals "${k}" is not in media`));
  }
  const beats = [];
  // the timeline position of each beat, on the same forgiving clock as lint (lib/timeline.mjs rawStarts)
  const clockFps = Number.isInteger(fps) && fps > 0 ? fps : 60;
  const starts = rawStarts(cut.beats ?? [], clockFps);
  (cut.beats ?? []).forEach((b, i) => {
    const where = `beat ${i + 1}${b?.label ? ` "${b.label}"` : ''} at ${fmtTimeline(starts[i]?.start ?? 0)}`;
    const base = { scene: String(b?.scene ?? ''), label: String(b?.label ?? ''), note: String(b?.note ?? '') };
    if (!base.label) problems.push(`${where}: needs a label`);
    // for `roughcut verify`: text that must be on screen during the clip, and how far around it to look
    if (b?.verify !== undefined) {
      const v = [].concat(b.verify);
      if (!v.length || v.some((s) => typeof s !== 'string' || !s.trim())) problems.push(`${where}: verify must be a text or a list of texts`);
      else base.verify = v;
    }
    // for `roughcut focus`: the push-in, spotlight and chips (see lib/focus.mjs); speed 0.5 = half speed
    if (b?.fx !== undefined) base.fx = b.fx;
    // a portrait cut: how the recording fills the 9:16 frame (lib/reframe.mjs), and the one accent word of the beat's caption
    if (b?.frame !== undefined) base.frame = b.frame;
    if (typeof b?.emphasis === 'string') base.emphasis = b.emphasis;
    // a meme beat: the vault id of the meme it shows (yt meme)
    if (typeof b?.meme === 'string') base.meme = b.meme;
    // mute: the clip's own sound is not wanted (the timeline sets its volume to nothing, focus renders and previews carry none)
    if (b?.mute !== undefined) {
      if (typeof b.mute !== 'boolean') problems.push(`${where}: mute must be true or false`);
      else if (b.mute) base.mute = true;
    }
    if (b?.speed !== undefined) {
      if (!(typeof b.speed === 'number' && b.speed > 0 && b.speed <= 30)) problems.push(`${where}: speed must be a number above 0, up to 30`);
      else base.speed = b.speed;
    }
    // rife: false keeps a slowed beat's repeated frames (no model frames in between, yt rife)
    if (b?.rife !== undefined) {
      if (typeof b.rife !== 'boolean') problems.push(`${where}: rife must be true or false`);
      else if (!b.rife) base.rife = false;
    }
    // where the voice line starts, in timeline seconds from the beat start (yt audio retime sets it)
    if (b?.voiceAt !== undefined) {
      if (!(typeof b.voiceAt === 'number' && b.voiceAt >= 0 && b.voiceAt <= 600)) problems.push(`${where}: voiceAt must be seconds from the beat start (0 or more)`);
      else base.voiceAt = b.voiceAt;
    }
    if (b?.artifactSound !== undefined) {
      const a = b.artifactSound;
      if (a === true || (a && typeof a === 'object' && !Array.isArray(a) && typeof a.silent === 'string' && a.silent.trim() && Object.keys(a).length === 1)) base.artifactSound = a;
      else problems.push(`${where}: artifactSound must be true or { "silent": "reason" }`);
    }
    // ownSound: the beat's own sound is the point (a game's tune): no voice over it, no trim, no speed change (yt audio tighten and retime leave it)
    if (b?.ownSound !== undefined) {
      if (typeof b.ownSound !== 'boolean') problems.push(`${where}: ownSound must be true or false`);
      else if (b.ownSound) base.ownSound = true;
    }
    // gain (dB), fadeIn and fadeOut (timeline seconds): the level of the beat's own sound (lib/clip-sound.mjs)
    for (const [key, min, max, unit] of [['gain', -60, 0, 'dB'], ['fadeIn', 0, 30, 'seconds'], ['fadeOut', 0, 30, 'seconds']]) {
      if (b?.[key] === undefined) continue;
      if (!(typeof b[key] === 'number' && b[key] >= min && b[key] <= max)) problems.push(`${where}: ${key} must be ${unit} from ${min} to ${max}`);
      else if (b.mute === true || b.meme !== undefined || b.placeholder !== undefined) problems.push(`${where}: ${key} shapes the beat's own sound, and ${b.mute === true ? 'this beat is muted' : b.meme !== undefined ? "a meme's level is set by audio.meme" : 'a placeholder has none'}`);
      else base[key] = b[key];
    }
    // a run-on line (lib/voice-runs.mjs): its time runs on over the next voiceSpan beats, or it continues the line before
    if (Number.isInteger(b?.voiceSpan)) base.voiceSpan = b.voiceSpan;
    if (b?.voiceContinues === true) base.voiceContinues = true;
    // the story tags the dynamic music follows (peak: a reveal or result; shows: "explain" makes it quieter under speech)
    if (typeof b?.peak === 'string') base.peak = b.peak;
    if (typeof b?.shows === 'string') base.shows = b.shows;
    // speedBy: which tool changed this beat's speed and to what (yt audio tighten or retime); it only explains `speed`
    if (b?.speedBy !== undefined) {
      const sb = b.speedBy;
      if (!(sb && typeof sb === 'object' && ['tighten', 'retime'].includes(sb.by) && typeof sb.speed === 'number' && sb.speed > 0 && sb.speed <= 30)) problems.push(`${where}: speedBy must be { "by": "tighten" or "retime", "speed": a number }`);
      else base.speedBy = { by: sb.by, speed: sb.speed };
    }
    // overlay: a transparent clip (kinetic type) drawn over the beat on its own video track, `at` seconds into the beat's timeline time
    if (b?.overlay !== undefined) {
      const o = b.overlay;
      if (!(o && typeof o === 'object' && typeof o.src === 'string' && typeof o.at === 'number' && o.at >= 0)) problems.push(`${where}: overlay must be { "src": a media key, "at": seconds into the beat (0 or more) }`);
      else if (!(o.src in media)) problems.push(`${where}: overlay src "${o.src}" is not in media`);
      else base.overlay = { src: o.src, atSec: o.at };
    }
    if (b?.search !== undefined) {
      try {
        base.searchSec = parseTime(b.search, 'search');
      } catch (e) {
        problems.push(`${where}: ${e.message}`);
      }
    }
    try {
      if (b?.placeholder !== undefined) {
        const durSec = parseTime(b.placeholder, 'placeholder length');
        if (durSec <= 0) throw new Error('placeholder length must be more than 0');
        beats.push({ ...base, kind: 'placeholder', durSec });
        return;
      }
      if (!b?.src || !(b.src in media)) throw new Error(`src "${b?.src ?? ''}" is not in media`);
      if (b.in === undefined) throw new Error('in is missing: where the clip starts in its source (h:mm:ss, m:ss or seconds)');
      if (b.out === undefined && b.dur === undefined) throw new Error('dur or out is missing: how long the clip runs, or where it ends');
      const pad = b.pad === undefined ? 0 : parseTime(b.pad, 'pad');
      const inSec = Math.max(0, parseTime(b.in, 'in') - pad);
      let durSec;
      if (b.out !== undefined && b.dur !== undefined) throw new Error('dur and out are both set; keep one');
      if (b.out !== undefined) durSec = parseTime(b.out, 'out') - inSec;
      else durSec = parseTime(b.dur, 'dur') + (parseTime(b.in, 'in') - inSec);
      if (!(durSec > 0)) throw new Error('out must come after in');
      // a beat on a screen source is a focus shot, so the clip is cropped and drawn on the backdrop (an empty fx asks for nothing else)
      // a reframed beat is a focus shot too (yt cut focus draws the window)
      if ((screens[b.src] || base.frame !== undefined) && base.fx === undefined) base.fx = {};
      beats.push({ ...base, kind: 'clip', src: b.src, inSec, durSec, ...(terminals.includes(b.src) ? { terminal: true } : {}) });
    } catch (e) {
      problems.push(`${where}: ${e.message}`);
    }
  });
  for (const { i, message } of voiceRunProblems(cut.beats)) problems.push(`beat ${i + 1}${cut.beats[i]?.label ? ` "${cut.beats[i].label}"` : ''} at ${fmtTimeline(starts[i]?.start ?? 0)}: ${message}`);
  // the music bed under the beats (lib/music.mjs)
  const music = readMusic(cut.music, media, beats.length, problems, { beatsSec: beats.map((b) => beatFrames(b, clockFps) / clockFps) });
  // the sound cues, placed by timeline time (tools/audio/lib/sfx.mjs), on a timeline of whole frames
  const totalSec = beats.reduce((a, b) => a + beatFrames(b, clockFps), 0) / clockFps;
  const sfx = readSfx(cut.sfx, { config, sourced: cut.sfx?.length ? sourcedNames(config) : null, memeDir: config?.paths?.output ? memeDir(config) : null, sonificationDir: config?.paths?.output ? sonificationDir(config) : null, totalSec, fps: clockFps, problems });
  if (problems.length) throw new Error(`cut list problems:\n  ${problems.join('\n  ')}`);
  return { name: String(cut.name ?? 'Rough cut'), fps, width, height, media, screens, beats, music, sfx, ...(terminals.length ? { terminals } : {}) };
}

/**
 * Clips that run past their source's length, as messages. probes: {key: {durationSec, fps?}}.
 * An end less than one source frame past the file is not an overrun: a shot re-rendered one frame shorter ends on a
 * rounded dur (7.4834 s on 449 frames at 60 fps = 7.4833 s), and the FCPXML floors every clip to whole frames, so it never asks for media past the end.
 */
export function overruns(cut, probes) {
  const out = [];
  const starts = timelineStarts(cut);
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip') return;
    const len = probes[b.src]?.durationSec;
    const frame = 1 / (probes[b.src]?.fps > 0 ? probes[b.src].fps : cut.fps);
    if (len !== undefined && b.inSec + b.durSec > len + frame - 1e-6) {
      out.push(`${beatWhere(cut, i, starts)}: ends at ${(b.inSec + b.durSec).toFixed(1)} s, but ${b.src} is ${len.toFixed(1)} s long`);
    }
  });
  return out;
}
