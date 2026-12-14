// The final mix check: one export, measured as a whole. It does not separate voice from music.
// ffmpeg runs twice: loudnorm (integrated, true peak, range) and ebur128 + silencedetect + astats
// (short-term loudness over time, silences, brief dropouts, the highest sample).
// In a video folder it also reads the cut's music: how many cues, how many under the voice, and the Epidemic Sound
// subscription tracks, which carry a publishing condition (musicNotes, shared with yt packaging check). A cue file where
// subscription music lives (musicRoots) that the music index does not name counts as subscription too.

import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { parseLoudnorm } from './loudness.mjs';
import { musicLibrary } from './music-library.mjs';
import { sfxLibrary } from './sfx.mjs';
import { isSubscription } from './sfx-library.mjs';
import { parseEbur128 } from '../../roughcut/lib/loudness.mjs';
import { fmtTimeline } from '../../roughcut/lib/timeline.mjs';

const SHORT_TERM_SEC = 3;
const DROPOUT = { noiseDb: -80, minSec: 0.02, maxSec: 1, padSec: 2 };
const round1 = (n) => Math.round(n * 10) / 10;
const roundMs = (n) => Math.round(n * 1000) / 1000;

/** The two ffmpeg argument lists: the loudnorm measurement, and the scan for short-term, silence and peak. */
export function mixcheckArgs(file, a, mc) {
  const base = ['-nostdin', '-nostats', '-hide_banner', '-i', file, '-map', '0:a:0', '-vn'];
  const scan = [
    'ebur128=peak=true',
    `silencedetect@mix=n=${mc.silenceDb}dB:d=${mc.silenceSec}`,
    'astats=measure_perchannel=none:measure_overall=Peak_level',
    // Pad both edges past the maximum dropout length. Padding follows the other meters so those still see the original audio.
    `adelay=${DROPOUT.padSec * 1000}:all=1`,
    `apad=pad_dur=${DROPOUT.padSec}`,
    `silencedetect@dropouts=n=${DROPOUT.noiseDb}dB:d=${DROPOUT.minSec}`,
  ];
  return {
    loudnorm: [...base, '-af', `loudnorm=I=${a.targetLufs}:TP=${a.peakDbtp}:LRA=${a.lra}:print_format=json`, '-f', 'null', '-'],
    scan: [...base, '-af', scan.join(','), '-f', 'null', '-'],
  };
}

/** From the ebur128 log: the loudest short-term (3 s) window as { start, end, s }, or null for a silent file. */
export function loudestWindow(log) {
  const frames = [];
  for (const line of String(log).split('\n')) {
    const x = /\bt:\s*([\d.]+)\s+TARGET:\s*-?\d+\s*LUFS\s+M:\s*(-?[\d.]+|-?inf)\s+S:\s*(-?[\d.]+|-?inf)/.exec(line);
    if (!x) continue;
    const s = Number(x[3]);
    if (Number.isFinite(s)) frames.push({ t: Number(x[1]), s });
  }
  if (!frames.length) return null;
  // The short-term meter has seen less than 3 s before t = 3, so it only counts once the window is full.
  const full = frames.filter((f) => f.t >= SHORT_TERM_SEC);
  if (!full.length) return null;
  let best = full[0];
  for (const f of full) if (f.s > best.s) best = f;
  return { start: Math.max(0, best.t - SHORT_TERM_SEC), end: best.t, s: best.s };
}

/** silencedetect lines as [{ start, end, duration }]. A silence still open at the end runs to the file's end. */
export function parseSilences(log, durationSec, detector) {
  const out = [];
  let open = null;
  for (const line of String(log).split('\n')) {
    if (detector && !line.includes(`[silencedetect@${detector} @ `)) continue;
    const st = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (st) open = Math.max(0, Number(st[1]));
    const en = /silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/.exec(line);
    if (en) {
      out.push({ start: open ?? Math.max(0, Number(en[1]) - Number(en[2])), end: Number(en[1]), duration: Number(en[2]) });
      open = null;
    }
  }
  if (open !== null && Number.isFinite(durationSec) && durationSec > open) out.push({ start: open, end: durationSec, duration: durationSec - open });
  return out;
}

