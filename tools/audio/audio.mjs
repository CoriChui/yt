#!/usr/bin/env node
// yt audio artifact build|wire|verify [cut.json] [--json]   rebuild, wire and check source-time artifact sound
// yt audio cleanup <in> [--deess]                  the gentle voice chain (config audio.cleanup)
// yt audio shape <file> [--tempo X] [--lift Y] [--pace pace.json]   Praat: tempo (0.85 to 1.15), pace per line, intonation lift (1 to 1.5), one piece at a time; writes <stem>.shape.wav
// yt audio level <file>                            every line within audio.level.toleranceDb of the median line (at most maxDb), ramps in the silence; writes <stem>.level.wav
// yt audio calibrate <voice> <words.json>          whisper's word starts against the voice's own onsets: the offset to set in audio.wordTiming
// yt audio loudness <file> [--fix]                 measure against audio.targetLufs / peakDbtp; --fix normalizes
// yt audio clicks <voice> [words.json] [--fix]     short clicks alone in the silence, under no word; --fix writes <stem>.declick.wav
// yt audio mixcheck <export.mp4|wav> [--json]     the finished export as a whole: loudness, true peak, range, loudest 3 s, long silences, dropouts, clipping,
//                                                  and the cut's music: cues, cues under the voice, subscription tracks and their condition
// yt audio transcribe <voice> [--glossary file] [--out folder]    words.json, srt and txt from whisper.cpp (audio.model)
// yt audio script-check <words.json> [script.txt]  what was said against the script (default voiceover.txt)
// yt audio said <words.json> [cut.json]           a built video's transcript against the cut: every line whole, in its own beat, its own words, once
// yt audio script [cut.json]                      voiceover.txt (what the owner reads) and the cue sheet
// yt audio retime <words.json> [--write]          each beat timed to its line in the recording; --write applies it
// yt audio tighten [cut.json] [--write]          close the dead air after lines once the voice is timed: idle tails trimmed, moving tails sped up (<= audio.tighten.maxSpeed); proposal in <output>/audio/tighten.json; --write applies it
// yt audio captions [words.json] [cut.json]       the final captions (config captions.srt) from the timed voice
// yt audio picture [cut.json] [--draft]                     every number and name said is on screen at the word (config audio.pictureSync)
// yt audio times [cut.json] [--draft]                       per motion shot, the start of each script word from the shot start (the scenes' `times` prop)
// yt audio sfx list | check [cut.json] | moments [cut.json]  the sound library, the cut list's sound cues against it, the voice and the effects budget
// yt audio sfx index | find <words...> [--limit N]           measure the licensed sound library into an index; search it by name
// yt audio sfx inbox [<zip|folder>]                         file Freesound and Mixkit downloads, or a sound bundle, into the library (then index)
// yt audio sfx gen "<prompt>" [--seconds N] [--loop] [--influence 0.5] [--name x] [--plan name]   one generated sound effect into the library (then index)
// yt audio sfx studio [cut.json] [--port N]                a local page to hear the cues over the preview and swap them
// yt audio sfx apply [cut.json] [--write]                   show the studio's picks as cut list changes; --write saves them
// yt audio sfx house [--max-len S] [--fade S] [--port N]   a local page to star the house sounds by kind, played as a build plays them
// yt audio sfx house export <folder> [--kinds a,b] [--max-len S]   write the starred house sounds as numbered wav files with their licences
// yt audio music add <file...> --id <uuid> --title <t> [--bpm N] [--moods a,b] [--genres a,b] [--edit-of <uuid> --target-sec S]   file Epidemic music, converted to 48 kHz with no clipping
// yt audio music inbox | index | find <words...> [--bpm 80-110] [--min-sec S] [--limit N]   file browser downloads; convert and measure the music library; search it
// yt audio music spots [cut.json] [--json]                 the places music fits by default (intro, breaks, end), by timeline time
// yt audio music apply [cut.json] [--write]                the studio's music picks; --write puts them in the cut
// yt audio music stems <track id> [--from <bundle>] [--keep a,b] [--as <name>]   file a track's stems; sum some into a new entry
// yt audio music extend <track id> --sec S [--as <name>] [--epidemic]           a longer version, repeated from a matched bar
//
// Every output goes to <output>/audio/. Nothing is ever written into voice/ or another raw folder.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { expandHome, loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { shortOfFile, withList } from '../core/lib/short.mjs';
import { SHAPE_FIX, checkWhisperModel } from '../doctor/lib/checks.mjs';
import { compare, formatCompare } from './lib/align.mjs';
import { saidLines } from './lib/said.mjs';
import { isFree } from '../core/lib/free-voice.mjs';
import { audioDir, cleanupArgs, fixArgs, measureArgs, dtwOn, modelPath, outputProblem, whisperArgs, whisperInputArgs } from './lib/args.mjs';
import { splitCaptions, toSrt } from './lib/captions.mjs';
import { formatReport, judge, parseLoudnorm } from './lib/loudness.mjs';
import { baseStem, locate, locateWords, parsePositions, spanPositions } from './lib/lines.mjs';
import { fmtDb, gainCurve, levelPlan, spreadDb } from './lib/level.mjs';
import { RATE, decodeMono, lufsOf } from './lib/pcm.mjs';
import { findClicks, muteClicks } from './lib/clicks.mjs';
import { measureOffset, onsetAfterPause, windowLevels } from './lib/onset.mjs';
import { checkShape, findShapePython, parsePace, runShape, shapePlan, shapedPositions } from './lib/shape.mjs';
import { writeWav } from '../voice/lib/assemble.mjs';
import { finalCaptions } from './lib/final-captions.mjs';
import { shortBlockWords, shortCaptionsJson, shortCues } from './lib/chunks.mjs';
import { isBlock } from '../motion/lib/short-block.mjs';
import { tightenPlan, measureMovement } from './lib/tighten.mjs';
import { cloneReadSpans, loadTiming, matchSpans, pausesOf, retimePlan, staleLines, timingFile, voicePieces, voiceSpans } from './lib/retime.mjs';
import { driftWarnings, joinDrift } from './lib/pauses.mjs';
import { sidecarFor } from '../voice/lib/clone.mjs';
import { isRecording as sameRecording, readSource, sha256File, sourceFile, writeSource } from './lib/source.mjs';
import { protect } from '../rec/lib/protect.mjs';
import { voiceFile } from '../roughcut/lib/voice-mix.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { voiceoverScript } from './lib/script.mjs';
import { checkGlossary, parseGlossary, wordsFromWhisper } from './lib/whisper.mjs';
import { beatWhere, fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { verticalRender } from '../roughcut/lib/render-text.mjs';
import { sfx, RECORDING } from './sfx.mjs';
import { music } from './music.mjs';
import { artifact } from './artifact.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { judgeMix, measureMix, musicChecks, musicIndexNote, musicRoots, unindexedMusic } from './lib/mixcheck.mjs';
import { loadMusicIndex, musicLibrary, musicSettings } from './lib/music-library.mjs';
import { shotWordTimes, wordTimesFile, writeWordTimes } from './lib/word-times.mjs';
import { checkVoicePicture, draftLines, draftSpeech, linesHash } from './lib/picture-sync.mjs';
import { beatShotItems } from '../core/lib/beat-shots.mjs';
import { motionListFor } from '../roughcut/lib/shot-beats.mjs';
import { shotView } from '../roughcut/lib/shot-view.mjs';
import { ocrCache } from '../roughcut/lib/ocr.mjs';
import { sampleText } from '../roughcut/verify.mjs';

const USAGE = 'usage: yt audio artifact build|wire|verify [cut.json] [--json] | script [cut.json] | cleanup <in> [--deess] | shape <file> [--tempo X] [--lift Y] [--pace pace.json] | level <file> | calibrate <voice> <words.json> | loudness <file> [--fix] | clicks <voice> [words.json] [--fix] | mixcheck <export> [--json] | transcribe <voice> [--glossary file] [--out folder] | script-check <words.json> [script.txt] | said <words.json> [cut.json] | retime <words.json> [cut.json] [--write] | tighten [cut.json] [--write] | captions [words.json] [cut.json] | retime-check [cut.json] | picture [cut.json] [--draft] | times [cut.json] [--draft] | sfx list|check [cut.json]|index|inbox [<zip|folder>]|gen "<prompt>"|find <words...> [--limit N]|apply [cut.json] [--write]|studio [cut.json] [--port N] | music add|inbox|index|find|spots [cut.json] [--json]|apply [cut.json] [--write]|stems <id> [--from <bundle>] [--keep a,b]|extend <id> --sec S';

function fail(msg) {
  console.error(`yt audio: ${msg}`);
  process.exit(1);
}

function run(cmd, args, hint) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.error) fail(`${cmd} not found (${hint}): ${r.error.message}`);
  return r;
}

