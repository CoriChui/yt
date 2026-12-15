// FCPXML 1.9 for DaVinci Resolve (17.4 and later import it): one project, clips in the main
// storyline in cut-list order, a marker on every beat, placeholders as gaps with a marker.
// Times are whole frames of the timeline, written as rational seconds ("5647/60s").

import { pathToFileURL } from 'node:url';
import path from 'node:path';

import { fmtTimeline } from './timeline.mjs';

export const FCPXML_VERSION = '1.9';

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

/** Seconds -> whole frames at fps (floor, so a clip never asks for media past its end). */
export const frames = (sec, fps) => Math.floor(sec * fps + 1e-6);
/**
 * A video file's length in whole frames, rounded. The container duration is a sum of frame times that lands a hair under the
 * frame count (5.133008 s * 60 = 307.98 for 308 frames), so flooring it made the asset one frame shorter than the clip using it
 * and Resolve showed a black frame. Rounding gives the real frame count; the clip itself still floors.
 */
/** The most timeline frames an overlay file may fall short of its beat and still be stretched over them. */
export const OVERLAY_STRETCH_MAX = 2;
export const assetFrames = (sec, fps) => Math.round(sec * fps);
/** Frames -> FCPXML rational time. */
export const rt = (n, fps) => (n === 0 ? '0s' : `${n}/${fps}s`);

function markerText(b) {
  const head = [b.scene, b.label].filter(Boolean).join(' ');
  return b.note ? `${head}: ${b.note}` : head;
}

/**
 * cut: from readCut. probes: {key: {width, height, fps, durationSec, audioChannels, audioRate}}.
 * overlay (optional): { file, sec, width, height, fps }, a transparent
 * video as long as the timeline (the temporary captions), connected over the first clip on lane 1.
 * voice (optional): { file, sec, channels, rate, pieces: [{ beat, srcFrame, durFrames, startFrame }] }, the
 * recorded voice, one piece per voiced beat (tools/audio/lib/retime.mjs voicePieces), each connected on lane -2
 * to the clip or gap it starts in, at its timeline frame.
 * extras.cues (optional): [{ file, startFrame, durFrames, name }], the sound cues, each a 48 kHz stereo file with its level baked in
 * (tools/audio/lib/sfx.mjs renderCueFiles), connected on lane -3 to the clip or gap it starts in, the way voice pieces are.
 * extras.beatGains (optional): { [beatIndex]: dB }, a volume adjust on that beat's clip (a meme clip held under the voice); 0 writes nothing.
 * extras.music (optional): [{ file, startFrame, durFrames, inFrame, name, lane, fileFrames?, points?: [{ frame, value }] }], one clip per
 * music cue (lib/music.mjs musicClips), connected on its lane (-1, or -4 under an overlap) to the clip or gap it starts in, from inFrame
 * in its file. With points, the clip carries its level as volume keyframes (frame in the clip's own time, which starts at inFrame;
 * value as written, "-12dB" or a gain factor); without, the level is baked into the file. One asset per file, fileFrames long
 * (default: as far as its cues reach).
 * extras.clipSound (optional): [{ file, startFrame, durFrames, name }], a beat's own sound baked with the duck under the voice
 * (lib/clip-sound.mjs), connected on lane -5 to its beat, from 0. One asset per file, after the music assets.
 * extras.masterGainDb (optional, default 0): dB added to every sound on the timeline (voice, cues, music, clip sound, beats' own sound), so
 * the whole mix lands on its target without a fader in Resolve. A muted beat stays muted; 0 writes nothing.
 * A beat's overlay ({ src, atSec }, the kinetic type) is connected to that beat on its own lane above the picture (lane 1, or 2 over
 * the captions), named "Kinetic type", atSec into the beat, and cut at the beat's end. One asset per media key, after the clip sound
 * assets, so a cut without overlays keeps its ids; probes must hold each overlay's key.
 * Returns { xml, totalSec, problems }; a voice piece, cue, clip sound or music clip that starts after the last beat is named in problems.
 */