export function parseDuration(log) {
  const d = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(String(log));
  return d ? Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]) : NaN;
}

/** The highest sample level in dBFS from astats' Overall block, or null. */
export function parseSamplePeak(log) {
  const i = String(log).lastIndexOf('Overall');
  const m = i < 0 ? null : /Peak level dB:\s*(-?[\d.]+|-?inf)/.exec(String(log).slice(i));
  return m ? Number(m[1]) + 0 : null;
}

/** Runs both passes (no third: the loudness frames come from the scan). Throws a plain Error when ffmpeg is missing or cannot read the file. */
export function measureMix(file, a, mc, spawn = spawnSync) {
  const args = mixcheckArgs(file, a, mc);
  const run = (list) => {
    const r = spawn('ffmpeg', list, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
    if (/does not contain any stream|Stream map '0:a:0' matches no streams|matches no streams/.test(String(r.stderr))) throw new Error(`no audio track in ${file}`);
    if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim().split('\n').slice(-3).join(' ')}`);
    return String(r.stderr);
  };
  const lnLog = run(args.loudnorm);
  // Digital silence: loudnorm prints "-inf" for every value.
  if (/"input_i"\s*:\s*"-inf"/.test(lnLog)) return { silent: true };
  const ln = parseLoudnorm(lnLog);
  const scanLog = run(args.scan);
  const duration = parseDuration(scanLog);
  const dropouts = parseSilences(scanLog, undefined, 'dropouts')
    .filter((s) => s.start >= DROPOUT.padSec && s.duration >= DROPOUT.minSec && s.duration <= DROPOUT.maxSec)
    .map((s) => ({ start: roundMs(s.start - DROPOUT.padSec), end: roundMs(s.end - DROPOUT.padSec), duration: roundMs(s.duration) }));
  return {
    duration,
    i: ln.i,
    tp: ln.tp,
    lra: ln.lra,
    window: loudestWindow(scanLog),
    short: Number.isFinite(duration) && duration < SHORT_TERM_SEC,
    silences: parseSilences(scanLog, duration, 'mix'),
    dropouts,
    samplePeak: parseSamplePeak(scanLog),
    // the momentary loudness every 100 ms, from the same scan: yt export check reads the steps between beats from it
    frames: parseEbur128(scanLog),
  };
}

/** Each check as { name, level: ok|warn|fail, text, ...data }. The numbers come from measureMix. */
export function judgeMix(m, a, mc) {
  if (m.silent) return [{ name: 'sound', level: 'fail', text: 'no sound in this file' }];
  const checks = [];
  const delta = round1(m.i - a.targetLufs);
  const lufsOk = Math.abs(m.i - a.targetLufs) <= a.toleranceLu + 1e-9;
  checks.push({
    name: 'integrated', level: lufsOk ? 'ok' : 'fail', value: round1(m.i), target: a.targetLufs, tolerance: a.toleranceLu,
    text: `integrated  ${m.i.toFixed(1)} LUFS  (target ${a.targetLufs} +/- ${a.toleranceLu}${lufsOk ? '' : `, off by ${delta > 0 ? '+' : ''}${delta} LU`})`,
  });
  const peakOk = m.tp <= a.peakDbtp;
  checks.push({
    name: 'truePeak', level: peakOk ? 'ok' : 'fail', value: round1(m.tp), ceiling: a.peakDbtp,
    text: `true peak   ${m.tp.toFixed(1)} dBTP  (ceiling ${a.peakDbtp}${peakOk ? '' : ', over'})`,
  });
  const lraOk = m.lra <= a.lra;
  checks.push({
    name: 'range', level: lraOk ? 'ok' : 'warn', value: round1(m.lra), max: a.lra,
    text: `range       ${m.lra.toFixed(1)} LU  (up to ${a.lra}${lraOk ? '' : ', wide: quiet parts may be lost on phones'})`,
  });
  const w = m.window;
  if (w) {
    const jump = round1(w.s - m.i);
    const bad = w.s - m.i > mc.maxJumpLu;
    checks.push({
      name: 'loudest3s', level: bad ? 'warn' : 'ok', value: round1(w.s), jumpLu: jump, max: mc.maxJumpLu, start: round1(w.start), end: round1(w.end),
      text: `loudest 3 s ${w.s.toFixed(1)} LUFS at ${fmtTimeline(w.start)}-${fmtTimeline(w.end)}  (${jump > 0 ? '+' : ''}${jump} LU over the whole, limit ${mc.maxJumpLu}${bad ? `: a jump the viewer will notice at ${fmtTimeline(w.start)}` : ''})`,
    });
  } else if (m.short) {
    checks.push({ name: 'loudest3s', level: 'warn', value: null, text: 'loudest 3 s too short for the 3 s check' });
  } else {
    checks.push({ name: 'loudest3s', level: 'warn', value: null, text: 'loudest 3 s no window found' });
  }
  const long = m.silences.filter((s) => s.duration > mc.silenceSec);
  checks.push({
    name: 'silence', level: long.length ? 'warn' : 'ok', silences: long.map((s) => ({ start: round1(s.start), end: round1(s.end), duration: round1(s.duration) })),
    text: long.length
      ? `silence     ${long.length} over ${mc.silenceSec} s: ${long.map((s) => `${fmtTimeline(s.start)}-${fmtTimeline(s.end)} (${s.duration.toFixed(1)} s)`).join(', ')}`
      : `silence     none over ${mc.silenceSec} s`,
  });
  const dropouts = m.dropouts ?? [];
  checks.push({
    name: 'dropouts', level: dropouts.length ? 'warn' : 'ok', dropouts,
    text: dropouts.length
      ? `dropouts    ${dropouts.length} at ${dropouts.map((s) => `${fmtTimeline(s.start)} (${Math.round(s.duration * 1000)} ms)`).join(', ')}`
      : 'dropouts    none',
  });
  const clipped = m.samplePeak !== null && m.samplePeak >= -0.001;
  checks.push({
    name: 'clipping', level: clipped ? 'fail' : 'ok', samplePeak: m.samplePeak === null ? null : round1(m.samplePeak),
    text: `clipping    ${clipped ? 'a sample reaches 0 dBFS' : `highest sample ${m.samplePeak === null ? 'unknown' : `${m.samplePeak.toFixed(1)} dBFS`}`}`,
  });
  return checks;
}

/** The condition of the Epidemic Sound subscription licence, as the checks print it. */
export const SUBSCRIPTION_WARNING = 'uses Epidemic Sound subscription music; publish only while the subscription is active and the channel is safelisted';

/** The note when the music index can't be loaded: why (no index, or the read error), then what to run. */
export const musicIndexNote = (why) => `${why}, so subscription music could not be checked; run yt audio music index`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d ?? ''));

/**
 * The music library tracks the cut's music cues use whose licence is a subscription, in cue order, each once. A cue's media
 * file is matched to an index entry by its ready file name (ready names carry the track id, so they are unique). Music from
 * anywhere else has no entry and is not counted. entries: the music index's entries.
 */
export function subscriptionTracks(cut, entries) {
  const byName = new Map((entries ?? []).filter((e) => e?.ready).map((e) => [path.basename(e.ready), e]));
  const out = [];
  for (const c of Array.isArray(cut?.music) ? cut.music : []) {
    const file = cut.media?.[c?.src];
    const e = typeof file === 'string' ? byName.get(path.basename(file)) : null;
    if (e && isSubscription(e) && !out.includes(e)) out.push(e);
  }
  return out;
}

/** The folders where subscription music lives, absolute: the music library, and the sound library's Epidemic downloads. */
export const musicRoots = (config) => [musicLibrary(config), path.join(sfxLibrary(config), 'inbox', 'epidemic')];

/**
 * The cut's music cue files that sit under one of `roots` but that the music index does not name (by ready file name), in
 * cue order, each once, as absolute paths. A stale index, or an old epidemic-music file from the sound library used as
 * music, lands here. base: the folder a relative media path is read from.
 */
export function unindexedMusic(cut, entries, roots = [], base = process.cwd()) {
  if (!roots.length) return [];
  const named = new Set((entries ?? []).filter((e) => e?.ready).map((e) => path.basename(e.ready)));
  const under = (file) => roots.some((r) => file.startsWith(path.resolve(r) + path.sep));
  const out = [];
  for (const c of Array.isArray(cut?.music) ? cut.music : []) {
    const raw = cut.media?.[c?.src];
    if (typeof raw !== 'string' || !raw) continue;
    const file = path.resolve(base, expandHome(raw));
    if (under(file) && !named.has(path.basename(file)) && !out.includes(file)) out.push(file);
  }
  return out;
}

/**
 * The publishing notes for subscription music, shared by yt audio mixcheck and yt packaging check. cut: the raw cut list;
 * entries: the music index's entries; today and until: dates as YYYY-MM-DD (or a Date for today); until is
 * audio.music.subscriptionUntil, or null; roots and base: as for unindexedMusic (no roots: only indexed tracks count).
 * Returns { notes, problems }: with subscription music, one note naming each track and its Epidemic id, one naming the
 * files the index does not name, and the condition; a problem only when until is set and today is after it. No such
 * music: both empty.
 */
export function musicNotes({ cut, entries, today, until = null, roots = [], base }) {
  const tracks = subscriptionTracks(cut, entries);
  const unindexed = unindexedMusic(cut, entries, roots, base);
  if (!tracks.length && !unindexed.length) return { notes: [], problems: [] };
  const named = tracks.map((e) => `${e.title} (epidemic id ${e.epidemicId ?? 'unknown, run yt audio music add with the id'})`).join(', ');
  const notes = [
    ...(tracks.length ? [`subscription music: ${named}`] : []),
    ...(unindexed.length ? [`music not in the music index, counted as subscription music: ${unindexed.map((f) => path.basename(f)).join(', ')} (run yt audio music index, or add the track)`] : []),
    `this video ${SUBSCRIPTION_WARNING}`,
  ];
  const day = dayOf(today);
  const problems = until && DATE.test(String(until)) && DATE.test(day) && day > until
    ? [`the Epidemic Sound subscription ran until ${until} (audio.music.subscriptionUntil), and this video uses subscription music: renew it and set the new date, or swap the music, before publishing`]
    : [];
  return { notes, problems };
}

/**
 * mixcheck's music lines for the cut: { name: 'music' } with the cue count, the cues under the voice, the subscription
 * tracks and the files the index does not name (unindexedMusic), and { name: 'licence' } with the condition (a warn), or a fail once the subscription date has passed. No music: none.
 */
export function musicChecks({ cut, entries, today, until = null, roots = [], base }) {
  const cues = Array.isArray(cut?.music) ? cut.music : [];
  if (!cues.length) return [];
  const under = cues.filter((c) => c?.underVoice === true).length;
  const tracks = subscriptionTracks(cut, entries);
  const unindexed = unindexedMusic(cut, entries, roots, base);
  const { problems } = musicNotes({ cut, entries, today, until, roots, base });
  const named = tracks.map((e) => `${e.title} (epidemic id ${e.epidemicId ?? 'unknown'})`).join(', ');
  const checks = [{
    name: 'music', level: 'ok', cues: cues.length, underVoice: under, subscription: tracks.map((e) => ({ title: e.title, epidemicId: e.epidemicId ?? null })), unindexed,
    text: `music       ${cues.length} cue${cues.length === 1 ? '' : 's'}, ${under} under the voice${tracks.length ? `; subscription: ${named}` : ''}${unindexed.length ? `; not in the music index: ${unindexed.map((f) => path.basename(f)).join(', ')}` : ''}`,
  }];
  if (tracks.length || unindexed.length) {
    checks.push(problems.length
      ? { name: 'licence', level: 'fail', text: `licence     ${problems[0]}` }
      : { name: 'licence', level: 'warn', text: `licence     ${SUBSCRIPTION_WARNING}` });
  }
  return checks;
}