const tail = (stderr) => String(stderr ?? '').trim().split('\n').slice(-6).join('\n');

/** pos: positional args; opt: named options. flags maps a name to 'bool' or 'val'. */
function parseArgs(argv, flags) {
  const pos = [];
  const opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const name = a.slice(2);
    if (!(name in flags)) fail(`unknown option ${a}\n${USAGE}`);
    if (flags[name] === 'bool') opt[name] = true;
    else if (i + 1 >= argv.length) fail(`${a} needs a value`);
    else opt[name] = argv[++i];
  }
  return { pos, opt };
}

function project() {
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(e.message);
  }
  if (!root) fail(`run yt audio in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config } = loadConfigOrExit(root, 'yt audio');
  return { root, config };
}

const stem = (f) => path.basename(f, path.extname(f));

function input(ctx, file) {
  const p = path.resolve(file);
  if (!fs.existsSync(p)) fail(`no such file: ${p}`);
  return p;
}

/** A recording read from a raw folder (voice/, raw/, casts/) is locked once read, so it is never written over. */
function recording(ctx, file) {
  const p = input(ctx, file);
  if (outputProblem(p, ctx)) {
    const r = protect(p);
    if (!r.ok) console.error(`yt audio: warning: ${r.line}`);
  }
  return p;
}

/**
 * Runs ffmpeg into <out>.part, then renames it over out. A rename leaves the old file's inode with any hard
 * link to it (the timeline links the voice under a content name), so an older timeline never hears the new take.
 */
function ffmpegInto(out, args) {
  const ext = path.extname(out);
  const part = `${out.slice(0, out.length - ext.length)}.part${ext}`;
  const r = run('ffmpeg', args(part), 'brew install ffmpeg');
  if (r.status !== 0) {
    fs.rmSync(part, { force: true });
    fail(`ffmpeg failed:\n${tail(r.stderr)}`);
  }
  fs.renameSync(part, out);
}

/**
 * An output file in <output>/audio, refused when it would land in a raw folder or on its input. Made from a Short's
 * file (its shorts/<name>/voice.wav, or its clone read in <output>/shorts/<name>/), it goes into that Short's own audio
 * folder, so the long video's files are never written over.
 */
function output(ctx, name, from = null) {
  if (!ctx.config.paths?.output) fail('no output folder: video.json needs a slug (or paths.output)');
  const short = from && !ctx.config.short ? shortOfFile(from, { root: ctx.root, output: ctx.config.paths.output }) : null;
  return outputIn(ctx, audioDir(short ? listCtx(ctx, short).config : ctx.config), name, from);
}

function outputIn(ctx, dir, name, from = null) {
  const file = path.join(dir, name);
  const bad = outputProblem(file, ctx);
  if (bad) fail(bad);
  if (from && path.resolve(from) === file) fail(`the output would overwrite its input ${from}`);
  fs.mkdirSync(dir, { recursive: true });
  return file;
}

function cleanup(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { deess: 'bool' });
  if (pos.length !== 1) fail('usage: yt audio cleanup <in> [--deess]');
  const src = recording(ctx, pos[0]);
  const out = output(ctx, `${stem(src)}.clean.wav`, src);
  const args = (to) => cleanupArgs(src, to, ctx.config.audio, { deess: Boolean(opt.deess) });
  ffmpegInto(out, args);
  const a = args(out);
  console.log(`filters: ${a[a.indexOf('-af') + 1]}`);
  console.log(`wrote ${out}`);
}

function measure(file, audio) {
  const r = run('ffmpeg', measureArgs(file, audio), 'brew install ffmpeg');
  if (r.status !== 0) fail(`ffmpeg could not read ${file}:\n${tail(r.stderr)}`);
  return parseLoudnorm(r.stderr);
}

function loudness(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { fix: 'bool' });
  if (pos.length !== 1) fail('usage: yt audio loudness <file> [--fix]');
  const a = ctx.config.audio;
  const src = recording(ctx, pos[0]);
  const out = opt.fix ? output(ctx, `${stem(src)}.loud.wav`, src) : null;
  const m = measure(src, a);
  const v = judge(m, a.targetLufs, a.peakDbtp, a.toleranceLu);
  console.log(formatReport(m, v, a.targetLufs, a.peakDbtp));
  if (!out) {
    process.exitCode = v.pass ? 0 : 1;
    return;
  }
  ffmpegInto(out, (to) => fixArgs(src, m, to, a));
  const after = measure(out, a);
  const v2 = judge(after, a.targetLufs, a.peakDbtp, a.toleranceLu);
  console.log(`\nafter the fix, ${out}`);
  console.log(formatReport(after, v2, a.targetLufs, a.peakDbtp));
  process.exitCode = v2.pass ? 0 : 1;
}

// gta6, 2026-11-23, owner: "there are many outlier noise in the voice tracks, find all of them and remove". The words
// file next to the voice (<stem>.words.json) is used when none is named, so a sound under a word is never taken.
function clicks(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { fix: 'bool' });
  if (pos.length < 1 || pos.length > 2) fail('usage: yt audio clicks <voice> [words.json] [--fix]');
  const src = recording(ctx, pos[0]);
  const sibling = path.join(path.dirname(src), `${stem(src)}.words.json`);
  const wordsFile = pos[1] ? input(ctx, pos[1]) : fs.existsSync(sibling) ? sibling : null;
  const words = wordsFile ? readWords(wordsFile) : null;
  const x = decodeMono(src);
  const found = findClicks(x, RATE, words);
  if (!words) console.log('no words file: every short sound alone in the silence is listed, a short word too');
  if (!found.length) {
    console.log(`no clicks in ${src}`);
    return;
  }
  console.log(`${found.length} click${found.length === 1 ? '' : 's'} in ${path.basename(src)}:`);
  for (const c of found) console.log(`  at recording ${c.start.toFixed(2)} s, ${Math.round((c.end - c.start) * 1000)} ms, peak ${c.peakDb} dB`);
  if (!opt.fix) {
    console.log(`fix: yt audio clicks ${pos[0]}${pos[1] ? ` ${pos[1]}` : ''} --fix`);
    process.exitCode = 1;
    return;
  }
  const out = output(ctx, `${stem(src)}.declick.wav`, src);
  writeWav(out, muteClicks(x, RATE, found));
  console.log(`wrote ${out}: each click zeroed 30 ms either side. Transcribe it again before you time the cut to it.`);
}

function mixcheck(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { json: 'bool' });
  if (pos.length !== 1) fail('usage: yt audio mixcheck <export.mp4|wav> [--json]');
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
  const src = input(ctx, pos[0]);
  let checks;
  try {
    checks = judgeMix(measureMix(src, ctx.config.audio, ctx.config.audio.mixcheck), ctx.config.audio, ctx.config.audio.mixcheck);
  } catch (e) {
    fail(e.message);
  }
  checks.push(...mixMusic(ctx));
  const failed = checks.some((c) => c.level === 'fail');
  if (opt.json) {
    console.log(JSON.stringify({ file: src, pass: !failed, checks: checks.map(({ text, ...c }) => c) }, null, 2));
  } else {
    for (const c of checks) console.log(`${c.level.padEnd(4)}  ${c.text}`);
    console.log(failed ? 'FAIL' : checks.some((c) => c.level === 'warn') ? 'PASS with warnings' : 'PASS');
  }
  process.exitCode = failed ? 1 : 0;
}

/** The video's music lines for mixcheck: from its cut.json and the music index. No cut list or no music: none. */
function mixMusic(ctx) {
  const cutFile = path.join(ctx.root, 'cut.json');
  if (!fs.existsSync(cutFile)) return [];
  let cut;
  try {
    cut = JSON.parse(fs.readFileSync(cutFile, 'utf8'));
  } catch (e) {
    return [{ name: 'music', level: 'warn', text: `music       could not read ${cutFile}: ${e.message}` }];
  }
  if (!Array.isArray(cut?.music) || !cut.music.length) return [];
  const lib = musicLibrary(ctx.config);
  let index = null;
  let why = null;
  try {
    index = loadMusicIndex(lib);
    if (!index) why = 'there is no music index';
  } catch (e) {
    why = `the music index could not be read (${e.message})`;
  }
  // a cue from where subscription music lives that the index doesn't name counts as subscription music (the same notes
  // yt packaging check prints); with no index at all, one line says so instead of naming every cue
  const roots = musicRoots(ctx.config);
  const checks = musicChecks({ cut, entries: index?.entries ?? [], today: new Date(), until: musicSettings(ctx.config).subscriptionUntil, roots: why ? [] : roots, base: ctx.root });
  if (why && unindexedMusic(cut, [], roots, ctx.root).length) checks.push({ name: 'licence', level: 'warn', text: `licence     ${musicIndexNote(why)}` });
  return checks;
}

function transcribe(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { glossary: 'val', out: 'val' });
  if (pos.length !== 1) fail('usage: yt audio transcribe <voice> [--glossary file] [--out folder]');
  input(ctx, pos[0]);
  const model = modelPath(ctx.config.audio, ctx.root);
  const m = checkWhisperModel(model, fs.existsSync);
  if (m.level !== 'ok') fail(`whisper model ${m.detail}\nfix: ${m.fix}`);
  const src = recording(ctx, pos[0]);
  let terms = [];
  if (opt.glossary) terms = parseGlossary(fs.readFileSync(input(ctx, opt.glossary), 'utf8'));
  const name = stem(src);
  const to = (n) => (opt.out ? outputIn(ctx, path.resolve(ctx.root, expandHome(opt.out)), n, src) : output(ctx, n, src));
  const files = { words: to(`${name}.words.json`), srt: to(`${name}.srt`), txt: to(`${name}.txt`) };
  // another recording with the same name: its words are kept (a scratch copy of a Short's voice.wav took the video's words file)
  const note = fs.existsSync(files.words) ? readSource(files.words) : null;
  const had = note?.path;
  if (had && path.resolve(had) !== path.resolve(src) && fs.existsSync(had) && !sameRecording(note, src)) fail(`${files.words} holds the words of ${had}, another recording with the same name; pass --out <folder> to write these somewhere else`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-audio-'));
  try {
    const wav = path.join(tmp, 'voice.wav');
    const conv = run('ffmpeg', whisperInputArgs(src, wav), 'brew install ffmpeg');
    if (conv.status !== 0) fail(`ffmpeg could not read ${src}:\n${tail(conv.stderr)}`);
    const w = run('whisper-cli', whisperArgs(wav, path.join(tmp, 'w'), ctx.config.audio, { model, terms }), 'brew install whisper-cpp');
    if (w.status !== 0) fail(`whisper-cli failed:\n${tail(w.stderr)}`);
    const wt = ctx.config.audio.wordTiming;
    // the first word after a pause starts where the voice comes back in the recording, not at the end of the line before it
    let onsetAfter = null;
    if (dtwOn(ctx.config.audio)) {
      const db = windowLevels(decodeMono(wav), RATE);
      onsetAfter = (t0, t1) => onsetAfterPause(db, t0, t1);
    }
    const words = wordsFromWhisper(JSON.parse(fs.readFileSync(path.join(tmp, 'w.json'), 'utf8')), dtwOn(ctx.config.audio) ? { offsetSec: wt.offsetSec ?? 0, onsetAfter } : {});
    if (!words.length) fail('no speech found');
    const cues = splitCaptions(words);
    fs.writeFileSync(files.words, `${JSON.stringify(words, null, 1)}\n`);
    fs.writeFileSync(files.srt, toSrt(cues));
    fs.writeFileSync(files.txt, `${words.map((x) => x.word).join(' ')}\n`);
    writeSource(files.words, src);
    console.log(`${words.length} words, ${cues.length} captions, ${words[words.length - 1].end.toFixed(1)} s of recording`);
    console.log(`wrote ${files.words} (and .srt, .txt, and ${path.basename(sourceFile(files.words))}: which recording it is)`);
    const found = findClicks(decodeMono(src), RATE, words);
    if (found.length) console.log(`warning: ${found.length} click${found.length === 1 ? '' : 's'} alone in the silence (first at recording ${found[0].start.toFixed(2)} s). See them: yt audio clicks ${pos[0]}`);
    if (dtwOn(ctx.config.audio) && !wt.calibrated) console.log(`word times use DTW with an offset of ${wt.offsetSec ?? 0} s, a guess from a synthetic voice. Calibrate it on your own voice: see "Calibrate the word times" in docs/how-to/time-the-voice.md`);
    if (terms.length) {
      const g = checkGlossary(terms, words);
      console.log(`\nglossary: ${g.found.length} of ${terms.length} terms heard`);
      for (const f of g.found) console.log(`  ok       ${f.term} (${f.count}x)`);
      for (const x of g.missing) {
        console.log(`  missing  ${x.term}`);
        for (const l of x.likely) console.log(`           maybe "${l.heard}" at recording ${l.at.toFixed(1)} s`);
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function readWords(file) {
  let words;
  try {
    words = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`could not read the words file ${file}: ${e.message}`);
  }
  if (!Array.isArray(words) || !words.every((w) => typeof w?.word === 'string' && Number.isFinite(w.start) && Number.isFinite(w.end))) fail(`${file} is not a words file (a list of { word, start, end }); yt audio transcribe writes one`);
  return words;
}

function scriptCheck(ctx, argv) {
  const { pos } = parseArgs(argv, {});
  if (pos.length < 1 || pos.length > 2) fail('usage: yt audio script-check <words.json> [script.txt]');
  const words = readWords(input(ctx, pos[0]));
  // free take: the owner's own words are the voice, so there is no script to hold them to (yt voice free build trims them)
  if (isFree(ctx.config)) {
    console.log(`free take (voice.mode "free"): ${words.length} words, not compared with cut.json. The trimmed transcript is the voice; yt cut story reads it and only warns.`);
    return;
  }
  const script = pos[1] ? input(ctx, pos[1]) : path.join(ctx.root, 'voiceover.txt');
  if (!fs.existsSync(script)) fail(`no script at ${script}; yt audio script writes it from the cut list`);
  const r = compare(words, fs.readFileSync(script, 'utf8'));
  console.log(formatCompare(r));
  process.exitCode = r.changed.length + r.missing.length + r.extra.length ? 1 : 0;
}

// yt build runs this before the captions: the voice was timed for the lines the cut has now. A line changed after
// yt audio retime would sit at the old line's time, so this names the beats and stops (a changed line needs a new
// recording and a new transcript, which no build step can make). With no real voice timed it passes with one line.
function retimeCheck(ctx, argv) {
  const { pos } = parseArgs(argv, {});
  if (pos.length > 1) fail('usage: yt audio retime-check [cut.json]');
  const { file, raw } = readCutFile(ctx, pos[0]);
  ctx = listCtx(ctx, file);
  if (!voiceFile(ctx)) {
    console.log('yt audio retime-check: no real voice (voice.file is not set), nothing to compare');
    return;
  }
  let timing;
  try {
    timing = loadTiming(ctx.config, { voiceFile: voiceFile(ctx) });
  } catch (e) {
    fail(e.message);
  }
  if (!timing) {
    console.log(`yt audio retime-check: the voice is not timed yet (no ${timingFile(ctx.config)}), nothing to compare`);
    return;
  }
  const { changed, added, removed } = staleLines(raw, timing.spans);
  if (!changed.length && !added.length && !removed) {
    console.log('yt audio retime-check: every voice line is the one the voice was timed for');
    return;
  }
  const list = (xs) => xs.map((n) => `beat ${n}`).join(', ');
  const parts = [];
  if (changed.length) parts.push(`the line changed at ${list(changed)}`);
  if (added.length) parts.push(`no timing for the line at ${list(added)}`);
  if (removed) parts.push(`${removed} timed line${removed > 1 ? 's' : ''} no longer in the cut`);
  fail(`the voice was timed for other lines than the cut has now: ${parts.join('; ')}. Record or clone those lines, transcribe, and run yt audio retime <words.json> --write again`);
}

// The context for this cut list: a Short (shorts/<name>/cut.json) gets its own output folder, size and
// voice, never the long video's. A badly named Short folder is a plain refusal.
function listCtx(ctx, file) {
  try {
    return withList(ctx, file);
  } catch (e) {
    fail(e.message);
  }
}

function readCutFile(ctx, file) {
  const p = path.resolve(file ?? path.join(ctx.root, 'cut.json'));
  try {
    return { file: p, raw: JSON.parse(fs.readFileSync(p, 'utf8')) };
  } catch (e) {
    fail(`could not read the cut list ${p}: ${e.message}`);
  }
}

// The script is made from the cut list's voice lines; edit those, then run this again.
function script(ctx, argv) {
  const { pos } = parseArgs(argv, {});
  if (pos.length > 1) fail('usage: yt audio script [cut.json]');
  const { raw } = readCutFile(ctx, pos[0]);
  let s;
  try {
    s = voiceoverScript(raw, { maxWpm: ctx.config.audio.maxWpm, config: ctx.config });
  } catch (e) {
    fail(`${e.message}\nrun yt cut lint first`);
  }
  const txt = path.join(ctx.root, 'voiceover.txt');
  const bad = outputProblem(txt, ctx);
  if (bad) fail(bad);
  const cues = output(ctx, 'voiceover-cues.md');
  fs.writeFileSync(txt, s.text);
  fs.writeFileSync(cues, s.cues);
  const voiced = s.lines.filter((l) => l.voice);
  console.log(`${voiced.length} voice lines, ${voiced.reduce((a, l) => a + l.words, 0)} words`);
  for (const l of s.lines.filter((x) => x.flags.includes('too fast'))) console.log(`  too fast: beat ${l.beat} "${l.label}" at ${fmtTimeline(l.start)}, ${l.words} words in ${l.length.toFixed(1)} s is ${l.wpm} wpm (over ${ctx.config.audio.maxWpm})`);
  console.log(`wrote ${txt}`);
  console.log(`wrote ${cues}`);
}

/** Positional JSON files told apart by their content: a words file is a list, a cut list has beats. */
function jsonArgs(ctx, pos) {
  const got = {};
  for (const f of pos) {
    const p = input(ctx, f);
    let v;
    try {
      v = JSON.parse(fs.readFileSync(p, 'utf8'));
    } catch (e) {
      fail(`could not read ${p}: ${e.message}`);
    }
    if (Array.isArray(v)) got.wordsFile = p;
    else if (Array.isArray(v?.beats)) got.cut = { file: p, raw: v };
    else fail(`${p} is neither a words file nor a cut list`);
  }
  return got;
}

/** Seconds of each recording, or nothing for one ffprobe can't read (then a beat may grow as far as it needs). */
/** A media file's length in seconds, or NaN when ffprobe can't read it. */
function mediaSeconds(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', expandHome(String(file ?? ''))], { encoding: 'utf8' });
  const sec = Number(String(r.stdout ?? '').trim());
  return !r.error && r.status === 0 && sec > 0 ? sec : NaN;
}

/** The clone sidecar next to a voice file (yt voice clone read or revoice wrote it), or null. */
function cloneSidecar(voiceFile) {
  if (!voiceFile) return null;
  try {
    return JSON.parse(fs.readFileSync(sidecarFor(expandHome(String(voiceFile))), 'utf8'));
  } catch {
    return null;
  }
}

function sourceLengths(raw) {
  const out = {};
  for (const [key, file] of Object.entries(raw.media ?? {})) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', expandHome(String(file))], { encoding: 'utf8' });
    const sec = Number(String(r.stdout ?? '').trim());
    if (!r.error && r.status === 0 && sec > 0) out[key] = sec;
  }
  return out;
}

// The proposal goes to <output>/audio/retime.json every time; cut.json changes only with --write.
function retime(ctx, argv) {
  if (isFree(ctx.config)) fail('this video is in free-take mode (voice.mode "free"): retime matches the take word for word against cut.json lines, and a free take has none. The picture follows the voice from <output>/audio/voice-free.map.json (yt voice free build)');
  const { pos, opt } = parseArgs(argv, { write: 'bool' });
  const got = jsonArgs(ctx, pos);
  if (!got.wordsFile || pos.length > 2) fail('usage: yt audio retime <words.json> [cut.json] [--write]');
  const words = readWords(got.wordsFile);
  const heardFrom = readSource(got.wordsFile);
  if (!heardFrom) fail(`no note of the recording next to ${got.wordsFile} (${path.basename(sourceFile(got.wordsFile))}); run yt audio transcribe on the take again, so the timing names its recording`);
  const { file, raw } = got.cut ?? readCutFile(ctx);
  ctx = listCtx(ctx, file);
  const a = ctx.config.audio;
  let plan, spans;
  try {
    spans = voiceSpans(words, (raw.beats ?? []).map((b) => b.voice ?? ''), raw.beats ?? []);
    // a reading the clone made from text knows each line's edges exactly (its sidecar); the transcript only guesses them
    const sidecar = cloneSidecar(heardFrom.path);
    const recordingSec = mediaSeconds(heardFrom.path);
    const exact = cloneReadSpans(spans, sidecar, { recordingSec });
    const moved = exact.filter((s, k) => s.from !== spans[k].from || s.to !== spans[k].to).length;
    if (moved) console.log(`line edges from the clone reading's sidecar (${path.basename(sidecarFor(heardFrom.path))}): ${moved} of ${spans.length} lines${Math.abs(recordingSec - sidecar.sec) > 0.05 ? `, scaled to this copy's tempo (${recordingSec.toFixed(1)} s, the reading is ${sidecar.sec.toFixed(1)} s)` : ''}`);
    else if (sidecar?.mode === 'read' && Math.abs(recordingSec - sidecar.sec) > 0.05) console.log(`note: the clone reading's sidecar (${path.basename(sidecarFor(heardFrom.path))}) was not used: this recording is ${recordingSec.toFixed(1)} s, the reading ${sidecar.sec.toFixed(1)} s, and its lines don't line up as one tempo change; the line edges are the transcript's`);
    spans = exact;
    plan = retimePlan(raw, spans, { lead: a.lead, tail: a.tail, config: ctx.config, sourceLen: sourceLengths(raw) });
  } catch (e) {
    fail(`${e.message}\nrun yt cut lint first`);
  }
  const saved = output(ctx, path.basename(timingFile(ctx.config)));
  fs.writeFileSync(saved, `${JSON.stringify({ words: got.wordsFile, wordsHash: sha256File(got.wordsFile), recording: heardFrom, cut: file, lead: a.lead, tail: a.tail, spans, proposal: plan.beats.filter((b) => Object.keys(b.set).length), cues: plan.cues, written: Boolean(opt.write && plan.changed) }, null, 1)}\n`);
  console.log(plan.report);
  // Whisper's word times can sit up to a second off the sound; the cut moves onto the real pauses (lib/pauses.mjs),
  // and a join with no pause, or far off one, is said here before anything is placed (gta6, 2026-11-24)
  const pauses = ctx.config.audio?.snapToPauses === false ? null : pausesOf(heardFrom.path);
  if (pauses) for (const w of driftWarnings(joinDrift(spans, pauses), { driftSec: a.driftSec ?? 0.3 })) console.log(w);
  console.log(`wrote ${saved}`);
  if (!plan.changed) console.log('cut.json already follows the voice');
  else if (!opt.write) console.log('cut.json not changed; run again with --write to apply');
  else {
    fs.writeFileSync(file, `${JSON.stringify(plan.cut, null, 2)}\n`);
    console.log(`wrote ${file}`);
  }
}

