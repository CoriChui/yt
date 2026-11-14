// The cut follows the real voice. voiceSpans finds, for each beat with a voice line, the span of its own
// words in the recording (the script check's alignment, so a line read across two beats splits at the
// script's paragraph). retimePlan proposes per beat where its line starts (voiceAt, the lead) and, where
// lead + line + tail outruns the beat, a longer beat: the extra comes from the source after the beat's
// out, or the slate stays up longer for a placeholder. A beat that is one slice of a continuous recording (the next
// beat goes on from where it ends) would replay that footage if it grew, so it plays slower instead, down to
// audio.fit.minSpeed (1 turns that off), and is marked speedBy retime; an ownSound beat is never slowed. It never writes; yt audio retime --write does.
// voicePieces cuts the recording into one piece per voiced beat, placed on the timeline frames, so the
// FCPXML voice track and the final captions sit at the same times.
import fs from 'node:fs';
import path from 'node:path';

import { compare } from './align.mjs';
import { isRecording, sha256File } from './source.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { beatAt, beatFrames, fmtTimeline, parseTime, rawSpan, shiftForGrowth, timelineStarts } from '../../roughcut/lib/timeline.mjs';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const ceil4 = (x) => Math.ceil(x * 1e4 - 1e-6) / 1e4;
const where = (raw, i, starts) => `beat ${i + 1}${raw.beats[i].label ? ` "${raw.beats[i].label}"` : ''} at ${fmtTimeline(starts[i].start)}`;

/** The beats with a voice line, in timeline order: [{ i, voice }]. */
export const voicedBeats = (beats) => beats.map((b, i) => ({ i, voice: oneLine(b.voice) })).filter((x) => x.voice);

/**
 * words: [{ word, start, end }] from yt audio transcribe. scriptParagraphs: one per voiced beat, in order.
 * Returns [{ beat, voice, from, to }] per voiced beat, seconds into the recording; null when never heard.
 */
export function voiceSpans(words, scriptParagraphs, beats) {
  const voiced = voicedBeats(beats);
  const paras = scriptParagraphs.map(oneLine).filter(Boolean);
  if (paras.length !== voiced.length) throw new Error(`the script has ${paras.length} paragraphs but the cut has ${voiced.length} beats with a voice line; run yt audio script again`);
  const r = compare(words, paras.join('\n\n'));
  return voiced.map((v, k) => {
    const p = r.paragraphs[k];
    return { beat: v.i + 1, voice: v.voice, from: p?.start ?? null, to: p?.end ?? null };
  });
}

/**
 * Saved spans placed on the cut as it is now: the k-th voiced beat takes the k-th span when its line is
 * the same, so adding or moving a silent beat keeps the timing. Throws when a line changed.
 */
export function matchSpans(raw, saved, { config = null } = {}) {
  const voiced = voicedBeats(raw.beats ?? []);
  const starts = timelineStarts(readCut(raw, { config }));
  for (const [k, v] of voiced.entries()) {
    if (!saved[k] || oneLine(saved[k].voice) !== v.voice) throw new Error(`${where(raw, v.i, starts)}: its voice line changed since the voice was timed; run yt audio retime again`);
  }
  if (saved.length !== voiced.length) throw new Error(`the voice was timed for ${saved.length} lines, the cut has ${voiced.length}; run yt audio retime again`);
  return voiced.map((v, k) => ({ ...saved[k], beat: v.i + 1 }));
}

/**
 * The speed (up to 4 decimals, 6 when 4 can't hit it) at which durSec of source takes exactly `frames` whole timeline frames,
 * the way beatFrames counts them. Rounded so the picture is never a frame short of the line it was slowed for.
 */
export function speedForFrames(durSec, fps, frames) {
  const x = (durSec * fps) / frames;
  for (const d of [4, 6]) {
    const f = 10 ** d;
    for (const s of [Math.floor(x * f) / f, Math.ceil(x * f) / f]) if (s > 0 && beatFrames({ durSec, speed: s }, fps) === frames) return s;
  }
  return x;
}

/**
 * The cut's sound cues moved with their beats after `cut` (a copy of raw, beats already changed): each keeps its offset
 * from the start of the beat that held it, on the real timeline starts before (`starts`) and after, so a beat that grew or
 * shrank takes its cues along (shiftForGrowth, negative growth included). Sets cut.sfx; returns [{ at, to, beat, file, meme? }].
 */
export function moveCues(cut, starts, config) {
  const cues = [];
  if (!Array.isArray(cut.sfx) || !cut.sfx.length) return cues;
  const after = timelineStarts(readCut({ ...cut, sfx: undefined }, { config })); // beat timing only: the cues were read above
  const move = shiftForGrowth(starts, after);
  cut.sfx = cut.sfx.map((c) => {
    const t = parseTime(c.at, 'at');
    const to = Math.round(move(t) * 1000) / 1000;
    if (Math.abs(to - t) < 0.0005) return c;
    cues.push({ at: c.at, to, beat: beatAt(starts, t), file: c.file, ...(c.meme ? { meme: c.meme } : {}) });
    return { ...c, at: to };
  });
  return cues;
}

