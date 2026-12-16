// yt cut preview [cut.json] [-o out.mp4] [--focus] [--height 1080] [--no-voice]
//
// A watchable preview of the whole cut, for a phone or for reading the voiceover against: every beat
// cut from its source (or its focus render with --focus, or its slate from yt cut timeline when it is
// still a placeholder), sped as the cut says, scaled to one size, joined in order, with the beat's
// scene and label burned in small at the bottom (its number and timeline time in a subtitle track, so a part never depends on its place). Not the final render: the timeline in
// Resolve is, and the preview keeps its clock: every part is the beat's whole frames on the timeline (previewSpans),
// picture and sound cut to the same length, so voice, music and cues land on their picture however many beats
// come before. Segments are cached in <video output>/preview/parts/, their sound kept as PCM until the end so no
// part adds the few milliseconds an AAC part would. When the voice is recorded and timed
// (config voice.file, yt audio retime), each beat's piece of it plays where the timeline has it, with the
// artifact's own sound lowered under it by audio.duckDb, with the music's duck envelope over the heard words
// (lib/clip-sound.mjs; the timeline bakes the same curve), or by a plain switch with audio.clipSound off.
// For a draft video (yt storyboard --draft) preview() also takes pictureFor (a render or still per beat) and
// voiceOverride (a temporary voice in place of the recording; the output gets a .draft-voice.json sidecar).
// The music bed ducks around the voice's words with the one envelope (tools/audio/lib/music-duck.mjs): the heard words of the
// recording, or each draft piece as one stretch of speech. musicBed: false leaves the bed out (the studio's copy, which plays
// the music itself); libraryCues: false leaves out the library's sound cues.

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { expandHome } from '../core/lib/project.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import os from 'node:os';
import path from 'node:path';

import { musicSettings } from '../audio/lib/music-library.mjs';
import { sfxBed, toPreviewTime, voicePeakFor } from '../audio/lib/sfx.mjs';
import { draftSpeechFile, draftSpeechLine, readDraftSpeech, speechOfPlan } from '../audio/lib/speech.mjs';
import { clipDuck, clipEnvelope, clipSoundOn, duckedBeats, maskedPoints, playsOwnFile, shapeCurve } from './lib/clip-sound.mjs';
import { readCut } from './lib/cut.mjs';
import { focusDir, pickFocus } from './focus.mjs';
import { memeBeatGains } from './lib/meme-levels.mjs';
import { musicBed } from './lib/music.mjs';
import { atempo, wantsRife } from './lib/retime.mjs';
import { findCached } from '../rife/lib/run.mjs';
import { backdropOf, edgeHex } from '../motion/lib/backdrop.mjs';
import { shortCaptionOpts, shortCaptionOverlay } from './lib/captions.mjs';
import { shortRender } from './lib/short-render.mjs';
import { shortCaptionsJson } from '../audio/lib/chunks.mjs';
import { slateFile } from './lib/slate.mjs';
import { dropPartPicture, partPicture, picturesPath, pictureOutput, savePartPicture, writePictures } from './lib/picture-id.mjs';
import { PREVIEW_CLOCK, cutStampOf, writeStamp } from './lib/stamp.mjs';
import { PREVIEW_FPS, beatWhere, fmtTimeline, previewSpans, timelineStarts } from './lib/timeline.mjs';
import { piecePlaces, voiceFile, voiceMixArgs, voicePlan } from './lib/voice-mix.mjs';
import { capThreads } from '../core/lib/ffthreads.mjs';
import { COLOUR_ENC, COLOUR_FILTER, isPreviewColour, probeTags } from './lib/qa-colour.mjs';

export { atempo };

/** A beat's line in the preview's subtitle track: its number, timeline time, scene and label. */
export const previewLabel = (cut, i, starts) => `beat ${i + 1} at ${fmtTimeline(starts[i].start)}  ${[cut.beats[i].scene, cut.beats[i].label].filter(Boolean).join(' ')}`.slice(0, 90);

/**
 * The label burned into a beat's part: its scene and label only. Its number and time ride in the subtitle track
 * (previewSubtitles), so a beat that only moved keeps its part and a trim early in the cut re-encodes one part, not every
 * part after it (docs/explanation/incremental-builds.md). The player's clock is the timeline's.
 */