// Closes the dead air after the lines, on the cut as it stands once the voice is timed. The proposal goes to
// <output>/audio/tighten.json every time; cut.json changes only with --write.
function tighten(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { write: 'bool' });
  if (pos.length > 1) fail('usage: yt audio tighten [cut.json] [--write]');
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
  const { file, raw } = readCutFile(ctx, pos[0]);
  ctx = listCtx(ctx, file);
  let timing;
  try {
    timing = loadTiming(ctx.config, { voiceFile: voiceFile(ctx) });
  } catch (e) {
    fail(e.message);
  }
  if (!timing) fail(`no voice timed yet (no ${timingFile(ctx.config)}): run yt audio retime <words.json> first`);
  const a = ctx.config.audio;
  let plan;
  try {
    plan = tightenPlan(raw, matchSpans(raw, timing.spans, { config: ctx.config }), { lead: timing.lead ?? a.lead, tail: timing.tail ?? a.tail, config: ctx.config, cfg: a.tighten, motion: measureMovement });
  } catch (e) {
    fail(`${e.message}\nrun yt cut lint first`);
  }
  const saved = output(ctx, 'tighten.json');
  const written = Boolean(opt.write && plan.changed);
  fs.writeFileSync(saved, `${JSON.stringify({ cut: file, settings: a.tighten, changes: plan.changes, skipped: plan.skipped, cues: plan.cues, written }, null, 1)}\n`);
  console.log(plan.report);
  console.log(`wrote ${saved}`);
  if (!plan.changed) return;
  if (!opt.write) {
    console.log('cut.json not changed; run again with --write to apply');
    return;
  }
  fs.writeFileSync(file, `${JSON.stringify(plan.cut, null, 2)}\n`);
  console.log(`wrote ${file}; the approvals of the changed beats go stale until the owner approves them again`);
}

