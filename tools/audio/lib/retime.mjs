// The cut follows the real voice. voiceSpans finds, for each beat with a voice line, the span of its own
// words in the recording (the script check's alignment, so a line read across two beats splits at the
// script's paragraph). retimePlan proposes per beat where its line starts (voiceAt, the lead) and, where
// lead + line + tail outruns the beat, a longer beat: the extra comes from the source after the beat's
// out, or the slate stays up longer for a placeholder. A beat that is one slice of a continuous recording (the next
// beat goes on from where it ends) would replay that footage if it grew, so it plays slower instead, down to
// audio.fit.minSpeed (1 turns that off), and is marked speedBy retime; an ownSound beat is never slowed. It never writes; yt audio retime --write does.
// A run-on line (voiceSpan, lib/voice-runs.mjs) is fitted over its whole group, and a pair (voiceContinues) as one reading
// with audio.joinGapSec between its halves: the extra frames are shared by the beats in proportion to their length, or,
// when that would replay a slice of one recording, every beat plays slower by the same factor.
// voicePieces cuts the recording into one piece per voiced beat, placed on the timeline frames, so the
// FCPXML voice track and the final captions sit at the same times.
import fs from 'node:fs';
import path from 'node:path';

import { compare } from './align.mjs';
import { recordingPauses, snapToPauses } from './pauses.mjs';
import { isRecording, sha256File } from './source.mjs';
import { readCut } from '../../roughcut/lib/cut.mjs';
import { beatAt, beatFrames, fmtTimeline, parseTime, rawSpan, shiftForGrowth, timelineStarts } from '../../roughcut/lib/timeline.mjs';
import { voiceRuns } from '../../roughcut/lib/voice-runs.mjs';

const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const ceil4 = (x) => Math.ceil(x * 1e4 - 1e-6) / 1e4;
/** Default for audio.joinGapSec (config/defaults.json has it with its why). */
export const JOIN_GAP_SEC = 0.1;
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
 * A reading the clone made from text (yt voice clone read) knows where each line starts and ends in the file: the
 * sidecar's lines. Those replace the transcript's guess, which put line edges up to a second early, so a piece lost its
 * last word and the next one began with it (gta6-style-city, 2026-11-23: the owner trimmed 19 clips by hand in Resolve).
 * A line whose text changed since the read keeps its transcript span. Nothing changes without a read sidecar.
 * A copy of another length takes the edges scaled to it, and only when tempoRatio below shows it is the same reading at
 * another tempo (voice-pvc2.wav -> .fast.wav, 20261123-223536-b38e); a trimmed or cut copy keeps the transcript's edges.
 */
export function cloneReadSpans(spans, sidecar, { recordingSec, tolSec = 0.05 } = {}) {
  if (sidecar?.mode !== 'read' || !Array.isArray(sidecar.lines)) return spans;
  const byBeat = new Map(sidecar.lines.map((l) => [l.beat, l]));
  const lineOf = (s) => {
    const l = byBeat.get(s.beat);
    return l && oneLine(l.line) === oneLine(s.voice) && Number.isFinite(l.start) && Number.isFinite(l.end) ? l : null;
  };
  const same = Math.abs(recordingSec - sidecar.sec) <= tolSec;
  const ratio = same ? 1 : tempoRatio(spans.map((s) => [s.from, lineOf(s)?.start]), recordingSec / sidecar.sec);
  if (ratio === null) return spans;
  return spans.map((s) => {
    const l = lineOf(s);
    return l ? { ...s, from: l.start * ratio, to: l.end * ratio } : s;
  });
}

