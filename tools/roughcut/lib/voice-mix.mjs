// The recorded voice on the cut: where each beat's piece of the recording plays (the same pieces the FCPXML
// voice track has, tools/audio/lib/retime.mjs voicePieces), and the ffmpeg mix that puts them into the
// preview with the artifact's own sound lowered under them (AGENTS.md: the artifact's sound plays low
// under the voice). yt cut timeline, yt cut preview and through the preview the QA gate use the same timing.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { envelopeVolume } from '../../audio/lib/music-duck.mjs';
import { changedLines, loadTiming, matchSpans, timingFile, voicePieces } from '../../audio/lib/retime.mjs';
import { fmtTimeline, timelineStarts } from './timeline.mjs';
import { voiceRuns } from './voice-runs.mjs';
import { mergeRanges, nestedSum } from './ff-sum.mjs';

/** An audio file's length, channels and rate. */
export function probeAudio(file) {
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`);
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,channels,sample_rate', '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${r.stderr.trim()}`);
  const j = JSON.parse(r.stdout);
  const a = j.streams.find((x) => x.codec_type === 'audio');
  if (!a) throw new Error(`no audio in ${file}`);
  return { durationSec: Number(j.format.duration), channels: a.channels, rate: Number(a.sample_rate) };
}

/** The voice file config voice.file names, resolved, or null when none is set. */
export const voiceFile = ({ root, config }) => (config.voice?.file ? path.resolve(root ?? '.', expandHome(config.voice.file)) : null);

/** What the voice timing depends on: [[name, file]] (the recording and retime.json), or [] with no voice. */
export function voiceInputs({ root, config }) {
  const file = voiceFile({ root, config });
  return file ? [['the voice recording', file], ['the voice timing', timingFile(config)]] : [];
}

/**
 * The recorded voice cut into one piece per voiced beat at the times yt audio retime found, or null when no
 * voice file is set: { file, sec, channels, rate, pieces, warnings }. Lines that run past their beat are named.
 */
export function voicePlan({ root, config, raw }, read, { allowChanged = false } = {}) {
  const file = voiceFile({ root, config });
  if (!file) return null;
  const timing = loadTiming(config, { voiceFile: file });
  if (!timing) throw new Error('voice.file is set, but the voice is not timed yet: run yt audio retime <words.json> --write first');
  const a = probeAudio(file);
  const lead = timing.lead ?? config.audio.lead;
  const tail = timing.tail ?? config.audio.tail;
  const pieces = voicePieces(raw, read, matchSpans(raw, timing.spans, { config, allowChanged }), { lead, tail, recordingSec: a.durationSec, joinGap: config.audio?.joinGapSec });
  const changed = allowChanged ? changedLines(raw, timing.spans) : [];
  const warnings = changed.length ? [`the voice line changed since the voice was timed on beat ${changed.join(', ')}: this draft plays the old timing there; run yt audio retime before a build`] : [];
  return { file, sec: a.durationSec, channels: a.channels, rate: a.rate, pieces, warnings: [...warnings, ...overrunWarnings(pieces, raw, read)] };
}

/** The lines that run past their beat, as messages; a run-on line (lib/voice-runs.mjs) only past its reading's last beat. */
export function overrunWarnings(pieces, raw, read) {
  const ends = timelineStarts(read);
  const runs = voiceRuns(raw.beats);
  const last = (i) => (runs.reading[i] >= 0 ? Math.max(i, runs.readingEnd[runs.reading[i]]) : i);
  return pieces
    .map((p) => ({ p, over: p.toTimeline(p.to) - ends[last(p.beat - 1)].end }))
    .filter((x) => x.over > 0)
    .map((x) => `beat ${x.p.beat} at ${fmtTimeline(ends[x.p.beat - 1].start)}: its line runs ${x.over.toFixed(1)} s past the beat; run yt audio retime --write`);
}

const num = (x) => String(Number(x.toFixed(6)));