/** Where the lines of `file` sit: --lines (a report or lines file), else --words (one take, with the cut), else the files found by name. */
function linesOf(ctx, file, opt, total) {
  const dirs = ctx.config.paths?.output ? [audioDir(ctx.config)] : [];
  const readJson = (f) => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch (e) {
      return fail(`could not read ${f}: ${e.message}`);
    }
  };
  const words = opt.words ? input(ctx, opt.words) : null;
  const saved = opt.lines ? input(ctx, opt.lines) : words ? null : locate(file, dirs);
  if (saved) {
    try {
      return { file: saved, positions: parsePositions(readJson(saved)) };
    } catch (e) {
      fail(`${saved}: ${e.message}`);
    }
  }
  const wordsFile = words ?? locateWords(file, dirs);
  if (!wordsFile) fail(`no lines for ${file}: expected ${baseStem(file)}.json (yt voice assemble's report) or a ${baseStem(file)}.words.json next to it or in ${dirs[0] ?? 'the audio folder'}; or pass --lines <file> or --words <words.json>`);
  const { raw } = readCutFile(ctx, opt.cut);
  try {
    const spans = voiceSpans(readWords(wordsFile), (raw.beats ?? []).map((b) => b.voice ?? ''), raw.beats ?? []);
    return { file: wordsFile, positions: spanPositions(spans, { total }) };
  } catch (e) {
    return fail(`${e.message}\nrun yt cut lint first`);
  }
}

