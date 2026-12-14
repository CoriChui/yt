// yt audio sfx studio [cut.json] [--port N]   a local page to hear the cut's sound cues and music over the preview and swap them
//
// Plays the cut's preview with the library cues and the music left out (made from the cached parts,
// <output>/preview/<cut>-nocues-nomusic.mp4) and plays each cue and each music cue itself in the page, so a swap is heard at
// once. Sound alternatives come from the local licensed library (config audio.sfx.library, its index.json), music from the
// music library (audio.music.library), with the spots and candidates of <output>/audio/music-proposal.json first. Every change
// is saved at once: sound to <output>/audio/sfx-picks.json (yt audio sfx apply), music to <output>/audio/music-picks.json
// (yt audio music apply). Both show the changes by timeline time and write them on --write. cut.json is never written here,
// and nothing here picks a track: only the owner's clicks change the picks.
//
// Listens on 127.0.0.1 only, under a random token path, and stops after audio.sfx.studio.idleMinutes with no request.
// Sounds and tracks are asked for by library id or by a name the cut uses (a cue-folder file, a media key of its music),
// never by path. It refuses to start while OBS records (it makes the preview copy and measures levels with ffmpeg), and
// Check Downloads refuses while recording too.
//
// The proposal (written by /yt:music) is read as { spots: [{ from, to, mood, underVoice, ask, candidates: [{ id, in }] }] }:
// beats 1-based and inclusive, candidates by music index id with a suggested in-point in seconds. Nothing in it is a pick.
//
// The sound plan (written by /yt:sfx) is read from <output>/audio/sfx-proposal.json as { cues: [{ at, beat, moment, role,
// candidates: [{ id }] }], stamp }: at in timeline seconds, moment the story moment the cue would mark, candidates by sound index id.
// Each shows on the sound lane as a dashed mark until a cue is made from it. Nothing in it is a pick. stamp is the cut's stamp
// when the plan was made; another stamp (a retime since) or none gets one log line, since the times may be old.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { expandHome } from '../core/lib/project.mjs';
import { withList } from '../core/lib/short.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { preview } from '../roughcut/preview.mjs';
import { findPreview, serveFile } from '../roughcut/review.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { fileSeconds, readMusic } from '../roughcut/lib/music.mjs';
import { loadMusicIndex, musicLibrary, musicSettings, rankMusic } from './lib/music-library.mjs';
import { MUSIC_PICKS_VERSION, diffMusic, musicPicksPath, normMusicCue, readMusicPicks, seedMusicPicks, writeMusicPicks } from './lib/music-picks.mjs';
import { draftSpeechLine, musicSpeech } from './lib/speech.mjs';
import { cutStampOf } from '../roughcut/lib/stamp.mjs';
import { fmtTimeline, parseTime, previewSpans, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { voiceFile } from '../roughcut/lib/voice-mix.mjs';
import { cueCeilingDb, peakDb, sfxDir, sfxLibrary, sfxSettings, sfxSources, voicePeakFor } from './lib/sfx.mjs';
import { fileDownloads, freesoundSearchUrl } from './lib/sfx-inbox.mjs';
import { entryNames, isSubscription, loadIndex, normKind, rankAlternatives, readHouse, starHouse, wordsOf } from './lib/sfx-library.mjs';
import { PICKS_VERSION, diffPicks, matchCues, picksPath, readPicks, writePicks } from './lib/sfx-picks.mjs';
import { SOUND_TYPES, json, notFound, readBody, send, startTokenServer } from './lib/sfx-server.mjs';
import { studioPage } from './lib/sfx-studio-page.mjs';
import { RECORDING, parseSources, reindex } from './sfx.mjs';
import { budgetSettings, planStampNote } from './lib/sfx-budget.mjs';

const GAIN = -6;
const round3 = (x) => Math.round(x * 1000) / 1000;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Each beat's place on the timeline and in the preview: [{ tlStart, pStart, tlLen, pLen, ownSound?, peak?, shows? }] (the preview's spans, lib/timeline.mjs previewSpans; the tags are the ones the dynamic music follows). */
export function studioBeats(cut) {
  const starts = timelineStarts(cut);
  const spans = previewSpans(cut);
  return cut.beats.map((b, i) => ({ tlStart: starts[i].start, pStart: spans[i].start, tlLen: starts[i].end - starts[i].start, pLen: spans[i].len, ...(b.ownSound ? { ownSound: true } : {}), ...(b.peak ? { peak: b.peak } : {}), ...(b.shows ? { shows: b.shows } : {}) }));
}

/** The cut's cues as proposed cues: `at` in seconds, gain and pitch filled in, each with its base index. */
function seedProposed(base) {
  if (!Array.isArray(base)) throw new Error('sfx in the cut list must be a list of cues');
  return base.map((c, i) => {
    if (!c || typeof c !== 'object' || typeof c.file !== 'string') throw new Error(`sfx cue ${i + 1} has no file; fix it in cut.json first`);
    let at;
    try {
      at = parseTime(c.at, 'at');
    } catch (e) {
      throw new Error(`sfx cue ${i + 1}: ${e.message}; fix it in cut.json first`);
    }
    const cue = { at, gain: typeof c.gain === 'number' ? c.gain : GAIN, pitch: typeof c.pitch === 'number' ? c.pitch : 0, file: c.file };
    if (c.meme !== undefined) cue.meme = c.meme;
    if (c.sonification !== undefined) cue.sonification = c.sonification;
    for (const k of ['moment', 'role', 'qa']) if (c[k] !== undefined) cue[k] = c[k];
    cue.base = i;
    return cue;
  });
}

/**
 * True when the cut's cues are what these picks proposed: apply --write ran (it keeps the order and the times). The cut's cues
 * must differ from the picks' base (apply wrote something), and a library pick must have changed the file at its cue: a swap
 * keeps the time and the levels, so those alone cannot tell an applied swap from one still waiting.
 */