/** Where each piece plays in a file whose beats start at previewStarts (seconds): [{ at, from, dur }]. */
export function piecePlaces(pieces, { fps, previewStarts, timelineStarts: startFrames }) {
  return pieces.map((p) => ({
    at: previewStarts[p.beat - 1] + (p.startFrame - startFrames[p.beat - 1]) / fps,
    from: p.srcFrame / fps,
    dur: p.durFrames / fps,
  }));
}

/** The filter that lowers the artifact's sound by db while a voice piece plays; anull with no pieces. Used with audio.clipSound off. */
export function duckFilter(places, db) {
  if (!places.length || !db) return 'anull';
  const spans = mergeRanges(places.map((p) => [p.at, p.at + p.dur]));
  return `volume=${db}dB:enable='${nestedSum(spans.map(([a, b]) => `between(t,${num(a)},${num(b)})`))}'`;
}

/** The filter that plays the clip sound's curve (lib/clip-sound.mjs); anull when it never leaves 0 dB. */
export const clipFilter = (points) => (points.some((p) => Math.abs(p.db) > 1e-9) ? envelopeVolume(points, 0) : 'anull');

/**
 * ffmpeg arguments that mix the voice pieces into a joined preview: input 0 the joined preview, then the
 * recording when there are pieces, then the music bed and the sound-cue bed (tools/audio/lib/sfx.mjs) when given. The pieces land at their beat's start in this preview plus
 * the same offset into the beat as on the timeline. previewStarts: each beat's start in the preview,
 * seconds. timelineStarts: each beat's start frame on the timeline.
 * clipPoints: the clip sound's curve on the preview clock (lib/clip-sound.mjs maskedPoints), the same envelope the
 * timeline's baked files carry; without it (audio.clipSound off) the clips drop by duckDb while a piece plays.
 * shapePoints: the beats' own gains and fades on the same clock (lib/clip-sound.mjs shapeCurve), before the duck.
 * concat: read input 0 as an ffmpeg concat list (the preview's parts, joined in this one pass with the picture copied, so no
 * joined copy of the whole picture is written first). subs: a subtitle file muxed in as the default subtitle track.
 */
export function voiceMixArgs({ joined, concat = false, subs = null, voice, pieces, fps, previewStarts, timelineStarts: startFrames, duckDb, out, bed = null, sfx = null, clipPoints = null, shapePoints = null }) {
  const places = piecePlaces(pieces, { fps, previewStarts, timelineStarts: startFrames });
  const parts = [`[0:a]${shapePoints ? `${clipFilter(shapePoints)},` : ''}${clipPoints ? clipFilter(clipPoints) : duckFilter(places, duckDb)}[art]`];
  const labels = ['[art]'];
  if (places.length) {
    parts.push(`[1:a]asplit=${places.length}${places.map((_, k) => `[s${k}]`).join('')}`);
    places.forEach((p, k) => {
      parts.push(`[s${k}]atrim=start=${num(p.from)}:duration=${num(p.dur)},asetpts=PTS-STARTPTS,adelay=${Math.round(p.at * 1000)}:all=1,aresample=48000,aformat=channel_layouts=stereo[p${k}]`);
      labels.push(`[p${k}]`);
    });
  }
  let next = places.length ? 2 : 1;
  if (bed) labels.push(`[${next++}:a]`);
  if (sfx) labels.push(`[${next++}:a]`);
  parts.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=first[a]`);
  const args = ['-v', 'error', ...(concat ? ['-f', 'concat', '-safe', '0'] : []), '-i', joined];
  if (places.length) args.push('-i', voice);
  if (bed) args.push('-i', bed);
  if (sfx) args.push('-i', sfx);
  if (subs) args.push('-i', subs);
  args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]', ...(subs ? ['-map', `${next}:s`, '-c:s', 'mov_text', '-disposition:s:0', 'default'] : []), '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-y', out);
  return args;
}