const seconds = (file) => {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' });
  const sec = Number(String(r.stdout ?? '').trim());
  if (r.error || r.status !== 0 || !(sec > 0)) fail(`ffprobe could not read ${file}`);
  return sec;
};

const LINE_FLAGS = { lines: 'val', words: 'val', cut: 'val' };

/** Loudness of each line of the reading (ebur128), for the lines long enough to measure. */
function measureLines(x, lines) {
  const out = [];
  const short = [];
  for (const l of lines) {
    const i0 = Math.max(0, Math.round(l.start * RATE));
    const i1 = Math.min(x.length, Math.round(l.end * RATE));
    const v = i1 - i0 > RATE * 0.4 ? lufsOf(x.subarray(i0, i1)) : null;
    if (v == null) short.push(l.n);
    else out.push({ n: l.n, lufs: v });
  }
  return { levels: out, short };
}

// Every line to the median line's loudness, line by line (a run of lines read in one take is levelled each on its own).
function level(ctx, argv) {
  const { pos, opt } = parseArgs(argv, LINE_FLAGS);
  if (pos.length !== 1) fail('usage: yt audio level <file> [--lines file | --words words.json [--cut cut.json]]');
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
  const cfg = ctx.config.audio.level;
  const src = recording(ctx, pos[0]);
  const out = output(ctx, `${stem(src)}.level.wav`, src);
  let x;
  try {
    x = decodeMono(src);
  } catch (e) {
    fail(e.message);
  }
  const { file: from, positions } = linesOf(ctx, src, opt, x.length / RATE);
  const lines = positions.lines.filter((l) => l.start < x.length / RATE);
  const before = measureLines(x, lines);
  if (!before.levels.length) fail('no line is long enough to measure (0.4 s and above)');
  const plan = levelPlan(before.levels, cfg);
  const db = new Map(plan.gains.map((g) => [g.n, g.db]));
  const curve = gainCurve(x.length, RATE, lines.map((l) => ({ start: l.start, end: l.end, db: db.get(l.n) ?? 0 })), cfg.rampSec, x);
  const y = new Float32Array(x.length);
  let peak = 0;
  for (let i = 0; i < x.length; i++) {
    y[i] = x[i] * curve[i];
    peak = Math.max(peak, Math.abs(y[i]));
  }
  writeWav(out, y);
  const after = measureLines(y, lines);
  const was = new Map(before.levels.map((l) => [l.n, l.lufs]));
  console.log(`${before.levels.length} lines measured (from ${path.basename(from)}), median ${plan.median.toFixed(1)} LUFS, tolerance ${cfg.toleranceDb} dB, at most ${cfg.maxDb} dB either way`);
  for (const g of plan.gains) console.log(`  line ${String(g.n).padStart(3)}  ${g.lufs.toFixed(1)} LUFS  ${fmtDb(g.db)} dB${Math.abs(g.wanted - g.db) > cfg.toleranceDb ? `  (wanted ${fmtDb(g.wanted)}; still ${Math.abs(g.wanted - g.db).toFixed(1)} dB off: retake it)` : ''}`);
  if (!plan.gains.length) console.log('  every line is already within the tolerance');
  if (before.short.length) console.log(`  not measured (under 0.4 s or silent): line ${before.short.join(', ')}`);
  console.log(`spread of the lines (5th to 95th percentile): ${spreadDb(before.levels.map((l) => l.lufs)).toFixed(1)} dB before, ${spreadDb(after.levels.filter((l) => was.has(l.n)).map((l) => l.lufs)).toFixed(1)} dB after`);
  if (peak > 0.999) console.log('  warning: a raised line reaches full scale; yt audio loudness --fix keeps the peak under its limit');
  console.log(`wrote ${out}`);
}