function wasApplied(picks, sfx) {
  const p = picks?.proposed;
  if (!Array.isArray(p) || !Array.isArray(sfx) || p.length !== sfx.length) return false;
  if (isDeepStrictEqual(picks.base ?? [], sfx)) return false;
  const { match } = matchCues(picks.base, p, picks.version);
  return p.every((c, i) => {
    const s = sfx[i];
    let at;
    try {
      at = parseTime(s?.at, 'at');
    } catch {
      return false;
    }
    if (c?.id !== undefined && match[i] && match[i].file === s.file) return false;
    return Math.abs(at - c.at) <= 0.0005 && (s.gain ?? GAIN) === (c.gain ?? GAIN) && (s.pitch ?? 0) === (c.pitch ?? 0) && s.meme === c.meme && s.sonification === c.sonification && (c.file === undefined || c.file === s.file);
  });
}

/** Picks kept from a file with no version, as version 2: each proposed cue tied by `base` to the cut cue it was matched to. */
function upgradePicks(picks) {
  const { refs } = matchCues(picks.base, picks.proposed, picks.version);
  const proposed = picks.proposed.map((c, i) => {
    if (!c || typeof c !== 'object') return c;
    const { base: _drop, ...rest } = c;
    return refs[i] === null ? rest : { ...rest, base: refs[i] };
  });
  return { ...picks, version: PICKS_VERSION, proposed };
}

const pad2 = (n) => String(n).padStart(2, '0');

/** A free name for picks moved aside: <stem>.old-<YYYYMMDD-HHMMSS>.json in local time, then -2, -3 ... when taken. */
export function oldPicksName(dir, now = new Date(), stem = 'sfx-picks') {
  const at = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
  let name = path.join(dir, `${stem}.old-${at}.json`);
  for (let n = 2; fs.existsSync(name); n++) name = path.join(dir, `${stem}.old-${at}-${n}.json`);
  return name;
}

/** A media path from cut.json as a file: ~ expanded, a relative path read against the cut's own folder. */
const mediaFile = (cutAbs, p) => path.resolve(path.dirname(cutAbs), expandHome(p));

/**
 * True when the cut's music is what these music picks proposed: apply --write ran. Same count and order, each cue the same in
 * every field, and its track the same: the same media key, or (a library pick) a media key that points at that track's ready file.
 */
function musicWasApplied(picks, raw, readyOf, cutAbs) {
  const p = picks?.proposed;
  const music = raw.music;
  if (!Array.isArray(p) || !Array.isArray(music) || p.length !== music.length) return false;
  if (isDeepStrictEqual(picks.base ?? [], music)) return false;
  return p.every((c, i) => {
    const m = music[i];
    if (!c || !m || typeof m.src !== 'string') return false;
    const a = normMusicCue({ ...c, src: m.src });
    const b = normMusicCue(m);
    if (!isDeepStrictEqual({ ...a, in: Math.round(a.in * 1000), fadeIn: Math.round(a.fadeIn * 1000), fadeOut: Math.round(a.fadeOut * 1000) }, { ...b, in: Math.round(b.in * 1000), fadeIn: Math.round(b.fadeIn * 1000), fadeOut: Math.round(b.fadeOut * 1000) })) return false;
    if (c.id !== undefined) {
      const ready = readyOf(c.id);
      return ready !== null && typeof raw.media?.[m.src] === 'string' && mediaFile(cutAbs, raw.media[m.src]) === ready;
    }
    return c.src === m.src;
  });
}

/**
 * The music picks the studio opens with: a file for this cut and stamp whose base is the cut's music now and whose media keys
 * still point where they did. Otherwise seeded fresh from the cut. Old picks that still hold changes not applied, or that
 * cannot be read, are first moved to a music-picks.old-<time>.json file, with one line, as the sound picks are.
 */
function openMusicPicks({ config, cutAbs, stamp, raw, readyOf, log, now = new Date(), beatCount }) {
  const file = musicPicksPath(config);
  let had = null;
  let why = null;
  try {
    had = readMusicPicks(config);
  } catch {
    why = 'could not be read';
  }
  const base = raw.music ?? [];
  const sameMedia = (m) => Object.entries(m ?? {}).every(([k, v]) => raw.media?.[k] === v);
  if (had && had.cut === cutAbs && had.stamp === stamp && isDeepStrictEqual(had.base ?? [], base) && sameMedia(had.baseMedia) && Array.isArray(had.proposed)) return had;
  if (had && !why && !musicWasApplied(had, raw, readyOf, cutAbs)) {
    let open = 0;
    try {
      open = diffMusic(had.base ?? [], had.proposed ?? []).length;
    } catch {
      open = 1;
    }
    if (open) {
      if (had.cut !== cutAbs) why = `were made for another cut (${had.cut})`;
      else if (had.stamp !== stamp) why = 'were made for an earlier version of this cut';
      else why = 'were made before the music in cut.json was changed by hand';
    }
  }
  if (why) {
    const old = oldPicksName(path.dirname(file), now, 'music-picks');
    fs.renameSync(file, old);
    log(`yt audio sfx studio: the saved music picks ${why}; moved them to ${old} and started fresh from cut.json`);
  }
  const picks = seedMusicPicks(raw, { cut: cutAbs, stamp, now, beatCount });
  writeMusicPicks(config, picks);
  return picks;
}

/**
 * The spots of <output>/audio/music-proposal.json, each { n (its place in the file), from, to, mood, ask, underVoice, candidates:
 * [{ id, in }] }, keeping only spots whose beats are in the cut and candidates that are in the music index. No file: none.
 */