export function buildFcpxml(cut, probes, overlay = null, voice = null, { cues = [], beatGains = {}, music = [], clipSound = [], masterGainDb = 0 } = {}) {
  const { fps } = cut;
  const lines = [];
  const res = [];
  res.push(`    <format id="r1" name="Timeline ${cut.width}x${cut.height} ${fps}p" frameDuration="1/${fps}s" width="${cut.width}" height="${cut.height}"/>`);
  const assetId = {};
  let next = 2;
  const used = [...new Set(cut.beats.filter((b) => b.kind === 'clip').map((b) => b.src))];
  for (const key of used) {
    const p = probes[key];
    if (!p) throw new Error(`no media info for ${key}`);
    const fmtId = `r${next++}`;
    const id = `r${next++}`;
    assetId[key] = id;
    const srcFps = p.fps || fps;
    res.push(`    <format id="${fmtId}" frameDuration="1/${Math.round(srcFps)}s" width="${p.width}" height="${p.height}"/>`);
    const audio = p.audioChannels ? ` hasAudio="1" audioSources="1" audioChannels="${p.audioChannels}" audioRate="${p.audioRate || 48000}"` : '';
    res.push(`    <asset id="${id}" name="${esc(path.basename(cut.media[key]))}" start="0s" duration="${rt(assetFrames(p.durationSec, fps), fps)}" hasVideo="1" format="${fmtId}"${audio}>`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(cut.media[key]).href)}"/>`);
    res.push('    </asset>');
  }
  let overId = null;
  if (overlay) {
    const fmtId = `r${next++}`;
    overId = `r${next++}`;
    res.push(`    <format id="${fmtId}" frameDuration="1/${overlay.fps}s" width="${overlay.width}" height="${overlay.height}"/>`);
    res.push(`    <asset id="${overId}" name="${esc(path.basename(overlay.file))}" start="0s" duration="${rt(frames(overlay.sec, fps), fps)}" hasVideo="1" format="${fmtId}">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(overlay.file).href)}"/>`);
    res.push('    </asset>');
  }
  let voiceId = null;
  if (voice) {
    voiceId = `r${next++}`;
    res.push(`    <asset id="${voiceId}" name="${esc(path.basename(voice.file))}" start="0s" duration="${rt(frames(voice.sec, fps), fps)}" hasAudio="1" audioSources="1" audioChannels="${voice.channels}" audioRate="${voice.rate}">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(voice.file).href)}"/>`);
    res.push('    </asset>');
  }
  // the sound cues: one asset per rendered file, after every other resource, so a cut without cues keeps its ids
  const cueId = {};
  for (const c of cues) {
    if (cueId[c.file]) continue;
    cueId[c.file] = `r${next++}`;
    res.push(`    <asset id="${cueId[c.file]}" name="${esc(path.basename(c.file))}" start="0s" duration="${rt(c.durFrames, fps)}" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(c.file).href)}"/>`);
    res.push('    </asset>');
  }
  // the music clips: one asset per file, after the cue assets, so a cut without music keeps its ids
  const musicId = {};
  const musicLen = {};
  for (const m of music) musicLen[m.file] = Math.max(musicLen[m.file] ?? 0, m.fileFrames ?? m.inFrame + m.durFrames);
  for (const m of music) {
    if (musicId[m.file]) continue;
    musicId[m.file] = `r${next++}`;
    res.push(`    <asset id="${musicId[m.file]}" name="${esc(path.basename(m.file))}" start="0s" duration="${rt(musicLen[m.file], fps)}" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(m.file).href)}"/>`);
    res.push('    </asset>');
  }
  // the clip sound files: one asset per file, after the music assets, so a cut without them keeps its ids
  const clipId = {};
  for (const c of clipSound) {
    if (clipId[c.file]) continue;
    clipId[c.file] = `r${next++}`;
    res.push(`    <asset id="${clipId[c.file]}" name="${esc(path.basename(c.file))}" start="0s" duration="${rt(c.durFrames, fps)}" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(c.file).href)}"/>`);
    res.push('    </asset>');
  }
  // the beat overlays (kinetic type): one asset per media key, after every other resource, so a cut without them keeps its ids
  const overlayId = {};
  for (const key of [...new Set(cut.beats.filter((b) => b.overlay).map((b) => b.overlay.src))]) {
    const p = probes[key];
    if (!p) throw new Error(`no media info for overlay ${key}`);
    const fmtId = `r${next++}`;
    overlayId[key] = `r${next++}`;
    res.push(`    <format id="${fmtId}" frameDuration="1/${Math.round(p.fps || fps)}s" width="${p.width}" height="${p.height}"/>`);
    res.push(`    <asset id="${overlayId[key]}" name="${esc(path.basename(cut.media[key]))}" start="0s" duration="${rt(assetFrames(p.durationSec, fps), fps)}" hasVideo="1" format="${fmtId}">`);
    res.push(`      <media-rep kind="original-media" src="${esc(pathToFileURL(cut.media[key]).href)}"/>`);
    res.push('    </asset>');
  }
  const db = (x) => `${Number(x.toFixed(2))}dB`;
  // a connected sound: alone on its line, or holding the master gain
  const sound = (open) => (masterGainDb ? [`${open}>`, `              <adjust-volume amount="${db(masterGainDb)}"/>`, '            </asset-clip>'] : [`${open}/>`]);
  // the voice pieces that start inside the element at [at, at + dur), connected in its own time
  const placed = new Set();
  const voiceLines = (at, dur, parentStart) =>
    (voice?.pieces ?? [])
      .filter((p) => p.startFrame >= at && p.startFrame < at + dur)
      .map((p) => (placed.add(p), p))
      .flatMap((p) => sound(`            <asset-clip ref="${voiceId}" lane="-2" name="Voice beat ${p.beat}" offset="${rt(parentStart + p.startFrame - at, fps)}" start="${rt(p.srcFrame, fps)}" duration="${rt(p.durFrames, fps)}" audioRole="dialogue"`));
  const hung = new Set();
  const cueLines = (at, dur, parentStart) =>
    cues
      .filter((c) => c.startFrame >= at && c.startFrame < at + dur)
      .map((c) => (hung.add(c), c))
      .flatMap((c) => sound(`            <asset-clip ref="${cueId[c.file]}" lane="-3" name="${esc(c.name)}" offset="${rt(parentStart + c.startFrame - at, fps)}" start="0s" duration="${rt(c.durFrames, fps)}" audioRole="effects"`));
  const clipHung = new Set();
  const clipLines = (at, dur, parentStart) =>
    clipSound
      .filter((c) => c.startFrame >= at && c.startFrame < at + dur)
      .map((c) => (clipHung.add(c), c))
      .flatMap((c) => sound(`            <asset-clip ref="${clipId[c.file]}" lane="-5" name="${esc(c.name)}" offset="${rt(parentStart + c.startFrame - at, fps)}" start="0s" duration="${rt(c.durFrames, fps)}" audioRole="effects"`));
  // a music keyframe is "-12dB" or a linear factor; the master gain goes into each in its own form
  const raised = (v) => {
    if (!masterGainDb) return v;
    const m = /^(-?[\d.]+)dB$/.exec(v);
    return m ? db(Number(m[1]) + masterGainDb) : String(Number((Number(v) * 10 ** (masterGainDb / 20)).toFixed(6)));
  };
  const musicHung = new Set();
  const musicLines = (at, dur, parentStart) =>
    music
      .filter((m) => m.startFrame >= at && m.startFrame < at + dur)
      .flatMap((m) => {
        musicHung.add(m);
        const open = `            <asset-clip ref="${musicId[m.file]}" lane="${m.lane}" name="${esc(m.name)}" offset="${rt(parentStart + m.startFrame - at, fps)}" start="${rt(m.inFrame, fps)}" duration="${rt(m.durFrames, fps)}" audioRole="music"`;
        if (!m.points?.length) return sound(open);
        return [
          `${open}>`,
          '              <adjust-volume>',
          '                <param name="amount">',
          '                  <keyframeAnimation>',
          ...m.points.map((p) => `                    <keyframe time="${rt(p.frame, fps)}" value="${esc(raised(p.value))}" curve="linear"/>`),
          '                  </keyframeAnimation>',
          '                </param>',
          '              </adjust-volume>',
          '            </asset-clip>',
        ];
      });
  const spine = [];
  let offset = 0;
  // the captions overlay hangs off the first element; a connected clip's offset is in its parent's own time
  const overlayLine = (parentStart) =>
    overId ? [`            <asset-clip ref="${overId}" lane="1" name="Captions (temporary)" offset="${rt(parentStart, fps)}" start="0s" duration="${rt(frames(overlay.sec, fps), fps)}"/>`] : [];
  // a beat's overlay: on the lane above the captions, atSec into the beat, no longer than the file or what is left of the beat
  const beatOverlayLine = (b, dur, parentStart) => {
    if (!b.overlay) return [];
    const at = Math.min(frames(b.overlay.atSec, fps), dur - 1);
    // the file's real frame count (the asset's own, rounded), not a floored one: flooring cut a frame off the end of the overlay
    const fileLen = assetFrames(probes[b.overlay.src].durationSec, fps)
    const len = Math.max(1, Math.min(fileLen, dur - at))
    const open = `            <asset-clip ref="${overlayId[b.overlay.src]}" lane="${overId ? 2 : 1}" name="Kinetic type" offset="${rt(parentStart + at, fps)}" start="0s"`
    // a 30 fps overlay file on a 60 fps beat with an odd frame count ends 1 to 2 timeline frames before the beat, and for those frames
    // the picture shows no overlay (a flicker at the join to the next overlaid beat). Stretch it over them, by under 2%, with a time map.
    const short = dur - at - len
    if (len === fileLen && short >= 1 && short <= OVERLAY_STRETCH_MAX && len >= 30) {
      const total = len + short
      return [
        `${open} duration="${rt(total, fps)}">`,
        '              <timeMap>',
        '                <timept time="0s" value="0s" interp="linear"/>',
        `                <timept time="${rt(total, fps)}" value="${rt(len, fps)}" interp="linear"/>`,
        '              </timeMap>',
        '            </asset-clip>',
      ]
    }
    return [`${open} duration="${rt(len, fps)}"/>`]
  };
  for (const [i, b] of cut.beats.entries()) {
    const dur = Math.max(1, frames(b.durSec, fps));
    const text = esc(markerText(b));
    if (b.kind === 'placeholder') {
      spine.push(`          <gap name="${esc(`PLACEHOLDER ${b.label}`)}" offset="${rt(offset, fps)}" start="0s" duration="${rt(dur, fps)}">`);
      // connected clips before markers: the order the FCPXML DTD requires
      if (offset === 0) spine.push(...overlayLine(0));
      spine.push(...beatOverlayLine(b, dur, 0));
      spine.push(...voiceLines(offset, dur, 0));
      spine.push(...musicLines(offset, dur, 0));
      spine.push(...cueLines(offset, dur, 0));
      spine.push(...clipLines(offset, dur, 0));
      spine.push(`            <marker start="0s" duration="${rt(1, fps)}" value="${esc(`PLACEHOLDER: ${markerText(b)}`)}"/>`);
      spine.push('          </gap>');
    } else {
      const start = frames(b.inSec, fps);
      spine.push(`          <asset-clip ref="${assetId[b.src]}" name="${esc([b.scene, b.label].filter(Boolean).join(' '))}" offset="${rt(offset, fps)}" start="${rt(start, fps)}" duration="${rt(dur, fps)}" tcFormat="NDF">`);
      // adjust-volume comes before connected clips and markers in the DTD; a muted beat never has a gain
      if (b.mute) spine.push('            <adjust-volume amount="-96dB"/>');
      else {
        const gain = (beatGains[i] ?? 0) + (probes[b.src].audioChannels ? masterGainDb : 0);
        if (gain) spine.push(`            <adjust-volume amount="${db(gain)}"/>`);
      }
      if (offset === 0) spine.push(...overlayLine(start));
      spine.push(...beatOverlayLine(b, dur, start));
      spine.push(...voiceLines(offset, dur, start));
      spine.push(...musicLines(offset, dur, start));
      spine.push(...cueLines(offset, dur, start));
      spine.push(...clipLines(offset, dur, start));
      spine.push(`            <marker start="${rt(start, fps)}" duration="${rt(1, fps)}" value="${text}"/>`);
      spine.push('          </asset-clip>');
    }
    offset += dur;
  }
  // a piece pushed past the last beat has no element to hang off: name it, never drop it without a word
  const problems = (voice?.pieces ?? [])
    .filter((p) => !placed.has(p))
    .map((p) => {
      const b = cut.beats[p.beat - 1];
      return `voice beat ${p.beat}${b?.label ? ` "${b.label}"` : ''} starts at ${fmtTimeline(p.startFrame / fps)}, after the timeline ends at ${fmtTimeline(offset / fps)}; it is not on the timeline: lower its voiceAt or run yt audio retime --write`;
    });
  for (const m of music.filter((x) => !musicHung.has(x))) problems.push(`${m.name} starts at ${fmtTimeline(m.startFrame / fps)}, after the timeline ends at ${fmtTimeline(offset / fps)}; it is not on the timeline: start the music cue on an earlier beat`);
  for (const c of clipSound.filter((x) => !clipHung.has(x))) problems.push(`${c.name} starts at ${fmtTimeline(c.startFrame / fps)}, after the timeline ends at ${fmtTimeline(offset / fps)}; it is not on the timeline`);
  for (const c of cues.filter((x) => !hung.has(x))) problems.push(`${c.name} starts at ${fmtTimeline(c.startFrame / fps)}, after the timeline ends at ${fmtTimeline(offset / fps)}; it is not on the timeline: give it an earlier at in the cut list`);
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push('<!DOCTYPE fcpxml>');
  lines.push(`<fcpxml version="${FCPXML_VERSION}">`);
  lines.push('  <resources>', ...res, '  </resources>');
  lines.push('  <library>');
  lines.push(`    <event name="${esc(cut.name)}">`);
  lines.push(`      <project name="${esc(cut.name)}">`);
  lines.push(`        <sequence format="r1" duration="${rt(offset, fps)}" tcStart="0s" tcFormat="NDF">`);
  lines.push('          <spine>');
  lines.push(...spine.map((l) => '  ' + l));
  lines.push('          </spine>');
  lines.push('        </sequence>');
  lines.push('      </project>');
  lines.push('    </event>');
  lines.push('  </library>');
  lines.push('</fcpxml>');
  return { xml: lines.join('\n') + '\n', totalSec: offset / fps, problems };
}