// Praat, one piece at a time. Defaults are off: nothing changes unless a tempo, a lift or a pace file is given.
function shape(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { tempo: 'val', lift: 'val', pace: 'val', ...LINE_FLAGS });
  if (pos.length !== 1) fail('usage: yt audio shape <file> [--tempo X] [--lift Y] [--pace pace.json] [--lines file | --words words.json [--cut cut.json]]');
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
  const cfg = ctx.config.audio.shape;
  const tempo = opt.tempo === undefined ? cfg.tempo : Number(opt.tempo);
  const lift = opt.lift === undefined ? cfg.lift : Number(opt.lift);
  let pace = {};
  if (opt.pace) {
    try {
      pace = parsePace(JSON.parse(fs.readFileSync(input(ctx, opt.pace), 'utf8')));
    } catch (e) {
      fail(`could not read the pace file ${opt.pace}: ${e.message}`);
    }
  }
  try {
    checkShape({ tempo, lift, pace }, cfg);
  } catch (e) {
    fail(e.message);
  }
  const python = findShapePython(ctx.config);
  if (!python) fail(`Praat needs parselmouth, and no Python here has it.\nfix: ${SHAPE_FIX}`);
  const src = recording(ctx, pos[0]);
  const out = output(ctx, `${stem(src)}.shape.wav`, src);
  const lines = output(ctx, `${stem(src)}.shape.lines.json`, src);
  const total = seconds(src);
  const { file: from, positions } = linesOf(ctx, src, opt, total);
  const unknown = Object.keys(pace).filter((n) => !positions.lines.some((l) => String(l.n) === n));
  if (unknown.length) fail(`the pace file names line ${unknown.join(', ')}, which is not a line of ${path.basename(from)} (lines ${positions.lines.map((l) => l.n).join(', ')})`);
  const plan = shapePlan(positions, { tempo, lift, pace }, total);
  if (!plan.pieces.length) fail('nothing to shape: tempo 1, lift 1 and no pace leave every line as it is. Pass --tempo, --lift or --pace.');
  const part = out.replace(/\.wav$/, '.part.wav');
  let result;
  try {
    result = runShape(python, plan, src, part);
  } catch (e) {
    fs.rmSync(part, { force: true });
    fail(e.message);
  }
  fs.renameSync(part, out);
  const moved = shapedPositions(positions, plan, result.shaped);
  fs.writeFileSync(lines, `${JSON.stringify({ source: from, shaped: path.basename(src), tempo, lift, pace, ...moved }, null, 1)}\n`);
  console.log(`tempo ${tempo}, lift ${lift}${Object.keys(pace).length ? `, pace for ${Object.keys(pace).length} lines` : ''}: ${result.shaped.length} of ${positions.pieces.length} pieces shaped (pitch range ${result.pitch_range_hz.join(' to ')} Hz)`);
  for (const k of result.skipped) console.log(`  piece ${k.piece + 1} left as it was: ${k.why}`);
  const e = moved.lines.reduce((m, l, i) => Math.max(m, Math.abs(l.start - positions.lines[i].start)), 0);
  console.log(`  lines moved by up to ${e.toFixed(2)} s; their new places are in ${path.basename(lines)}, which yt audio level reads`);
  console.log(`wrote ${out}`);
}

