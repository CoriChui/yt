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
// }
//
// "in" is a timecode (h:mm:ss, m:ss, or seconds, decimals allowed) inside the source; "dur" is
// seconds, or "out" a timecode instead. "pad" (seconds, default 0) starts that much earlier, for
// sources whose timecodes are approximate.

import { expandHome } from '../../core/lib/project.mjs';
import { readMusic } from './music.mjs';
import { beatFrames, beatWhere, fmtTimeline, timelineStarts } from './timeline.mjs';

/** "1:27:51", "27:51", "51", "51.5" or a number -> seconds. */
export function parseTime(v, what = 'time') {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v;
  const s = String(v ?? '').trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d+):)?(?:(\d{1,2}):)?(\d{1,2}(?:\.\d+)?)$/.exec(s);
  if (!m || s === '') throw new Error(`bad ${what} "${v}": use h:mm:ss, m:ss or seconds`);
  // one colon -> m:ss, two -> h:mm:ss
  const parts = s.split(':').map(Number);
  if (parts.some((n, i) => i > 0 && n >= 60)) throw new Error(`bad ${what} "${v}": minutes and seconds go up to 59`);
  return parts.reduce((acc, n) => acc * 60 + n, 0);
}

/**
 * Checks a cut list and returns it normalized:
 * { name, fps, width, height, media: {key: absPath}, beats: [{scene, label, note, kind, src?, inSec?, durSec}] }
 * Throws one Error listing every problem found, each placed by beat number, label and timeline time.
 * The timeline size defaults to config.timeline.
 */
export function readCut(cut, { config = null } = {}) {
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
    else media[k] = expandHome(p);
  }
  if (!Array.isArray(cut.beats) || !cut.beats.length) problems.push('beats must be a non-empty list');
  const beats = [];
  // the timeline position of each beat, from the beats read so far (a broken beat adds nothing)
  const clockFps = Number.isInteger(fps) && fps > 0 ? fps : 60;
  let atFrame = 0;
  (cut.beats ?? []).forEach((b, i) => {
    const where = `beat ${i + 1}${b?.label ? ` "${b.label}"` : ''} at ${fmtTimeline(atFrame / clockFps)}`;
    const before = beats.length;
    const advance = () => { if (beats.length > before) atFrame += beatFrames(beats[beats.length - 1], clockFps); };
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
    // mute: the clip's own sound is not wanted (the timeline sets its volume to nothing, focus renders and previews carry none)
    if (b?.mute !== undefined) {
      if (typeof b.mute !== 'boolean') problems.push(`${where}: mute must be true or false`);
      else if (b.mute) base.mute = true;
    }
    if (b?.speed !== undefined) {
      if (!(typeof b.speed === 'number' && b.speed > 0 && b.speed <= 30)) problems.push(`${where}: speed must be a number above 0, up to 30`);
      else base.speed = b.speed;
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
        advance();
        return;
      }
      if (!b?.src || !(b.src in media)) throw new Error(`src "${b?.src ?? ''}" is not in media`);
      const pad = b.pad === undefined ? 0 : parseTime(b.pad, 'pad');
      const inSec = Math.max(0, parseTime(b.in, 'in') - pad);
      let durSec;
      if (b.out !== undefined) durSec = parseTime(b.out, 'out') - inSec;
      else durSec = parseTime(b.dur, 'dur') + (parseTime(b.in, 'in') - inSec);
      if (!(durSec > 0)) throw new Error('out must come after in');
      beats.push({ ...base, kind: 'clip', src: b.src, inSec, durSec });
      advance();
    } catch (e) {
      problems.push(`${where}: ${e.message}`);
    }
  });
  // the music bed under the beats (lib/music.mjs)
  const music = readMusic(cut.music, media, beats.length, problems);
  if (problems.length) throw new Error(`cut list problems:\n  ${problems.join('\n  ')}`);
  return { name: String(cut.name ?? 'Rough cut'), fps, width, height, media, beats, music };
}

/** Clips that run past their source's length, as messages. probes: {key: {durationSec}} */
export function overruns(cut, probes) {
  const out = [];
  const starts = timelineStarts(cut);
  cut.beats.forEach((b, i) => {
    if (b.kind !== 'clip') return;
    const len = probes[b.src]?.durationSec;
    if (len !== undefined && b.inSec + b.durSec > len + 1e-6) {
      out.push(`${beatWhere(cut, i, starts)}: ends at ${(b.inSec + b.durSec).toFixed(1)} s, but ${b.src} is ${len.toFixed(1)} s long`);
    }
  });
  return out;
}