/** The raw beat with its length set to durSec of source (timeline seconds times speed), in the form it was written. */
export function withLength(b, durSec) {
  const span = rawSpan(b);
  const delta = durSec - span.durSec;
  if (b.placeholder !== undefined) return { field: 'placeholder', from: b.placeholder, to: ceil4(span.durSec + delta) };
  if (b.dur !== undefined) return { field: 'dur', from: b.dur, to: ceil4(parseTime(b.dur, 'dur') + delta) };
  return { field: 'out', from: b.out, to: ceil4(parseTime(b.out, 'out') + delta) };
}

/**
 * cfg: { lead, tail, config?, sourceLen?: { mediaKey: seconds } }. Returns { cut (a new raw cut list),
 * beats: [{ beat, heard, needFrames, addFrames, heldFrames, set }], cues: [{ at, to, beat, file, meme? }], changed, report }.
 * The sound cues (cut.sfx, meme sounds too) move with their beats: each keeps its offset from the start of the beat that
 * held it, measured on the real timeline starts before and after (shiftForGrowth), so a source that runs short and the
 * frame rounding are taken into account.
 */
export function retimePlan(raw, spans, { lead, tail, config = null, sourceLen = {} } = {}) {
  const minSpeed = config?.audio?.fit?.minSpeed ?? 0.75;
  const replayMin = config?.qa?.replay?.minSec ?? 0.3;
  const read = readCut(raw, { config });
  const { fps } = read;
  const starts = timelineStarts(read);
  const cut = JSON.parse(JSON.stringify(raw));
  const lines = [];
  const beats = [];
  let added = 0;
  for (const s of spans) {
    const i = s.beat - 1;
    const b = cut.beats[i];
    const at = where(raw, i, starts);
    if (s.from == null) {
      beats.push({ beat: s.beat, heard: false, needFrames: 0, addFrames: 0, heldFrames: 0, set: {} });
      lines.push(`${at}: its line was not heard in the recording; unchanged`);
      continue;
    }
    const set = {};
    const voiceAt = b.voiceAt ?? lead;
    if (b.voiceAt === undefined) set.voiceAt = [undefined, lead];
    const line = s.to - s.from;
    const need = voiceAt + line + tail;
    const frames = starts[i].endFrame - starts[i].startFrame;
    const needFrames = Math.ceil(need * fps - 1e-6);
    let addFrames = 0;
    let heldFrames = 0;
    let note = '';
    const rb = read.beats[i];
    const nb = read.beats[i + 1];
    const speed0 = rb.speed ?? 1;
    // a slice of one continuous recording: growing it would play the next beat's opening again (qa replayed-footage)
    const joined = needFrames > frames && minSpeed < 1 && rb.kind === 'clip' && !b.ownSound && nb?.kind === 'clip' && nb.src === rb.src && nb.inSec >= rb.inSec && rb.inSec + (needFrames * speed0) / fps - nb.inSec >= replayMin;
    if (joined) {
      const slow = speedForFrames(rb.durSec, fps, needFrames);
      const what = `line ${line.toFixed(2)} s + lead ${voiceAt.toFixed(2)} + tail ${tail.toFixed(2)} needs ${need.toFixed(2)} s, the beat is ${(frames / fps).toFixed(2)} s and beat ${s.beat + 1} goes on from the same recording`;
      if (slow < minSpeed - 1e-9) {
        for (const [k, [, v]] of Object.entries(set)) b[k] = v;
        beats.push({ beat: s.beat, heard: true, needFrames, addFrames: 0, heldFrames: needFrames - frames, short: true, set });
        lines.push(`${at}: ${what}; slowing it enough means speed ${slow.toFixed(2)}, under the minimum ${minSpeed} (audio.fit.minSpeed): needs a hold or a shorter line`);
        continue;
      }
      set.speed = [b.speed, slow];
      set.speedBy = [b.speedBy, { by: 'retime', speed: slow }];
      const grew = needFrames - frames;
      added += grew;
      lines.push(`${at}: ${what}, so it plays slower instead of longer: speed ${speed0} -> ${slow} (+${grew} frames, its source range stays the same)`);
      for (const [k, [, v]] of Object.entries(set)) b[k] = v;
      beats.push({ beat: s.beat, heard: true, needFrames, addFrames: grew, heldFrames: 0, slowed: true, set });
      continue;
    }
    if (needFrames > frames) {
      const speed = speed0;
      let durSec = (needFrames * speed) / fps;
      const len = read.beats[i].kind === 'clip' ? sourceLen[read.beats[i].src] : undefined;
      if (len !== undefined && read.beats[i].inSec + durSec > len) {
        durSec = len - read.beats[i].inSec;
        const got = Math.floor((durSec / speed) * fps + 1e-6);
        heldFrames = needFrames - got;
        note = `; source ${read.beats[i].src} ends at ${len} s: ${heldFrames} frames short; extend the shot, shorten the line or hold the last frame in Resolve`;
      }
      const c = withLength(b, durSec);
      if (c.to !== c.from) set[c.field] = [c.from, c.to];
      addFrames = needFrames - heldFrames - frames;
      added += addFrames;
      lines.push(`${at}: line ${line.toFixed(2)} s + lead ${voiceAt.toFixed(2)} + tail ${tail.toFixed(2)} needs ${need.toFixed(2)} s, the beat is ${(frames / fps).toFixed(2)} s: +${addFrames} frames (${c.field} ${c.from} -> ${c.to})${note}`);
    }
    for (const [k, [, v]] of Object.entries(set)) b[k] = v;
    beats.push({ beat: s.beat, heard: true, needFrames, addFrames, heldFrames, set });
  }
  const total = starts.at(-1).end;
  const changed = beats.some((b) => Object.keys(b.set).length);
  const cues = changed ? moveCues(cut, starts, config) : [];
  const voiceAts = beats.filter((b) => b.set.voiceAt).length;
  if (voiceAts) lines.push(`voiceAt ${lead} s (the lead) set on ${voiceAts} beat${voiceAts > 1 ? 's' : ''}`);
  lines.push(added ? `the cut grows from ${fmtTimeline(total)} to ${fmtTimeline(total + added / fps)}` : `the cut stays ${fmtTimeline(total)} long`);
  if (cues.length) lines.push(`${cues.length === 1 ? '1 sound cue moves with its beat' : `${cues.length} sound cues move with their beats`} (the first: ${cues[0].file} ${fmtTimeline(parseTime(cues[0].at, 'at'))} -> ${fmtTimeline(cues[0].to)})`);
  return { cut, beats, cues, changed, report: lines.join('\n') };
}