// What to set audio.wordTiming.offsetSec to: whisper's start of each word inside a line against where the voice comes back.
function calibrate(ctx, argv) {
  const { pos, opt } = parseArgs(argv, LINE_FLAGS);
  if (pos.length !== 2) fail('usage: yt audio calibrate <voice> <words.json> [--lines file]');
  if (isRecording(ctx.config, ctx.root)) fail(RECORDING);
  const voice = input(ctx, pos[0]);
  const words = readWords(input(ctx, pos[1]));
  let x;
  try {
    x = decodeMono(voice);
  } catch (e) {
    fail(e.message);
  }
  const { positions } = linesOf(ctx, voice, opt, x.length / RATE);
  const m = measureOffset(x, RATE, words, positions.lines);
  if (!m.n) fail('no word to measure: no short quiet stretch before a word inside a line');
  const old = ctx.config.audio.wordTiming?.offsetSec ?? 0;
  const ms = (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 1000)} ms`;
  console.log(`${m.n} words inside lines. Whisper's start minus the voice's onset: median ${ms(m.median)} (positive is late), 10th to 90th percentile ${ms(m.p10)} to ${ms(m.p90)}`);
  console.log(`audio.wordTiming.offsetSec is ${old} now. If these words were transcribed with it, set it to ${Math.round((old - m.median) * 1000) / 1000}.`);
}

// yt build runs this right before the timeline (config captions.script). Before the voice is timed it leaves
// captions.srt as it is, so a cut with estimated captions still builds.
function captions(ctx, argv) {
  const { pos } = parseArgs(argv, {});
  const got = jsonArgs(ctx, pos);
  if (pos.length > 2) fail('usage: yt audio captions [words.json] [cut.json]');
  const { file, raw } = got.cut ?? readCutFile(ctx);
  ctx = listCtx(ctx, file);
  const srt = path.resolve(ctx.root, expandHome(ctx.config.captions.srt ?? 'captions.srt'));
  let timing;
  try {
    timing = loadTiming(ctx.config, { voiceFile: voiceFile(ctx) });
  } catch (e) {
    fail(e.message);
  }
  if (!timing) {
    console.log(`no voice timed yet (no ${timingFile(ctx.config)}): ${srt} left as it is`);
    return;
  }
  const wordsFile = got.wordsFile ?? timing.words;
  if (!wordsFile || !fs.existsSync(wordsFile)) fail(`the words file ${wordsFile} is gone; run yt audio retime <words.json> again`);
  const words = readWords(wordsFile);
  const a = ctx.config.audio;
  let r;
  let portrait = false;
  let blockWords = null;
  try {
    const read = readCut(raw, { config: ctx.config });
    const opts = { lead: timing.lead ?? a.lead, tail: timing.tail ?? a.tail, slack: a.captionSlack, joinGap: a.joinGapSec };
    const spans = matchSpans(raw, timing.spans, { config: ctx.config });
    // a portrait cut (a Short) gets word chunks, drawn by the caption overlay from captions.json (lib/chunks.mjs shortCues)
    portrait = read.height > read.width;
    const shots = portrait ? motionListFor(file, ctx.root)?.list?.shots ?? [] : [];
    r = portrait
      ? shortCues(words, raw, read, spans, { ...opts, shots, ownSlot: !!ctx.config.shorts?.kit?.captionSlot }, ctx.config.shorts.look.captions)
      : finalCaptions(words, raw, read, spans, opts);
    if (portrait && isBlock(ctx.config.shorts?.style)) blockWords = shortBlockWords(words, raw, read, spans, { ...opts, shots }, ctx.config.shorts.look.captions);
  } catch (e) {
    fail(e.message);
  }
  const bad = outputProblem(srt, ctx);
  if (bad) fail(bad);
  fs.mkdirSync(path.dirname(srt), { recursive: true });
  const srtCues = portrait ? r.cues.map((c) => ({ start: c.start, end: c.end, lines: [c.words.map((w) => w.text).join(' ')] })) : r.cues;
  fs.writeFileSync(srt, toSrt(srtCues));
  const designed = r.dropped.filter((w) => w.why === 'designed beat');
  const shown = r.dropped.filter((w) => w.why === 'type column');
  const between = r.dropped.filter((w) => w.why !== 'designed beat' && w.why !== 'type column');
  console.log(`${r.cues.length} captions from ${words.length - r.dropped.length} words of ${path.basename(wordsFile)}`);
  const at = (w) => `"${w.word}"${w.timeline != null ? ` at ${fmtTimeline(w.timeline)}` : ` at recording ${w.start.toFixed(1)} s`}`;
  if (between.length) console.log(`  not captioned (said between lines, so not on the voice track): ${between.map(at).join(', ')}`);
  if (designed.length) console.log(`  not captioned (said over a Card or Lines beat, whose words are the frame's text): ${designed.map(at).join(', ')}`)
  if (shown.length) console.log(`  not captioned (the type column shows them on that beat): ${shown.map(at).join(', ')}`);
  console.log(`wrote ${srt}`);
  if (portrait) {
    const json = shortCaptionsJson(srt);
    // the text block (shorts.style.text mode block) reads every word's own time; the srt and the cues stay as they are
    const block = blockWords ? { words: blockWords } : {};
    fs.writeFileSync(json, `${JSON.stringify({ cues: r.cues, ...block }, null, 2)}\n`);
    console.log(`wrote ${json}`);
  }
}

const DRAFT_HINT = 'yt audio picture --draft checks a draft voice (macOS say)';

/**
 * The draft voice for the voice-to-picture check: { words } when one is made (--draft) or kept from the same lines and
 * voice, else { note }. The wav, words and a key live in <output>/audio as draft-voice.*; the draft is never voice.file
 * and never written to retime.json, so it can't pass for the owner's recording. The QA rule draft-voice-in-final
 * (tools/core/lib/draft-voice.mjs) refuses a final whose voice.file is one of these files.
 */