function readProposal(config, beatCount, entries, log) {
  const file = path.join(config.paths.output, 'audio', 'music-proposal.json');
  if (!fs.existsSync(file)) return [];
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    log(`yt audio sfx studio: the music proposal ${file} could not be read (${e.message}); no spots shown`);
    return [];
  }
  const beat = (v) => Number.isInteger(v) && v >= 1 && v <= beatCount;
  const out = [];
  (Array.isArray(raw?.spots) ? raw.spots : []).forEach((s, n) => {
    if (!s || !beat(s.from)) return;
    const to = beat(s.to) && s.to >= s.from ? s.to : s.from;
    const candidates = (Array.isArray(s.candidates) ? s.candidates : [])
      .map((c) => (typeof c === 'string' ? { id: c } : c))
      .filter((c) => c && typeof c.id === 'string' && entries.has(c.id))
      .map((c) => ({ id: c.id, in: typeof c.in === 'number' && Number.isFinite(c.in) && c.in >= 0 ? c.in : null }));
    out.push({ n, from: s.from, to, mood: typeof s.mood === 'string' ? s.mood : null, ask: typeof s.ask === 'string' ? s.ask : null, underVoice: s.underVoice === true, candidates });
  });
  return out;
}

/**
 * The cues of <output>/audio/sfx-proposal.json (the sound plan), each { n (its place in the file), at, beat, moment, role,
 * candidates: [id] }, keeping only cues inside the cut that say their moment, and candidates that are in the sound index. No
 * file: none. A cue left out is counted in one log line.
 */
function readSfxProposal(config, total, entries, log, stamp = null) {
  const file = path.join(config.paths.output, 'audio', 'sfx-proposal.json');
  if (!fs.existsSync(file)) return [];
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    log(`yt audio sfx studio: the sound plan ${file} could not be read (${e.message}); no proposed cues shown`);
    return [];
  }
  const stale = stamp === null ? null : planStampNote(raw?.stamp, stamp);
  if (stale) log(`yt audio sfx studio: ${stale}`);
  const out = [];
  let left = 0;
  (Array.isArray(raw?.cues) ? raw.cues : []).forEach((c, n) => {
    const moment = typeof c?.moment === 'string' ? c.moment.trim().slice(0, 120) : '';
    if (typeof c?.at !== 'number' || !Number.isFinite(c.at) || c.at < 0 || c.at > total || !moment) {
      left++;
      return;
    }
    const candidates = (Array.isArray(c.candidates) ? c.candidates : []).map((x) => (typeof x === 'string' ? x : x?.id)).filter((id) => typeof id === 'string' && entries.has(id));
    out.push({ n, at: round3(c.at), beat: Number.isInteger(c.beat) ? c.beat : null, moment, role: typeof c.role === 'string' && c.role ? c.role.slice(0, 40) : null, candidates });
  });
  if (left) log(`yt audio sfx studio: ${left} proposed ${left === 1 ? 'cue' : 'cues'} left out of ${file}: outside the cut or with no moment`);
  return out;
}

/** A cue's own words from the page: moment (trimmed, at most 120 characters), role, a waiver in the beat's qa shape, the proposal it came from. */
function cueWords(c, proposalCount) {
  const out = {};
  if (typeof c.moment === 'string' && c.moment.trim()) out.moment = c.moment.trim().slice(0, 120);
  if (typeof c.role === 'string' && c.role.trim()) out.role = c.role.trim().slice(0, 40);
  if (c.qa && typeof c.qa === 'object' && !Array.isArray(c.qa) && Array.isArray(c.qa.allow)) {
    const allow = c.qa.allow.filter((a) => typeof a === 'string').slice(0, 10).map((a) => a.slice(0, 40));
    if (allow.length) out.qa = { allow, ...(typeof c.qa.why === 'string' ? { why: c.qa.why.slice(0, 300) } : {}) };
  }
  if (Number.isInteger(c.proposal) && c.proposal >= 0 && c.proposal < proposalCount) out.proposal = c.proposal;
  return out;
}

/**
 * The proposed cues after the cut changed under them. A cue on a beat that kept its start stays as it is. A cue on a beat that
 * moved goes with the beat (same offset into it) and gets a line to confirm. With no record of where the beats were (picks
 * from before beatStarts) or with fewer beats now, a cue is kept as it is and the line says its time is unconfirmed.
 * Returns { proposed, notes }. Nothing is dropped.
 */
export function carryPicks(had, beatStarts) {
  const old = Array.isArray(had.beatStarts) ? had.beatStarts : null;
  const notes = [];
  const proposed = (had.proposed ?? []).map((c) => {
    const where = `the pick at ${fmtTimeline(c.at)}`;
    if (!old || !beatStarts) {
      notes.push(`${where} was kept as it is; the cut changed and its time is not confirmed, check it on the timeline`);
      return c;
    }
    let i = old.length - 1;
    while (i > 0 && old[i] > c.at + 1e-9) i--;
    if (i < 0 || i >= beatStarts.length) {
      notes.push(`${where} was kept as it is; its beat is gone from the cut, check it`);
      return c;
    }
    const shift = beatStarts[i] - old[i];
    if (Math.abs(shift) < 0.0005) return c;
    const at = round3(c.at + shift);
    notes.push(`${where} moved to ${fmtTimeline(at)} with beat ${i + 1}, which moved by ${shift > 0 ? '+' : ''}${round3(shift)} s; confirm it`);
    return { ...c, at };
  });
  return { proposed, notes };
}

/**
 * The picks the studio opens with. Kept: a file for this cut and stamp whose base is the cut's cues now (one with no version is
 * written back as version 2 first). Otherwise seeded fresh
 * from the cut. Old picks that still hold changes not applied (apply --write has not put them in the cut), or that cannot
 * be read, are first moved to a new oldPicksName file, with one line: the owner's picks are never dropped or overwritten.
 */