/**
 * One piece of the recording per heard voiced beat: [{ beat, voice, from, to, srcFrame, durFrames, startFrame,
 * toTimeline(sec) }]. The piece starts lead seconds before the first word (never before the halfway point
 * from the line before) and ends tail seconds after the last (never past the halfway point to the next), and
 * is placed so its first word lands at the beat start plus voiceAt. Frames are timeline frames.
 */
export function voicePieces(raw, read, spans, { lead, tail, recordingSec = Infinity }) {
  const { fps } = read;
  const starts = timelineStarts(read);
  const heard = spans.filter((s) => s.from != null).sort((a, b) => a.from - b.from);
  const endFrame = Number.isFinite(recordingSec) ? Math.floor(recordingSec * fps + 1e-6) : Infinity;
  return heard
    .map((s, k) => {
      const prev = heard[k - 1];
      const next = heard[k + 1];
      const i = s.beat - 1;
      const voiceAt = raw.beats[i].voiceAt ?? lead;
      let srcFrame = Math.max(0, Math.round((s.from - Math.min(lead, voiceAt)) * fps));
      if (prev) srcFrame = Math.max(srcFrame, Math.round(((prev.to + s.from) / 2) * fps));
      let end = Math.min(endFrame, Math.round((s.to + tail) * fps));
      if (next) end = Math.min(end, Math.round(((s.to + next.from) / 2) * fps));
      const startFrame = Math.max(starts[i].startFrame, Math.round(starts[i].startFrame + voiceAt * fps - (s.from * fps - srcFrame)));
      return {
        beat: s.beat,
        voice: s.voice,
        from: s.from,
        to: s.to,
        srcFrame,
        durFrames: Math.max(1, end - srcFrame),
        startFrame,
        toTimeline: (sec) => (startFrame + sec * fps - srcFrame) / fps,
      };
    })
    .sort((a, b) => a.beat - b.beat);
}

/** Where yt audio retime keeps the timing of the voice: <output>/audio/retime.json. */
export const timingFile = (config) => path.join(config.paths.output, 'audio', 'retime.json');

const CHANGED = 'the voice changed since retime: run yt audio retime again';

/**
 * The saved timing, or null before the first yt audio retime. Throws on a file that can't be read, and when
 * the voice is not the one that was timed: the words file was written again after the retime, or voiceFile
 * (config voice.file, when given) is not the recording the words were heard from.
 */
export function loadTiming(config, { voiceFile = null } = {}) {
  const file = timingFile(config);
  if (!fs.existsSync(file)) return null;
  let t;
  try {
    t = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`could not read ${file}: ${e.message}; run yt audio retime again`);
  }
  if (!Array.isArray(t?.spans)) throw new Error(`${file} has no spans; run yt audio retime again`);
  if (!t.wordsHash || !t.recording) throw new Error(`${file} does not name the recording it timed; run yt audio retime again`);
  if (!t.words || !fs.existsSync(t.words)) throw new Error(`the words file ${t.words} is gone; run yt audio retime again`);
  if (sha256File(t.words) !== t.wordsHash) throw new Error(`${CHANGED} (${t.words} was written again after it)`);
  if (voiceFile && !isRecording(t.recording, voiceFile)) throw new Error(`${CHANGED} (voice.file ${voiceFile} is not the recording it timed, ${t.recording.path})`);
  return { ...t, file };
}