async function draftVoice(ctx, raw, make) {
  const lines = draftLines(raw);
  if (!lines.length) return { note: 'the cut has no voice lines' };
  const voice = ctx.config.preview?.voice ?? { name: 'Samantha', wpm: 165 };
  const hash = linesHash(lines, voice.name);
  const wav = output(ctx, 'draft-voice.wav');
  const words = output(ctx, 'draft-voice.words.json');
  const key = output(ctx, 'draft-voice.json');
  let kept = null;
  try {
    kept = JSON.parse(fs.readFileSync(key, 'utf8')).hash;
  } catch {
    // no draft yet
  }
  if (kept !== hash || !fs.existsSync(words)) {
    if (!make) return { note: kept && fs.existsSync(words) ? `the draft voice is out of date (a voice line changed): run yt audio picture --draft` : DRAFT_HINT };
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-draft-'));
    try {
      const aiff = path.join(tmp, 'draft.aiff');
      const s = run('say', ['-v', voice.name, '-r', String(voice.wpm), '-o', aiff, draftSpeech(lines)], 'macOS only');
      if (s.status !== 0) fail(`say failed:\n${tail(s.stderr)}`);
      ffmpegInto(wav, (to) => ['-nostdin', '-y', '-i', aiff, '-ar', '48000', '-ac', '1', to]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    transcribe(ctx, [wav]);
    fs.writeFileSync(key, `${JSON.stringify({ hash, voice: voice.name, note: 'a draft voice made with say; not a recording' })}\n`);
  }
  return { words: readWords(words) };
}

/**
 * The words the voice-to-picture check and the word hand-off read: a real, timed voice ({ kind: 'real', timing, words }), else a
 * draft voice (macOS say, made by --draft into <output>/audio, never voice.file; { kind: 'draft', words }), else { why } and
 * what to do about it.
 */
async function voiceWords(ctx, raw, make) {
  let timing = null;
  if (voiceFile(ctx)) {
    try {
      timing = loadTiming(ctx.config, { voiceFile: voiceFile(ctx) });
    } catch (e) {
      fail(e.message);
    }
  }
  if (timing) return { kind: 'real', timing, words: readWords(timing.words) };
  const draft = await draftVoice(ctx, raw, make);
  if (!draft.words) {
    const why = voiceFile(ctx) ? `the voice is not timed yet (no ${timingFile(ctx.config)})` : 'no real voice yet (voice.file is not set)';
    return { why: `${why}, nothing to check; ${draft.note}` };
  }
  return { kind: 'draft', words: draft.words };
}

/** The voice pieces on the cut's timeline, and per beat the heard words of its line: { read, starts, beats, pieces, byBeat, heard }. */
function placeVoice(ctx, raw, v) {
  const a = ctx.config.audio;
  let read, pieces;
  try {
    read = readCut(raw, { config: ctx.config });
    const spans = v.timing ? matchSpans(raw, v.timing.spans, { config: ctx.config }) : voiceSpans(v.words, raw.beats.map((b) => b.voice ?? ''), raw.beats);
    pieces = voicePieces(raw, read, spans, { lead: v.timing?.lead ?? a.lead, tail: v.timing?.tail ?? a.tail, joinGap: a.joinGapSec });
  } catch (e) {
    fail(e.message);
  }
  const starts = timelineStarts(read);
  const beats = read.beats.map((b, i) => ({ n: i + 1, label: b.label ?? '', start: starts[i].start, end: starts[i].end, kind: b.kind }));
  const byBeat = raw.beats.map((_, i) => pieces.find((p) => p.beat === i + 1) ?? null);
  const heard = byBeat.map((p) => (p ? v.words.filter((w) => w.start >= p.from - 0.011 && w.end <= p.to + 0.011) : null));
  return { read, starts, beats, pieces, byBeat, heard };
}

// yt build runs this after the captions step. With a real timed voice a miss is an error; without one it checks
// a draft voice (made by --draft) as warnings, and with neither it says so and passes.
async function picture(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { draft: 'bool' });
  if (pos.length > 1) fail('usage: yt audio picture [cut.json] [--draft]');
  const { file, raw } = readCutFile(ctx, pos[0]);
  ctx = listCtx(ctx, file);
  const a = ctx.config.audio;
  // a real, timed voice is judged at audio.pictureSync.level; without one, a draft voice is judged as warnings
  const v = await voiceWords(ctx, raw, Boolean(opt.draft));
  if (v.why) {
    console.log(`yt audio picture: ${v.why}`);
    return;
  }
  const draft = v.kind === 'draft';
  let config = ctx.config;
  if (draft) {
    config = { ...ctx.config, audio: { ...a, pictureSync: { ...a.pictureSync, level: 'warn' } } };
    console.log('yt audio picture: no real voice timed, checking the draft voice (macOS say); its results are warnings');
  }
  const { read, beats, byBeat, heard } = placeVoice(ctx, raw, v);
  const motion = motionListFor(file, ctx.root)?.list ?? {};
  // a Short shot comes once per beat, with that beat's pieces as its props (core/lib/beat-shots.mjs)
  const shots = beatShotItems(motion.shots ?? [], raw.beats).map(({ beat, shot }) => ({ shot, n: beat }));
  const shotsOf = (b) => shots.filter((x) => x.n === b.n).map((x) => (x.shot.composition === 'Short' ? x.shot : shotView(motion, x.shot, { config })));
  // footage: OCR of the source frames under the window, read through the verify step's cache
  const step = a.pictureSync?.ocrStepSec ?? 0.5;
  const languages = ctx.config.privacy?.ocrLanguages ?? [];
  const cache = ocrCache(path.join(ctx.config.paths.output, 'verify', 'ocr-cache.json'), { languages });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-picture-'));
  const portrait = read.height > read.width;
  const footageText = async (b, from, to) => {
    const rb = read.beats[b.n - 1];
    // a reframed beat of a portrait cut is read on its vertical render, in render seconds (what the viewer of a Short sees)
    if (portrait && rb.kind === 'clip' && rb.frame !== undefined) {
      const render = verticalRender(ctx.config, rb);
      if (!render) throw new Error(`${beatWhere(read, b.n - 1, timelineStarts(read))}: no vertical render to check the line against; run yt cut focus`);
      const lo = Math.max(0, Math.floor((from - b.start + 1e-9) / step) * step);
      const hi = Math.max(lo, Math.min(to - b.start, rb.durSec / (rb.speed ?? 1)));
      const samples = await sampleText(render, lo, hi, step, { cache, languages, jobs: ctx.config.verify.jobs, tmp, cacheDir: ctx.config.paths.cacheDir });
      return samples.map((s) => ({ t: b.start + s.t, text: s.lines.join(' ') }));
    }
    const media = read.media?.[rb.src];
    if (rb.kind !== 'clip' || !media || !fs.existsSync(media)) return [];
    const speed = rb.speed ?? 1;
    const src = (t) => rb.inSec + (t - b.start) * speed;
    const lo = Math.floor((src(from) + 1e-9) / step) * step;
    const hi = Math.max(lo, Math.min(src(to), rb.inSec + rb.durSec));
    const samples = await sampleText(media, Math.max(0, lo), hi, step, { cache, languages, jobs: ctx.config.verify.jobs, tmp, cacheDir: ctx.config.paths.cacheDir });
    return samples.map((s) => ({ t: b.start + (s.t - rb.inSec) / speed, text: s.lines.join(' ') }));
  };
  let r;
  try {
    r = await checkVoicePicture({ beats, raws: raw.beats, words: heard, toTimeline: byBeat.map((p) => p?.toTimeline ?? null), config, shotsOf, footageText });
  } catch (e) {
    fail(e.message);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  for (const p of r.problems) console.log(`${p.level === 'warn' ? 'warning' : p.level}${draft ? ' (draft voice)' : ''}: ${p.message}`);
  const errors = r.problems.filter((p) => p.level === 'error').length;
  console.log(`yt audio picture: ${r.checked} number(s) and name(s) said, ${r.problems.length} not on screen at the word`);
  if (errors) fail(`${errors} voice-to-picture problem(s) in ${file}`);
}

// yt build runs this after the picture step: the word hand-off for the scenes (lib/word-times.mjs). With a real timed voice the
// times are the recording's; without one they come from a draft voice if one was made, else nothing is written.
async function times(ctx, argv) {
  const { pos, opt } = parseArgs(argv, { draft: 'bool' });
  if (pos.length > 1) fail('usage: yt audio times [cut.json] [--draft]');
  const { file, raw } = readCutFile(ctx, pos[0]);
  ctx = listCtx(ctx, file);
  const v = await voiceWords(ctx, raw, Boolean(opt.draft));
  if (v.why) {
    console.log(`yt audio times: ${v.why.replace(', nothing to check', ', no word times written')}`);
    return;
  }
  const { beats, byBeat, heard } = placeVoice(ctx, raw, v);
  const motion = motionListFor(file, ctx.root)?.list ?? {};
  const shots = shotWordTimes({ beats, raws: raw.beats, shots: motion.shots ?? [], words: heard, toTimeline: byBeat.map((p) => p?.toTimeline ?? null) });
  const out = output(ctx, path.basename(wordTimesFile(ctx.config)));
  writeWordTimes(ctx.config, { voice: v.kind, shots });
  const words = Object.values(shots).reduce((n, s) => n + s.times.length, 0);
  console.log(`yt audio times: ${words} word time(s) for ${Object.keys(shots).length} shot(s)${v.kind === 'draft' ? ' (draft voice, not a recording)' : ''}, wrote ${out}`);
}

// The words are of the video itself (yt audio transcribe <the built video>), so the times are timeline times.
function said(ctx, argv) {
  const { pos } = parseArgs(argv, {});
  const got = jsonArgs(ctx, pos);
  if (!got.wordsFile || pos.length > 2) fail('usage: yt audio said <words.json> [cut.json]');
  const { file, raw } = got.cut ?? readCutFile(ctx);
  let lines;
  try {
    lines = saidLines(readWords(got.wordsFile), raw, { config: ctx.config });
  } catch (e) {
    fail(`${e.message}\nrun yt cut lint first`);
  }
  for (const l of lines) {
    for (const p of l.problems) console.log(`${fmtTimeline(l.start)} beat ${l.beat} "${l.label}": ${p}`);
    if (!l.problems.length && l.missing.length) console.log(`${fmtTimeline(l.start)} beat ${l.beat} "${l.label}": ok, heard differently: ${l.missing.join(' ')}`);
  }
  const bad = lines.filter((l) => l.problems.length).length;
  console.log(`${lines.length - bad} of ${lines.length} lines whole and in their own beat`);
  if (bad) fail(`${bad} line${bad === 1 ? '' : 's'} to look at in ${file}`);
}

const COMMANDS = { artifact, shape, level, calibrate, tighten, times, sfx: (ctx, argv) => sfx(ctx, argv, { fail, readCutFile, voiceFile }), music: (ctx, argv) => music(ctx, argv, { fail, readCutFile }), picture, script, retime, 'retime-check': retimeCheck, captions, cleanup, loudness, clicks, mixcheck, transcribe, 'script-check': scriptCheck, said };

const [cmd, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, cmd ?? '')) {
  console.error(USAGE);
  process.exit(cmd ? 1 : 0);
}
try {
  await COMMANDS[cmd](project(), rest);
} catch (e) {
  fail(e.message);
}