function openPicks({ config, cutAbs, stamp, raw, entryOf, log, now = new Date(), beatStarts = null }) {
  const file = picksPath(config);
  let had = null;
  let why = null;
  try {
    had = readPicks(config);
  } catch (e) {
    why = 'could not be read';
  }
  const base = raw.sfx ?? [];
  if (had && had.cut === cutAbs && had.stamp === stamp && isDeepStrictEqual(had.base ?? [], base) && Array.isArray(had.proposed)) {
    const keep = had.version >= PICKS_VERSION ? had : upgradePicks(had);
    const out = beatStarts && !isDeepStrictEqual(keep.beatStarts, beatStarts) ? { ...keep, beatStarts } : keep;
    if (out !== had) writePicks(config, out);
    return out;
  }
  // the cut changed (a voice edit, a retime) but its sound cues did not: the owner's picks stay, shifted with their beat
  if (had && !why && had.cut === cutAbs && had.stamp !== stamp && isDeepStrictEqual(had.base ?? [], base) && Array.isArray(had.proposed) && !wasApplied(had, base)) {
    const carried = carryPicks(had, beatStarts);
    for (const l of carried.notes) log(`yt audio sfx studio: ${l}`);
    const picks = { ...had, version: PICKS_VERSION, stamp, proposed: carried.proposed, ...(beatStarts ? { beatStarts } : {}), updated: now.toISOString() };
    writePicks(config, picks);
    return picks;
  }
  // picks that apply --write already put in the cut, or that change nothing, are not worth keeping
  if (had && !why && !wasApplied(had, base)) {
    let open = 0;
    try {
      open = diffPicks(had.base ?? [], had.proposed ?? [], { entryOf, version: had.version }).length;
    } catch {
      open = 1;
    }
    if (open) {
      if (had.cut !== cutAbs) why = `were made for another cut (${had.cut})`;
      else if (had.stamp !== stamp) why = 'were made for an earlier version of this cut';
      else why = 'were made before the sound cues in cut.json were changed by hand';
    }
  }
  if (why) {
    const old = oldPicksName(path.dirname(file), now);
    fs.renameSync(file, old);
    log(`yt audio sfx studio: the saved picks ${why}; moved them to ${old} and started fresh from cut.json`);
  }
  const picks = { version: PICKS_VERSION, cut: cutAbs, stamp, base, proposed: seedProposed(base), ...(beatStarts ? { beatStarts } : {}), updated: now.toISOString() };
  writePicks(config, picks);
  return picks;
}

/**
 * The copy of the cut's preview with no library cues and no music, in the flavour of the stamped preview found, made from the
 * parts yt build cached. Refuses (run yt build first) when the preview is missing or stale, or when a beat's part would have to
 * be rendered again: the studio never re-renders the picture. preview() gets the cut with only its meme cues, so a library cue
 * file missing from the cue folder does not stop it (the cut stamp does not count sfx). makePreview: preview() (tests give a fake).
 */