const median = (xs) => {
  const v = [...xs].sort((a, b) => a - b);
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

/**
 * The length ratio when a copy is the reading at another tempo, else null. pairs: [heard start, sidecar start] per line.
 * The scaled starts must sit within the transcript's own error (median 0.35 s, worst 1 s, at least 4 lines), and fit much
 * better than the same starts moved by one amount, which is what a copy with its head trimmed looks like.
 */
function tempoRatio(pairs, ratio) {
  if (!(ratio >= 0.5 && ratio <= 1.5) || Math.abs(ratio - 1) < 0.02) return null;
  const p = pairs.filter(([h, x]) => Number.isFinite(h) && Number.isFinite(x));
  if (p.length < 4) return null;
  const scaled = p.map(([h, x]) => Math.abs(h - x * ratio));
  const moved = p.map(([h, x]) => h - x);
  const by = median(moved);
  if (median(scaled) > 0.35 || Math.max(...scaled) > 1) return null;
  return median(scaled) < 0.4 * median(moved.map((d) => Math.abs(d - by))) ? ratio : null;
}

/**
 * Saved spans placed on the cut as it is now: the k-th voiced beat takes the k-th span when its line is
 * the same, so adding or moving a silent beat keeps the timing. Throws when a line changed.
 */
export function matchSpans(raw, saved, { config = null, allowChanged = false } = {}) {
  const voiced = voicedBeats(raw.beats ?? []);
  const starts = timelineStarts(readCut(raw, { config }));
  for (const [k, v] of voiced.entries()) {
    if (allowChanged && saved[k] && saved.length === voiced.length) continue;
    if (!saved[k] || oneLine(saved[k].voice) !== v.voice) throw new Error(`${where(raw, v.i, starts)}: its voice line changed since the voice was timed; run yt audio retime again`);
  }
  if (saved.length !== voiced.length) throw new Error(`the voice was timed for ${saved.length} lines, the cut has ${voiced.length}; run yt audio retime again`);
  return voiced.map((v, k) => ({ ...saved[k], beat: v.i + 1 }));
}

/** The beats (1-based) whose voice line differs from the one the voice was timed for; only meaningful when the line counts match. */
export function changedLines(raw, saved) {
  const voiced = voicedBeats(raw.beats ?? []);
  return voiced.filter((v, k) => saved[k] && oneLine(saved[k].voice) !== v.voice).map((v) => v.i + 1);
}

/**
 * How the cut's voice lines differ from the ones the voice was timed for: { changed: [beat], added: [beat], removed: n }.
 * Beats are 1-based. With equal line counts it names the lines whose text changed; with unequal counts it walks both lists
 * (a line the saved timing doesn't have is "added", saved lines left over are "removed"), so a message can name the beats.
 */
export function staleLines(raw, saved) {
  const voiced = voicedBeats(raw.beats ?? []);
  if (voiced.length === saved.length) return { changed: changedLines(raw, saved), added: [], removed: 0 };
  const left = saved.map((s) => oneLine(s.voice));
  const added = [];
  for (const v of voiced) {
    const k = left.indexOf(v.voice);
    if (k >= 0) left.splice(k, 1);
    else added.push(v.i + 1);
  }
  return { changed: [], added, removed: left.length };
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

/** extra whole frames split over beats of `frames` frames, in proportion; the frames left over go to the largest remainders, earliest first. */
export function shareFrames(extra, frames) {
  const total = frames.reduce((a, b) => a + b, 0);
  const exact = frames.map((f) => (total > 0 ? (extra * f) / total : extra / frames.length));
  const out = exact.map((x) => Math.floor(x + 1e-9));
  const order = exact.map((x, n) => [Math.round((x - out[n]) * 1e6), n]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let left = extra - out.reduce((a, b) => a + b, 0), q = 0; left > 0; left--, q++) out[order[q % order.length][1]]++;
  return out;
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
  const joinGap = config?.audio?.joinGapSec ?? JOIN_GAP_SEC;
  const runs = voiceRuns(raw.beats);
  const spanOf = new Map(spans.map((s) => [s.beat - 1, s]));
  // the beats a heard line is fitted over: its whole reading when every line of it was heard (fitted at its first line),
  // else its own group; null for a line its reading's first line fits
  const fitUnit = (i) => {
    const chain = [];
    for (let k = runs.reading[i]; k >= 0; k = runs.continuedBy[k]) chain.push(k);
    if (chain.length > 1 && chain.every((k) => spanOf.get(k)?.from != null)) return i === chain[0] ? { lines: chain, last: runs.readingEnd[chain[0]] } : null;
    return { lines: [i], last: Math.max(i, runs.groupEnd[i]) };
  };
  // one run-on unit: one need over the frames of all its beats
  const fitRunOn = ({ lines: unitLines, last }) => {
    const h = unitLines[0];
    const idx = Array.from({ length: last - h + 1 }, (_, n) => h + n);
    const sets = idx.map(() => ({}));
    const voiceAt = cut.beats[h].voiceAt ?? lead;
    if (cut.beats[h].voiceAt === undefined) sets[0].voiceAt = [undefined, lead];
    const lens = unitLines.map((k) => spanOf.get(k).to - spanOf.get(k).from);
    const need = voiceAt + lens.reduce((a, b) => a + b, 0) + (unitLines.length - 1) * joinGap + tail;
    const fr = idx.map((k) => starts[k].endFrame - starts[k].startFrame);
    const frames = fr.reduce((a, b) => a + b, 0);
    const needFrames = Math.ceil(need * fps - 1e-6);
    const adds = idx.map(() => 0);
    const helds = idx.map(() => 0);
    const at = where(raw, h, starts);
    const said = unitLines.length > 1 ? `lines ${lens.map((x) => x.toFixed(2)).join(' + ')} s + ${unitLines.length - 1} join${unitLines.length > 2 ? 's' : ''} of ${joinGap.toFixed(2)}` : `line ${lens[0].toFixed(2)} s`;
    const what = `${said} + lead ${voiceAt.toFixed(2)} + tail ${tail.toFixed(2)} over beats ${h + 1} to ${last + 1} need ${need.toFixed(2)} s, the ${idx.length} beats are ${(frames / fps).toFixed(2)} s`;
    const head = { beat: h + 1, heard: true, needFrames, reading: idx.map((k) => k + 1) };
    if (needFrames > frames) {
      const extra = needFrames - frames;
      const share = shareFrames(extra, fr);
      const rbs = idx.map((k) => read.beats[k]);
      const canSlow = minSpeed < 1 && rbs.every((rb, n) => rb.kind === 'clip' && cut.beats[idx[n]].ownSound !== true);
      // a slice of one continuous recording: growing it by its share would play the next beat's opening again
      const replays = canSlow && rbs.some((rb, n) => {
        const nb = read.beats[idx[n] + 1];
        return nb?.kind === 'clip' && nb.src === rb.src && nb.inSec >= rb.inSec && rb.inSec + ((fr[n] + share[n]) * (rb.speed ?? 1)) / fps - nb.inSec >= replayMin;
      });
      if (replays) {
        const speeds = rbs.map((rb, n) => speedForFrames(rb.durSec, fps, fr[n] + share[n]));
        const slowest = Math.min(...speeds);
        if (slowest < minSpeed - 1e-9) {
          head.short = true;
          helds[0] = extra;
          lines.push(`${at}: ${what} and they are slices of one recording; slowing them enough means speed ${slowest.toFixed(2)}, under the minimum ${minSpeed} (audio.fit.minSpeed): needs a hold or a shorter line`);
        } else {
          head.slowed = true;
          idx.forEach((k, n) => {
            sets[n].speed = [cut.beats[k].speed, speeds[n]];
            sets[n].speedBy = [cut.beats[k].speedBy, { by: 'retime', speed: speeds[n] }];
            adds[n] = share[n];
          });
          lines.push(`${at}: ${what} and they are slices of one recording, so they play slower instead of longer: speed ${new Set(speeds).size === 1 ? `${speeds[0]} on every beat` : speeds.join(', ')} (+${extra} frames shared, their source ranges stay the same)`);
        }
      } else {
        const notes = [];
        const changes = [];
        idx.forEach((k, n) => {
          const rb = rbs[n];
          const speed = rb.speed ?? 1;
          const want = fr[n] + share[n];
          let durSec = (want * speed) / fps;
          const len = rb.kind === 'clip' ? sourceLen[rb.src] : undefined;
          if (len !== undefined && rb.inSec + durSec > len) {
            durSec = len - rb.inSec;
            helds[n] = want - Math.floor((durSec / speed) * fps + 1e-6);
            notes.push(`beat ${k + 1}: source ${rb.src} ends at ${len} s: ${helds[n]} frames short`);
          }
          const c = withLength(cut.beats[k], durSec);
          if (c.to !== c.from) {
            sets[n][c.field] = [c.from, c.to];
            changes.push(`beat ${k + 1} ${c.field} ${c.from} -> ${c.to}`);
          }
          adds[n] = share[n] - helds[n];
        });
        const got = adds.reduce((a, b) => a + b, 0);
        lines.push(`${at}: ${what}: +${got} frames shared (${changes.join(', ')})${notes.length ? `; ${notes.join('; ')}; extend the shot, shorten the line or hold the last frame in Resolve` : ''}`);
      }
    }
    idx.forEach((k, n) => {
      for (const [key, [, v]] of Object.entries(sets[n])) cut.beats[k][key] = v;
      const entry = { beat: k + 1, heard: true, needFrames: n === 0 ? needFrames : 0, addFrames: adds[n], heldFrames: helds[n], set: sets[n] };
      if (n === 0) beats.push({ ...entry, ...head, needFrames });
      else if (unitLines.includes(k) || Object.keys(sets[n]).length || adds[n]) beats.push({ ...entry, line: h + 1 });
    });
    return adds.reduce((a, b) => a + b, 0);
  };
  for (const s of spans) {
    const i = s.beat - 1;
    const b = cut.beats[i];
    const at = where(raw, i, starts);
    const unit = s.from == null ? undefined : fitUnit(i);
    if (unit === null) continue;
    if (unit && unit.last > i) {
      added += fitRunOn(unit);
      continue;
    }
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
 * A pair (voiceContinues, both halves heard) is one sentence: the first half ends at its last word, and the second half
 * starts joinGap seconds (audio.joinGapSec) after it, with that much air before its first word, wherever the cut is.
 */
export function voicePieces(raw, read, spans, { lead, tail, recordingSec = Infinity, joinGap = JOIN_GAP_SEC }) {
  const { fps } = read;
  const starts = timelineStarts(read);
  const heard = spans.filter((s) => s.from != null).sort((a, b) => a.from - b.from);
  const endFrame = Number.isFinite(recordingSec) ? Math.floor(recordingSec * fps + 1e-6) : Infinity;
  const runs = voiceRuns(raw.beats);
  const heardBeats = new Set(heard.map((s) => s.beat - 1));
  const placed = new Map();
  return heard
    .map((s, k) => {
      const prev = heard[k - 1];
      const next = heard[k + 1];
      const i = s.beat - 1;
      const voiceAt = raw.beats[i].voiceAt ?? lead;
      // the first half of a heard pair has no tail; the second half follows it (placed first: it was read first)
      const joinsNext = runs.continuedBy[i] >= 0 && heardBeats.has(runs.continuedBy[i]);
      const after = runs.continues[i] >= 0 ? placed.get(runs.continues[i]) : undefined;
      let srcFrame = Math.max(0, Math.round((s.from - (after ? Math.min(lead, joinGap) : Math.min(lead, voiceAt))) * fps));
      if (prev) srcFrame = Math.max(srcFrame, Math.round(((prev.to + s.from) / 2) * fps));
      let end = Math.min(endFrame, Math.round((s.to + (joinsNext ? 0 : tail)) * fps));
      if (next) end = Math.min(end, Math.round(((s.to + next.from) / 2) * fps));
      const startFrame = after
        ? Math.max(0, Math.round(after.startFrame + (after.to * fps - after.srcFrame) + joinGap * fps - (s.from * fps - srcFrame)))
        : Math.max(starts[i].startFrame, Math.round(starts[i].startFrame + voiceAt * fps - (s.from * fps - srcFrame)));
      placed.set(i, { startFrame, srcFrame, to: s.to });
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
 * (config voice.file, when given) is not the recording the words were heard from. The spans come back with each
 * join between two lines moved onto the real pause in the recording (lib/pauses.mjs; audio.snapToPauses false turns it off).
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
  const pauses = config.audio?.snapToPauses === false ? null : pausesOf(t.recording.path);
  return { ...t, spans: pauses ? snapToPauses(t.spans, pauses) : t.spans, file };
}

const pauseCache = new Map();
/** The recording's pauses (lib/pauses.mjs), once per file and version; null when it can't be read (no snapping then). */
export function pausesOf(file) {
  let key;
  try {
    const st = fs.statSync(file);
    key = `${file}:${st.size}:${st.mtimeMs}`;
  } catch {
    return null;
  }
  if (!pauseCache.has(key)) {
    let p = null;
    try {
      p = recordingPauses(file);
    } catch {
      p = null;
    }
    pauseCache.set(key, p);
  }
  return pauseCache.get(key);
}