export const burnedLabel = (cut, i) => [cut.beats[i].scene, cut.beats[i].label].filter(Boolean).join(' ').slice(0, 90);

const srtTime = (sec) => {
  const ms = Math.round(sec * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

/** The subtitle track's text: one cue per beat on the preview's clock, with previewLabel's words. */
export const previewSubtitles = (cut, spans, starts) =>
  spans.map((s, i) => `${i + 1}\n${srtTime(s.start)} --> ${srtTime(s.end)}\n${previewLabel(cut, i, starts)}\n`).join('\n');

export { capThreads };
/** A Short's word-caption overlay (the one the timeline uses, same file and key), or null before yt audio captions made captions.json. */
function shortCaptions({ root, config, file, sec, out }) {
  const json = shortCaptionsJson(path.resolve(root, expandHome(config.captions?.srt ?? 'captions.srt')));
  return fs.existsSync(json) ? shortCaptionOverlay(json, sec, config, out, shortCaptionOpts(file, root, config)) : null;
}

function defaultRun(args) {
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.trim().split('\n').slice(-3).join('\n')}`);
}

const hasAudio = (file) =>
  spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim() !== '';

/**
 * A part made here has a picture and a sound of the beat's length, or the concat slips every later beat (a part with no
 * picture shifted the sound 4 s against the video in a whole night's draft). Only checked when ffmpeg really wrote the file.
 */
function checkPart(part, frames, len, where) {
  if (!fs.existsSync(part)) return;
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,duration', '-of', 'csv=p=0', part], { encoding: 'utf8' });
  const got = Object.fromEntries(r.stdout.split('\n').filter(Boolean).map((l) => l.split(',').slice(0, 2)));
  // a file ffprobe cannot read at all is a test's stand-in for ffmpeg's output, not a part to judge
  if (r.status !== 0 || !Object.keys(got).length) return;
  // every part is bt709 tv, footage and designed shots alike: a player decodes yuvj420p/bt470bg footage other than a bt709 render (C300)
  const tags = probeTags(part);
  if (tags && !isPreviewColour(tags)) {
    fs.rmSync(part, { force: true });
    throw new Error(`${where}: its preview part is ${tags.pix_fmt}/${tags.color_range}/${tags.color_space}, not yuv420p/tv/bt709; a player would show it brighter or darker than the shots next to it. Nothing was joined.`);
  }
  if (!got.video || !got.audio) {
    fs.rmSync(part, { force: true });
    throw new Error(`${where}: its preview part has no ${got.video ? 'sound' : 'picture'}; that would slip every later beat. Nothing was joined.`);
  }
  if (Math.abs(Number(got.video) - len) > 0.1 || Math.abs(Number(got.audio) - len) > 0.1) {
    fs.rmSync(part, { force: true });
    throw new Error(`${where}: its preview part is ${got.video}s of picture and ${got.audio}s of sound, not ${len.toFixed(2)}s; that would slip every later beat. Nothing was joined.`);
  }
}

/** drawtext needs : \ ' and % escaped */
export const drawtextEscape = (s) => s.replace(/\\/g, '\\\\\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019').replace(/%/g, '\\%');

/**
 * What a preview part reads from its source: { inSec, readSec, speed }. A focus render is already cut and
 * retimed, so it is read from 0 for the beat's timeline length; reading it for the source length (durSec)
 * cut slowed-down beats short and pushed every later beat early.
 */
/** The RIFE clip yt build made for a slowed beat, or null when there is none yet (the preview never makes one). */
export function smoothClip(b, src, config) {
  try {
    // the cached piece may be longer than the beat (made with a margin); the part reads only the beat's length from its start
    return findCached({ src, dir: path.join(config.paths.output, 'rife'), inSec: b.inSec, durSec: b.durSec, speed: b.speed, model: config.rife?.model })?.full ?? null;
  } catch {
    return null;
  }
}

export function previewInput(b, focused) {
  const len = b.durSec / (b.speed ?? 1);
  return focused ? { inSec: 0, readSec: len, speed: 1 } : { inSec: b.inSec, readSec: b.durSec, speed: b.speed ?? 1 };
}

/** The segment cache key: everything that changes the part's picture or sound. */
export const segmentKey = (parts) => crypto.createHash('sha1').update(JSON.stringify(parts)).digest('hex').slice(0, 16);

/**
 * The preview's frame for a cut, with side as its short side. A landscape cut (width >= height) is 16:9 at
 * that height, as it always was; a portrait cut is side wide at its own aspect (1080x1920 for a Short).
 */
export function previewSize({ width, height }, side = 1080) {
  if (width >= height) return { width: Math.round((side * 16) / 9 / 2) * 2, height: side };
  return { width: side, height: Math.round((side * height) / width / 2) * 2 };
}

export function preview({ root = null, config, file: listFile, raw }, { out = null, useFocus = false, height = 1080, pictureFor = null, voiceOverride = null, libraryCues = true, musicBed: withMusic = true, voiceless = false, full = false, short: shortGiven, captions: captionsGiven, run = defaultRun, recording = () => isRecording(config, root ?? path.dirname(listFile)) } = {}) {
  if (recording()) throw new Error('OBS is recording; this makes pictures and sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.');
  const cut = readCut(raw, { config });
  const starts = timelineStarts(cut);
  const spans = previewSpans(cut);
  const voice = voiceless ? null : (voiceOverride ?? voicePlan({ root: root ?? path.dirname(listFile), config, raw }, cut, { allowChanged: true }));
  const DIR = path.join(config.paths.output, 'preview');
  // height is the short side; a portrait cut keeps its own aspect
  const { width, height: h } = previewSize(cut, height);
  const portrait = cut.height > cut.width;
  // the letterbox of footage that does not fill the frame is the one backdrop's edge colour, not a separate paper colour
  const pad = edgeHex(backdropOf(config.look.motion?.backdrop));
  const parts = path.join(DIR, 'parts');
  const dest = out ? path.resolve(out) : path.join(DIR, `${path.basename(listFile, '.json')}${useFocus ? '-focus' : ''}${withMusic ? '' : '-nomusic'}${voiceless ? '-novoice' : ''}.mp4`);
  fs.mkdirSync(parts, { recursive: true });
  // the voice's peak, measured once: the sound cues and the memes (clips and sounds) are held under it. With no voice yet
  // it is the peak yt audio brings a voice to, so a draft never plays the effects at whatever level they were written
  const voiceSrc = voice ? voice.file : voiceFile({ root: root ?? path.dirname(listFile), config });
  const needsPeak = cut.sfx?.length || cut.beats.some((b) => b.meme !== undefined);
  const voicePeak = needsPeak ? voicePeakFor(voiceSrc, config).peak : null;
  const memes = memeBeatGains(cut, { config, voicePeak });
  // A Short plays its one Short render beat by beat, with its word captions on top: the picture that ships, not each beat's own
  // render. A Short render that is missing or not current is refused with the command that makes it.
  const short = shortGiven !== undefined ? shortGiven : portrait && config.short ? shortRender({ root, config, file: listFile, raw }) : null;
  if (short && !short.focus) throw new Error(`the Short render of ${short.shot.name} is ${short.file ? 'not current' : 'not made yet'}; run yt motion render ${short.list ?? "<the Short's motion.json>"} first`);
  const overlay = !short ? null : captionsGiven !== undefined ? captionsGiven : shortCaptions({ root, config, file: listFile, sec: starts.at(-1)?.end ?? 0, out: path.join(DIR, 'captions-overlay.mov') });
  const overlayKey = overlay && fs.existsSync(`${overlay.file}.key`) ? fs.readFileSync(`${overlay.file}.key`, 'utf8') : '';
  const files = [];
  const partCount = { rebuilt: 0, reused: 0 };
  const pictures = [];
  const unfocused = [];
  fs.rmSync(picturesPath(dest), { force: true });
  cut.beats.forEach((b, i) => {
    // a draft's picture for this beat (a shot's render or still) is read like a focus render: from 0, for the beat's length.
    // It is asked for every beat, a placeholder included, and wins over the slate.
    const picture = short ? short.focus[`focus-${i}`] : pictureFor ? pictureFor(i, b) : null;
    if (picture && !fs.existsSync(picture.file)) throw new Error(`${beatWhere(cut, i, starts)}: its picture file is missing: ${picture.file}`);
    // a placeholder with no picture plays its slate, made by yt cut timeline
    const slate = !picture && b.kind === 'placeholder' ? slateFile(path.join(config.paths.output, 'slates'), b, cut, config.look.motion?.backdrop ?? {}) : null;
    if (slate && !fs.existsSync(slate)) throw new Error(`${beatWhere(cut, i, starts)} is a placeholder and its slate is not made yet; run yt cut timeline first`);
    const pick = !picture && useFocus && b.fx && !slate ? pickFocus(focusDir(config), b) : null;
    // a slowed footage beat plays the RIFE clip yt build made for it (yt rife), as the timeline does
    const smooth = !picture && !pick && !slate && wantsRife(b, config.rife) ? smoothClip(b, cut.media[b.src], config) : null;
    const focused = !!pick || !!slate || !!picture || !!smooth;
    // footage with an fx crop that plays raw shows the recording's sidebar: the QA rule preview-unfocused reads this list from the stamp
    if (!portrait && b.kind === 'clip' && b.fx && !pick && !slate && !picture) unfocused.push(i + 1);
    const src = picture ? picture.file : slate ?? (pick ? pick.file : smooth ?? cut.media[b.src]);
    // a picture shorter than its beat (a short render, footage that ends early) holds its last frame to the full beat length (tpad, then trim),
    // so the part is always exactly its frames long, in picture and in sound, and the beats after it never move
    // a still holds for the whole beat; read once it would be one frame and the part would come out about 1 s
    // a still source on a cut beat (a jpg or png) is the same: one frame, held for the beat, never read from b.in or sped
    const still = /\.(png|jpe?g)$/i.test(src);
    const read = previewInput(b, focused || still);
    const { readSec, speed } = read;
    const inSec = picture?.inSec ?? read.inSec;
    const { len, frames } = spans[i];
    const samples = Math.round(len * 48000);
    const label = burnedLabel(cut, i);
    const memeGain = memes.gains[i] ?? 0;
    // the beat's overlay (kinetic type), drawn over the picture from atSec into the beat, as on its own track in the timeline
    const over = b.overlay ? { file: cut.media[b.overlay.src], at: b.overlay.atSec } : null;
    if (over && !fs.existsSync(over.file)) throw new Error(`${beatWhere(cut, i, starts)}: its overlay file is missing: ${over.file}`);
    // a Short's render and a draft's picture are silent; an ownSound beat keeps its own file's sound over them
    const own = picture && playsOwnFile(cut, i) && fs.existsSync(cut.media[b.src]) && hasAudio(cut.media[b.src]) ? cut.media[b.src] : null;
    const key = segmentKey([src, fs.statSync(src).mtimeMs, inSec, readSec, speed, label, height, 'pad2', 'colour709', 'frames', frames, ...(short ? ['short', overlayKey, starts[i].start] : []), b.mute || picture ? 'mute' : '', ...(own ? ['own', own, fs.statSync(own).mtimeMs, b.inSec, b.durSec, b.speed ?? 1] : []), ...(still ? ['loop'] : []), ...(memeGain ? ['meme', memeGain] : []), ...(portrait ? ['portrait', width, h] : []), ...(over ? ['overlay', over.file, fs.statSync(over.file).mtimeMs, over.at] : [])]);
    const part = path.join(parts, `${key}.mov`);
    if (full || !fs.existsSync(part)) {
      partCount.rebuilt++;
      const v = `setpts=(PTS-STARTPTS)/${speed},scale=${width}:${h}:force_original_aspect_ratio=decrease:flags=lanczos,pad=${width}:${h}:(ow-iw)/2:(oh-ih)/2:color=${pad},fps=${PREVIEW_FPS},tpad=stop_mode=clone:stop_duration=${len},trim=end_frame=${frames},${COLOUR_FILTER}`;
      // the finished picture goes two ways: hashed as it is (lib/picture-id.mjs), and with the label into the part
      const labelOf = (text) => `drawtext=text='${drawtextEscape(text)}':x=24:y=h-th-18:fontsize=${Math.round(height / 54)}:fontcolor=0x7c7c8c:box=1:boxcolor=${pad}@0.7:boxborderw=8`;
      const out2 = short ? ',split=2[pic][v]' : `,split=2[pic][raw];[raw]${labelOf(label)}[v]`;
      // a draft's picture is silent: a render's own sound would play under the draft voice
      const audio = !picture && hasAudio(src) && !b.mute;
      const args = ['-v', 'error', ...(still ? ['-loop', '1', '-framerate', String(PREVIEW_FPS)] : []), '-ss', String(inSec), '-t', String(readSec), '-i', src];
      if (own) args.push('-ss', String(b.inSec), '-t', String(b.durSec), '-i', own);
      else if (!audio) args.push('-f', 'lavfi', '-t', String(len), '-i', 'anullsrc=r=48000:cl=stereo');
      let inputs = audio ? 1 : 2;
      const ov = short && overlay ? (args.push('-ss', String(starts[i].start), '-t', String(readSec), '-i', overlay.file), inputs++) : null;
      const bo = over ? (args.push('-i', over.file), inputs++) : null;
      // each overlay's clock starts at 0 (a file's own start time would shift it), the beat overlay then moved to its at
      const layers = [
        ...(ov === null ? [] : [`[${ov}:v]scale=${width}:${h},fps=${PREVIEW_FPS},setpts=PTS-STARTPTS,format=yuva444p`]),
        ...(bo === null ? [] : [`[${bo}:v]setpts=PTS-STARTPTS,scale=${width}:${h}:flags=lanczos,fps=${PREVIEW_FPS},setpts=PTS+${over.at}/TB,format=yuva444p`]),
      ];
      const vgraph = !layers.length ? `[0:v]${v}${out2}`
        : [`[0:v]${v}[b0]`, ...layers.map((l, k) => `${l}[o${k}];[b${k}][o${k}]overlay=eof_action=pass:format=auto${k === layers.length - 1 ? `,format=yuv420p${out2}` : `[b${k + 1}]`}`)].join(';');
      args.push('-filter_complex', `${vgraph};${audio ? `[0:a]${atempo(speed)},${memeGain ? `volume=${Number(memeGain.toFixed(2))}dB,` : ''}aresample=48000,aformat=channel_layouts=stereo,apad,atrim=end_sample=${samples}[a]` : `[1:a]${own ? `asetpts=PTS-STARTPTS,${atempo(b.speed ?? 1)},aresample=48000,aformat=channel_layouts=stereo,` : ''}apad,atrim=end_sample=${samples}[a]`}`, ...pictureOutput(part), '-map', '[v]', '-map', '[a]');
      const enc = ['-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', ...COLOUR_ENC];
      args.push(...enc, '-c:a', 'pcm_s16le', '-y', part);
      dropPartPicture(part);
      run(capThreads(args));
      checkPart(part, frames, len, beatWhere(cut, i, starts));
      // the label's digits are its time and beat number: a beat that only moved shows the same picture
      savePartPicture(part, frames, [enc, short ? null : labelOf(label.replace(/\d/g, '0'))]);
    } else partCount.reused++;
    files.push(part);
    pictures.push({ frames, picture: partPicture(part, frames) });
  });
  const lens = spans.map((s) => s.len);
  const t = spans.length ? spans[spans.length - 1].end : 0;
  // a draft voice must never be taken for the recorded one: the marker is written before anything is mixed, so a
  // run that dies mid-way leaves the marker, not an unmarked draft. A normal run clears it only once it has succeeded.
  const draftSide = `${dest}.draft-voice.json`;
  if (voiceOverride) fs.writeFileSync(draftSide, JSON.stringify({ draftVoice: true }) + '\n');
  const listTxt = path.join(parts, 'concat.txt');
  fs.writeFileSync(listTxt, files.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  // a Short burns its own word captions and no label, so it carries no label track either
  const subs = short ? null : path.join(parts, `${path.basename(dest, path.extname(dest))}.labels.srt`);
  if (subs) fs.writeFileSync(subs, previewSubtitles(cut, spans, starts));
  // the music bed, timed to this preview's beats, and the voice, mixed with the clips' own sound
  // the preview's beat starts: the timeline's, to the preview frame (the same at 30 fps). The music bed is placed by the
  // same whole-frame lengths (lens), and the speech is moved onto these starts, so the duck sits on the preview's clock.
  const previewStarts = spans.map((s) => s.start);
  // the music ducks around the voice's words (the same envelope as the studio and Resolve); a draft voice has no words yet,
  // so each of its pieces counts as one stretch of speech. musicBed false: no bed at all (the studio plays the music itself).
  const tl = starts.map((s) => s.start);
  // no voice at all: the draft spans of audio.music.draftSpeech (timeline seconds), moved onto the preview's clock like a timed voice
  const draftPreviewSpeech = () => {
    const f = draftSpeechFile({ root: root ?? path.dirname(listFile), config });
    if (!f) return null;
    console.log(draftSpeechLine(f));
    return readDraftSpeech(f).map((x) => ({ start: toPreviewTime(x.start, tl, previewStarts), end: toPreviewTime(x.end, tl, previewStarts) }));
  };
  let heard;
  const speechNow = () => (heard ??= voiceOverride
    ? piecePlaces(voice?.pieces ?? [], { fps: cut.fps, previewStarts, timelineStarts: starts.map((s) => s.startFrame) }).map((p) => ({ start: p.at, end: p.at + p.dur }))
    : voice
      ? speechOfPlan({ config, plan: voice }).map((x) => ({ start: toPreviewTime(x.start, tl, previewStarts), end: toPreviewTime(x.end, tl, previewStarts) }))
      : draftPreviewSpeech());
  // the clip sound follows the same envelope over the same words, on the beats the timeline ducks (lib/clip-sound.mjs)
  let clipPoints = null;
  if (voice?.pieces.length && clipSoundOn(config)) {
    const curve = clipEnvelope(speechNow(), t, clipDuck(config));
    clipPoints = maskedPoints(curve, spans, duckedBeats(cut.beats, spans, curve));
  }
  // a beat's own gain and fades, whatever the voice does
  const shape = shapeCurve(cut.beats, spans, clipDuck(config));
  let bed = null;
  if (withMusic && cut.music?.length) {
    const speech = speechNow();
    const ms = musicSettings(config);
    bed = musicBed(cut, lens, path.join(parts, 'music-bed.wav'), { speech, duck: ms.duck, dynamic: ms.dynamic, full });
  }
  // the sound cues, held under the voice's peak (config audio.sfx), as a second bed
  const partStarts = previewStarts;
  // libraryCues false: the studio plays library cues itself, so this copy keeps only the meme sounds
  const bedCut = libraryCues ? cut : { ...cut, sfx: (cut.sfx ?? []).filter((c) => c.meme !== undefined) };
  const cues = sfxBed(bedCut, { config, voicePeak, timelineStarts: starts.map((s) => s.start), previewStarts, totalSec: t, out: path.join(parts, libraryCues ? 'sfx-bed.wav' : 'sfx-bed-nocues.wav'), full });
  if (bed || cues || shape || voice?.pieces.length) {
    // one pass: the parts' picture copied straight from the concat list, their sound mixed with the beds and the voice
    run(capThreads(voiceMixArgs({
      joined: listTxt, concat: true, subs, voice: voice?.pieces.length ? voice.file : null, pieces: voice?.pieces ?? [], fps: cut.fps, previewStarts,
      timelineStarts: starts.map((s) => s.startFrame), duckDb: config.audio?.duckDb ?? 0, out: dest, bed: bed?.file ?? null, sfx: cues?.file ?? null, clipPoints, shapePoints: shape,
    })));
  } else run(capThreads(['-v', 'error', '-f', 'concat', '-safe', '0', '-i', listTxt, ...(subs ? ['-i', subs, '-map', '0:v', '-map', '0:a', '-map', '1:s', '-c:s', 'mov_text', '-disposition:s:0', 'default'] : []), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-y', dest]));
  // an older preview's joined copy of the whole picture: no longer made, and as big as the preview
  fs.rmSync(path.join(parts, 'joined.mov'), { force: true });
  // which cut list this was made from, and on which clock; yt cut qa refuses a preview whose stamp is not the cut list's now
  writeStamp(dest, cutStampOf({ raw, file: listFile, root }), { cut: listFile, clock: PREVIEW_CLOCK, voiceless, shortCaptions: short ? !!overlay : null, unfocused });
  writePictures(dest, pictures, { fps: PREVIEW_FPS });
  if (!voiceOverride) fs.rmSync(draftSide, { force: true });
  return { dest, unfocused, seconds: t, partStarts, partLens: lens, beats: files.length, music: bed?.placed.length ?? 0, sfx: cues?.placed.length ?? 0, parts: partCount, cuePieces: { music: bed?.pieces ?? null, sfx: cues?.pieces ?? null }, voice: voice?.pieces.length ?? 0, warnings: [...(voice?.warnings ?? []), ...(memes.notes), ...(cues?.notes ?? [])] };
}