function cueFreePreview({ root, config, cutAbs, raw, recording, log, makePreview = preview }) {
  let found;
  try {
    found = findPreview({ root, config, file: cutAbs, raw });
  } catch (e) {
    throw new Error(`${e.message} first`);
  }
  if (!found) throw new Error('there is no preview of this cut yet: run yt build first');
  const out = path.join(config.paths.output, 'preview', `${path.basename(cutAbs, '.json')}-nocues-nomusic.mp4`);
  const parts = path.join(config.paths.output, 'preview', 'parts');
  const memesOnly = { ...raw, sfx: (raw.sfx ?? []).filter((c) => c?.meme !== undefined || c?.sonification !== undefined) };
  log('Making the preview without library cues or music...');
  const run = (args) => {
    // a beat's part is <parts>/<16 hex>.mov; being asked for one means the cache yt build left is gone or old
    const dest = args.at(-1);
    if (path.dirname(dest) === parts && /^[0-9a-f]{16}\.mov$/.test(path.basename(dest))) throw new Error("the preview's cached parts are missing or old: run yt build first");
    const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (r.error) throw new Error(`ffmpeg not found: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`ffmpeg failed: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  };
  makePreview({ root, config, file: cutAbs, raw: memesOnly }, { out, useFocus: found.endsWith('-focus.mp4'), libraryCues: false, musicBed: false, recording, run });
  return out;
}

/**
 * Starts the studio. Resolves { url, port, token, idleMinutes, picksFile, closed, close }. closed resolves when the server stops
 * (idle or close). opts: cutFile (absolute, as readCutFile gives it), port (0 = any), idleMinutes, previewFile (tests give a ready
 * one; a run makes the copy with no library cues and no music), makePreview (preview(), or a fake), recording, readPage (for
 * Check Downloads), log.
 */
export async function startStudio(ctx, opts = {}) {
  const { root, config } = ctx;
  const s = sfxSettings(config);
  const { cutFile, previewFile = null, recording = () => isRecording(config, root), readPage, log = (l) => console.log(l) } = opts;
  const port = opts.port ?? s.studio.port;
  const idleMinutes = opts.idleMinutes ?? s.studio.idleMinutes;
  if (recording()) throw new Error(RECORDING);
  const lib = sfxLibrary(config);
  const dir = sfxDir(config);
  let index = loadIndex(lib);
  if (!index) throw new Error('no index yet: run yt audio sfx index first');

  const cutAbs = path.resolve(cutFile);
  // a Short's music picks live in its own output folder (yt audio music apply reads them there), never the long video's
  const musicConfig = withList(ctx, cutAbs).config;
  const raw = JSON.parse(fs.readFileSync(cutAbs, 'utf8'));
  // the cue list and the music are not checked here (a file may be missing; the studio is where it gets replaced); the beats are
  const cut = readCut({ ...raw, sfx: undefined, music: undefined }, { config });
  const beats = studioBeats(cut);
  const total = beats.length ? beats[beats.length - 1].tlStart + beats[beats.length - 1].tlLen : 0;
  const stamp = cutStampOf({ raw, file: cutAbs, root });
  const base = raw.sfx ?? [];
  seedProposed(base); // a broken time refuses before anything is made

  const video = previewFile ?? cueFreePreview({ root, config, cutAbs, raw, recording, log, makePreview: opts.makePreview });

  // the library: entries by id, and each take's number among the takes of its file
  let entries;
  let names;
  const loadEntries = () => {
    entries = new Map(index.entries.map((e) => [e.id, e]));
    names = entryNames(index.entries);
  };
  loadEntries();
  const entryOf = (id) => entries.get(id) ?? null;

  // levels, measured once: the voice, and each cue-folder sound the cut uses
  const vf = voiceFile({ root, config });
  const { peak: voicePeak, assumed: voiceAssumed } = voicePeakFor(vf, config);
  if (vf && voiceAssumed) log(`yt audio sfx studio: the voice file ${vf} is missing, so cues are held under a voice at its usual peak of ${voicePeak.toFixed(1)} dB`);
  const ceilingDb = cueCeilingDb(voicePeak, s.maxBelowVoiceDb);
  const srcFile = sfxSources(config);
  const sourceLines = fs.existsSync(srcFile) ? parseSources(fs.readFileSync(srcFile, 'utf8')) : [];
  const cueFiles = new Map();
  for (const c of base) {
    if (c?.meme !== undefined || c?.sonification !== undefined || typeof c?.file !== 'string' || c.file !== path.basename(c.file) || cueFiles.has(c.file)) continue;
    const abs = path.join(dir, c.file);
    const licence = sourceLines.find((l) => l.file === c.file)?.licence ?? 'no SOURCES line';
    cueFiles.set(c.file, fs.existsSync(abs) ? { abs, peakDb: peakDb(abs), durSec: fileSeconds(abs), licence } : { abs: null, peakDb: null, durSec: null, licence, missing: true });
  }

  const altOf = (e, house) => ({ id: e.id, name: names.get(e.id), source: e.source, licence: e.licence, durSec: e.durSec, peakDb: e.peakDb, region: e.region ?? null, house: house.includes(e.id) });
  const soundOf = (c) => {
    if (c.sonification !== undefined) return { name: c.file, source: 'sonification', licence: '', durSec: null, peakDb: null, region: null, src: null };
    if (c.meme !== undefined) return { name: c.file, source: 'meme', licence: '', durSec: null, peakDb: null, region: null, src: null };
    if (c.id !== undefined) {
      const e = entries.get(c.id);
      if (!e) return { name: c.id, source: '', licence: '', durSec: null, peakDb: null, region: null, src: null, missing: true };
      return { name: names.get(e.id), source: e.source, licence: e.licence, durSec: e.durSec, peakDb: e.peakDb, region: e.region ?? null, src: `sound/${encodeURIComponent(e.id)}` };
    }
    const f = cueFiles.get(c.file);
    return { name: c.file, source: 'cue folder', licence: f?.licence ?? '', durSec: f?.durSec ?? null, peakDb: f?.peakDb ?? null, region: null, src: f && !f.missing ? `cue/${encodeURIComponent(c.file)}` : null, ...(f?.missing || !f ? { missing: true } : {}) };
  };

  let picks = openPicks({ config, cutAbs, stamp, raw, entryOf, log, beatStarts: beats.map((b) => round3(b.tlStart)) });
  // the sound plan's proposed cues (/yt:sfx); a proposal index is kept on a cue made from one, so its dashed mark goes
  const proposal = readSfxProposal(config, total, entries, log, stamp);
  const proposalSize = proposal.reduce((m, p) => Math.max(m, p.n + 1), 0);
  const budget = budgetSettings(config);
  const changes = () => diffPicks(picks.base ?? [], picks.proposed, { entryOf, version: picks.version }).length;
  const memeSeeds = new Map(seedProposed(base).filter((c) => c.meme !== undefined || c.sonification !== undefined).map((c) => [c.base, c]));

  /** The page's proposed list, checked and clamped; meme cues come back exactly as the cut has them. Throws a plain message. */
  const cleanProposed = (list) => {
    if (!Array.isArray(list)) throw new Error('proposed must be a list of cues');
    if (list.length > 5000) throw new Error('too many cues');
    const used = new Set();
    const out = [];
    list.forEach((c, i) => {
      const where = `cue ${i + 1}`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`${where} must be an object`);
      if (c.meme !== undefined || c.sonification !== undefined) {
        const seed = memeSeeds.get(c.base);
        if (seed && !used.has(c.base)) {
          used.add(c.base);
          out.push({ ...seed });
        }
        return;
      }
      if (typeof c.at !== 'number' || !Number.isFinite(c.at)) throw new Error(`${where} needs a time in seconds`);
      const num = (v, d, lo, hi) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : d);
      const cue = { at: round3(clamp(c.at, 0, total)), gain: num(c.gain, GAIN, -60, 0), pitch: num(c.pitch, 0, -12, 12) };
      if ((c.id === undefined) === (c.file === undefined)) throw new Error(`${where} needs a library sound or a cue-folder sound`);
      if (c.id !== undefined) {
        if (typeof c.id !== 'string' || !entries.has(c.id)) throw new Error(`${where}: there is no sound ${String(c.id).slice(0, 40)} in the library`);
        cue.id = c.id;
      } else if (typeof c.file === 'string' && cueFiles.has(c.file)) cue.file = c.file;
      else throw new Error(`${where}: ${String(c.file).slice(0, 80)} is not a cue-folder sound this cut uses`);
      Object.assign(cue, cueWords(c, proposalSize));
      if (Number.isInteger(c.base) && c.base >= 0 && c.base < base.length && !used.has(c.base) && base[c.base]?.meme === undefined && base[c.base]?.sonification === undefined) {
        used.add(c.base);
        cue.base = c.base;
      }
      out.push(cue);
    });
    for (const [bi, seed] of memeSeeds) if (!used.has(bi)) out.push({ ...seed });
    return out;
  };

  const page = () =>
    studioPage({
      title: 'Sound studio',
      cutName: cut.name ?? path.basename(cutAbs),
      beats,
      total,
      cues: picks.proposed.map((c) => ({ ...c, sound: soundOf(c) })),
      // each cut cue with its own sound, so the page can go back to it after a swap
      base: seedProposed(base).map(({ at, gain, pitch, file, meme }) => ({ at, gain, pitch, file, meme, sound: meme === undefined ? soundOf({ file }) : null })),
      changes: changes(),
      voicePeak,
      ceilingDb,
      voiceAssumed,
      tailMs: s.tailMs,
      frameSec: 1 / cut.fps,
      alternatives: s.alternatives,
      freesoundMaxSec: s.freesound.maxSec,
      music: musicPage(),
      proposal: proposal.map(({ candidates, ...p }) => ({ ...p, candidates: candidates.length })),
      budget: { avgPerMin: budget.avgPerMin, maxInAnyMin: budget.maxInAnyMin, maxFirstMin: budget.maxFirstMin },
    });

  // ---- music ----
  const ms = musicSettings(config);
  const mlib = musicLibrary(config);
  const mindex = loadMusicIndex(mlib) ?? { entries: [] };
  const mentries = new Map((mindex.entries ?? []).map((e) => [e.id, e]));
  const readyOf = (id) => (mentries.has(id) ? path.resolve(mlib, mentries.get(id).ready) : null);
  const byReady = (abs) => (mindex.entries ?? []).find((e) => path.resolve(mlib, e.ready) === abs) ?? null;
  // the tracks the cut's music uses, by media key: only these are served by key
  const cueTracks = new Map();
  for (const c of raw.music ?? []) {
    const key = c?.src;
    if (typeof key !== 'string' || cueTracks.has(key) || typeof raw.media?.[key] !== 'string') continue;
    const abs = mediaFile(cutAbs, raw.media[key]);
    const entry = byReady(abs);
    const there = fs.existsSync(abs);
    let durSec = entry?.durSec ?? null;
    if (durSec === null && there) {
      try {
        durSec = fileSeconds(abs);
      } catch {
        durSec = null;
      }
    }
    cueTracks.set(key, { abs, entry, durSec, missing: !there });
  }
  const trackOf = (c) => {
    if (c.id !== undefined) {
      const e = mentries.get(c.id);
      if (!e) return { title: String(c.id), licence: '', bpm: null, durSec: null, src: null, missing: true };
      return { title: e.title, licence: e.licence, bpm: e.bpm ?? null, durSec: e.durSec, src: `track/${encodeURIComponent(e.id)}` };
    }
    const t = cueTracks.get(c.src);
    if (!t) return { title: String(c.src), licence: '', bpm: null, durSec: null, src: null, missing: true };
    const out = { title: t.entry?.title ?? c.src, licence: t.entry?.licence ?? '', bpm: t.entry?.bpm ?? null, durSec: t.durSec, src: t.missing ? null : `cuetrack/${encodeURIComponent(c.src)}` };
    return t.missing ? { ...out, missing: true } : out;
  };
  // a cue as the page holds it: every field a number, the defaults readMusic gives filled in
  const pageCue = (c) => {
    const n = normMusicCue(c);
    // a cue with in "continue" shows the place it resolves to, and keeps the word (inContinue) so saving does not turn it into a number
    const cue = { from: n.from, to: n.to, gain: n.gain, fadeIn: n.fadeIn, fadeOut: n.fadeOut, in: n.in, underVoice: n.underVoice, dynamic: n.dynamic };
    if (n.in === 'continue') {
      const k = Number.isInteger(c.base) ? c.base : musicPicks.base?.indexOf(c);
      cue.in = baseRead[k]?.inSec ?? 0;
      cue.inContinue = true;
    }
    if (c.id !== undefined) cue.id = c.id;
    else cue.src = c.src;
    if (c.base !== undefined) cue.base = c.base;
    return { ...cue, sound: trackOf(c) };
  };
  let speech = null;
  try {
    speech = musicSpeech({ root, config, raw, read: cut, onDraft: (f) => log(`yt audio sfx studio: ${draftSpeechLine(f)}`) });
  } catch (e) {
    log(`yt audio sfx studio: ${e.message}; the music does not duck in the studio until then`);
  }
  const spots = readProposal(config, beats.length, mentries, log);
  let musicPicks = openMusicPicks({ config: musicConfig, cutAbs, stamp, raw, readyOf, log, beatCount: cut.beats.length });
  // the cut's own cues read with their "continue" places resolved (the cut above is read without its music, which may be broken)
  const baseRead = (() => {
    try {
      const abs = Object.fromEntries(Object.entries(raw.media ?? {}).filter(([, v]) => typeof v === 'string').map(([k, v]) => [k, expandHome(v)]));
      return readMusic(raw.music ?? [], abs, beats.length, [], { beatsSec: beats.map((b) => b.tlLen) });
    } catch {
      return [];
    }
  })();
  const musicChanges = () => diffMusic(musicPicks.base ?? [], musicPicks.proposed).length;
  const altOfTrack = (e, inSec, proposed) => ({ id: e.id, title: e.title, licence: e.licence, bpm: e.bpm ?? null, durSec: e.durSec, moods: e.moods ?? [], genres: e.genres ?? [], in: inSec, proposed });

  /** The page's music list, checked and clamped. Throws a plain message (the post answers 400 and writes nothing). */
  const cleanMusic = (list) => {
    if (!Array.isArray(list)) throw new Error('proposed must be a list of music cues');
    if (list.length > 500) throw new Error('too many music cues');
    const nb = beats.length;
    const used = new Set();
    return list.map((c, i) => {
      const where = `music cue ${i + 1}`;
      if (!c || typeof c !== 'object' || Array.isArray(c)) throw new Error(`${where} must be an object`);
      if ((c.id === undefined) === (c.src === undefined)) throw new Error(`${where} needs a library track or a track the cut uses`);
      let durSec;
      const cue = {};
      const ref = Number.isInteger(c.base) && c.base >= 0 && c.base < (musicPicks.base ?? []).length && !used.has(c.base) ? c.base : null;
      const own = ref === null ? null : normMusicCue(musicPicks.base[ref] ?? {});
      const fin = (v) => typeof v === 'number' && Number.isFinite(v);
      const num = (v, d, lo, hi) => round3(fin(v) ? clamp(v, lo, hi) : d);
      // a level the cut itself has stays as it is, even outside the page's range, so leaving it alone is not a change
      const level = (k, d, lo, hi) => (own && c[k] === own[k] ? own[k] : num(c[k], d, lo, hi));
      cue.from = clamp(fin(c.from) ? Math.round(c.from) : 1, 1, nb);
      if (c.to !== undefined && c.to !== null) cue.to = clamp(fin(c.to) ? Math.round(c.to) : cue.from, cue.from, nb);
      cue.gain = level('gain', 0, -40, 0);
      cue.fadeIn = level('fadeIn', 0.5, 0, 10);
      cue.fadeOut = level('fadeOut', 1, 0, 10);
      if (c.id !== undefined) {
        if (typeof c.id !== 'string' || !mentries.has(c.id)) throw new Error(`${where}: there is no track ${String(c.id).slice(0, 40)} in the music library`);
        durSec = mentries.get(c.id).durSec;
      } else {
        if (typeof c.src !== 'string' || !cueTracks.has(c.src)) throw new Error(`${where}: ${String(c.src).slice(0, 80)} is not a track this cut's music uses`);
        durSec = cueTracks.get(c.src).durSec;
      }
      // the in-point stays inside the track (apply refuses one at or past its end)
      cue.in = c.inContinue === true && own?.in === 'continue' ? 'continue' : num(c.in, 0, 0, fin(durSec) ? Math.max(0, durSec - 0.001) : Infinity);
      cue.underVoice = c.underVoice === true;
      if (typeof c.dynamic === 'boolean') cue.dynamic = c.dynamic;
      if (c.id !== undefined) cue.id = c.id;
      else cue.src = c.src;
      if (ref !== null) {
        used.add(ref);
        cue.base = ref;
      }
      return cue;
    });
  };

  const musicPage = () => ({
    cues: musicPicks.proposed.map(pageCue),
    base: (musicPicks.base ?? []).map((c) => {
      const { base: _b, ...rest } = pageCue(c);
      return rest;
    }),
    speech,
    duck: ms.duck,
    dynamic: ms.dynamic,
    spots: spots.map(({ candidates, ...s }) => ({ ...s, candidates: candidates.length })),
    changes: musicChanges(),
  });

  /** The music routes; NOT_MUSIC for any other path (the sound routes answer it). Async, so a throw reaches the server's catch. */
  const NOT_MUSIC = Symbol('not a music route');
  const musicHandle = async (req, res, segs, query) => {
    const [head, ...more] = segs;
    const get = req.method === 'GET';
    if (get && head === 'track' && more.length === 1) {
      const abs = readyOf(more[0]);
      if (!abs || !fs.existsSync(abs)) return Promise.resolve(notFound(res));
      return Promise.resolve(serveFile(req, res, abs, SOUND_TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream'));
    }
    if (get && head === 'cuetrack' && more.length === 1) {
      const t = cueTracks.get(more[0]);
      if (!t || t.missing || !fs.existsSync(t.abs)) return Promise.resolve(notFound(res));
      return Promise.resolve(serveFile(req, res, t.abs, SOUND_TYPES[path.extname(t.abs).toLowerCase()] ?? 'application/octet-stream'));
    }
    if (more.length) return NOT_MUSIC;
    if (get && head === 'music-alternatives') {
      const id = query.get('id');
      const src = query.get('src');
      const q = (query.get('q') ?? '').trim();
      const m = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec((query.get('bpm') ?? '').trim());
      const bpm = m ? [Number(m[1]), Number(m[2])] : null;
      let current = null;
      if (id) {
        current = mentries.get(id) ?? null;
        if (!current) return Promise.resolve(json(res, 404, { error: 'no such track in the music library' }));
      } else if (src) current = cueTracks.get(src)?.entry ?? null;
      const spot = query.has('spot') ? spots.find((x) => String(x.n) === query.get('spot')) ?? null : null;
      const out = [];
      const seen = new Set(current ? [current.id] : []);
      for (const c of spot?.candidates ?? []) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        out.push(altOfTrack(mentries.get(c.id), c.in, true));
      }
      for (const e of rankMusic({ entries: mindex.entries ?? [], query: q || null, current, bpm, limit: s.alternatives + seen.size })) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        out.push(altOfTrack(e, null, false));
      }
      return Promise.resolve(json(res, 200, out.slice(0, (spot?.candidates.length ?? 0) + s.alternatives)));
    }
    if (req.method === 'POST' && head === 'music-picks') {
      return readBody(req).then((body) => {
        const proposed = cleanMusic(body?.proposed);
        musicPicks = { ...musicPicks, version: MUSIC_PICKS_VERSION, proposed, updated: new Date().toISOString() };
        writeMusicPicks(musicConfig, musicPicks);
        return json(res, 200, { ok: true, changes: musicChanges() });
      });
    }
    return NOT_MUSIC;
  };

  const handle = async (req, res, segs, query) => {
    const [head, ...more] = segs;
    const get = req.method === 'GET';
    const postTo = req.method === 'POST';
    if (get && segs.length === 1 && head === '') return send(res, 200, 'text/html; charset=utf-8', page());
    if (get && head === 'preview.mp4' && !more.length) return serveFile(req, res, video, 'video/mp4');
    if (get && head === 'sound' && more.length === 1) {
      const e = entries.get(more[0]);
      const abs = e && path.join(lib, 'inbox', e.file);
      if (!e || !fs.existsSync(abs)) return notFound(res);
      return serveFile(req, res, abs, SOUND_TYPES[path.extname(e.file).toLowerCase()] ?? 'application/octet-stream');
    }
    if (get && head === 'cue' && more.length === 1) {
      const f = cueFiles.get(more[0]);
      if (!f || f.missing || !fs.existsSync(f.abs)) return notFound(res);
      return serveFile(req, res, f.abs, SOUND_TYPES[path.extname(more[0]).toLowerCase()] ?? 'application/octet-stream');
    }
    if (more.length) return notFound(res);
    if (get && head === 'alternatives') {
      const id = query.get('id');
      const file = query.get('file');
      let q = (query.get('q') ?? '').trim();
      let current = null;
      if (query.has('proposal')) {
        // a proposed cue: its candidates first, then the library by its role (or the words typed)
        const p = proposal.find((x) => String(x.n) === query.get('proposal'));
        if (!p) return json(res, 404, { error: 'no such proposed cue' });
        const house = readHouse(lib);
        const first = p.candidates.map((cid) => ({ ...altOf(entries.get(cid), house), proposed: true }));
        const seen = new Set(p.candidates);
        const words = q || p.role || p.moment;
        const rest = rankAlternatives({ entries: index.entries, house, current: null, query: words, limit: s.alternatives + seen.size }).filter((e) => !seen.has(e.id)).map((e) => ({ ...altOf(e, house), proposed: false }));
        return json(res, 200, [...first, ...rest].slice(0, first.length + s.alternatives));
      }
      if (id) {
        current = entries.get(id);
        if (!current) return json(res, 404, { error: 'no such sound in the library' });
      } else if (file) {
        const f = cueFiles.get(file);
        current = { id: null, words: wordsOf(file), durSec: f?.durSec ?? 0 };
      }
      if (!current && !q) return json(res, 200, []);
      const house = readHouse(lib);
      const found = rankAlternatives({ entries: index.entries, house, current, query: q || null, limit: s.alternatives });
      return json(res, 200, found.map((e) => altOf(e, house)));
    }
    if (get && head === 'freesound') return json(res, 200, { url: freesoundSearchUrl((query.get('q') ?? '').trim(), s.freesound.maxSec) });
    if (postTo && head === 'picks') {
      const body = await readBody(req);
      const proposed = cleanProposed(body?.proposed);
      picks = { ...picks, version: PICKS_VERSION, proposed, updated: new Date().toISOString() };
      writePicks(config, picks);
      return json(res, 200, { ok: true, changes: changes() });
    }
    if (postTo && head === 'house') {
      const body = await readBody(req);
      if (typeof body?.id !== 'string' || !entries.has(body.id)) return json(res, 400, { error: 'no such sound in the library' });
      if (body.on && isSubscription(entries.get(body.id))) return json(res, 400, { error: 'subscription sounds never go in the house set' });
      const kind = body.kind === undefined || body.kind === null ? null : normKind(body.kind);
      starHouse(lib, { id: body.id, kind, on: Boolean(body.on) });
      return json(res, 200, { ok: true, house: readHouse(lib) });
    }
    if (postTo && head === 'inbox') {
      if (recording()) return json(res, 409, { error: RECORDING });
      let r;
      let failed = null;
      try {
        r = await fileDownloads({ downloads: path.resolve(expandHome(s.downloads)), libraryDir: lib, readPage });
      } catch (e) {
        failed = e.message;
        r = { filed: e.filed ?? [], left: e.left ?? [], duplicates: e.duplicates ?? [] };
      }
      const before = new Set(entries.keys());
      if (r.filed.length) {
        reindex(ctx, (m) => {
          throw new Error(m);
        });
        index = loadIndex(lib) ?? index;
        loadEntries();
      }
      const house = readHouse(lib);
      const added = index.entries.filter((e) => !before.has(e.id) && r.filed.some((f) => f.record.file === e.file)).map((e) => altOf(e, house));
      const out = { ok: !failed, filed: r.filed.map((f) => ({ name: path.basename(f.record.file) })), left: r.left, duplicates: r.duplicates.length, added };
      return failed ? json(res, 500, { ...out, error: failed }) : json(res, 200, out);
    }
    return notFound(res);
  };

  const server = await startTokenServer({
    port,
    idleMinutes,
    handle: async (req, res, segs, query) => ((await musicHandle(req, res, segs, query)) === NOT_MUSIC ? handle(req, res, segs, query) : undefined),
  });
  return { ...server, idleMinutes, picksFile: picksPath(config), musicPicksFile: musicPicksPath(musicConfig) };
}

/** The command: starts the studio, prints the link, and runs until Ctrl-C or the idle stop. Throws a plain message on a refusal. */
export async function runStudio(ctx, { cutFile, port }) {
  const r = await startStudio(ctx, { cutFile, port });
  console.log(`yt audio sfx studio: open this in the browser on this Mac (Ctrl-C stops it)\n  ${r.url}`);
  console.log(`Picks are saved to ${r.picksFile} and ${r.musicPicksFile}; yt audio sfx apply and yt audio music apply show them.`);
  console.log(`Leave this running; it stops after ${r.idleMinutes} minutes with no use.`);
  let onInt;
  const interrupted = new Promise((resolve) => {
    onInt = resolve;
    process.once('SIGINT', onInt);
  });
  await Promise.race([r.closed, interrupted]);
  process.removeListener('SIGINT', onInt);
  await r.close();
}
