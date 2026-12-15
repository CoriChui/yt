// yt cut wordframes [cut.json] [--final] [--no-cache] [--beats 20-40]
//
// The voice-to-picture check for words: per voiced beat, the frame on screen at each key noun or verb of its line, laid on one
// contact sheet (at most 1280x720), and a cold judge (Codex first, wordFrames step) that says shows / partly / does not show.
// "does not show" is a warning in a draft build and an error with --final, unless the beat waives it (qa.allow "word-not-shown"
// with a qa.why). Verdicts are cached per beat by line, word times inside the beat and the content of its own frames, so only changed beats are judged again.
// Needs a real timed voice and the cut's current preview (yt build runs it after the preview step).
// docs/how-to/check-words-against-frames.md
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadTiming } from '../audio/lib/retime.mjs';
import { placeVoiceOf } from '../audio/lib/place-voice.mjs';
import { scriptWordTimes } from '../audio/lib/word-times.mjs';
import { isRecording } from '../../hooks/lib/context.mjs';
import { modelCallStep, jsonIn } from '../voice/lib/model-call.mjs';
import { CHECK_MODEL } from '../voice/lib/factcheck.mjs';
import { findPreview, reviewBeats } from './review.mjs';
import { applyWaivers, checkWaivers, waivedErrorLines } from './lib/qa-waivers.mjs';
import { voiceFile } from './lib/voice-mix.mjs';
import { BATCH, RULE, SYSTEM, batchPrompt, beatHash, findings, parseReply, planWordFrames } from './lib/wordframes.mjs';

const TILE = [640, 360];

const ffmpeg = (args) => spawnSync('ffmpeg', ['-v', 'error', '-y', '-threads', '4', ...args], { encoding: 'utf8' });

/** One jpg sheet (<=1280x720, 2 columns) of the frames at the given preview seconds. Returns the file. */
export function makeSheet(preview, times, out, tmp) {
  fs.mkdirSync(tmp, { recursive: true });
  times.forEach((t, i) => {
    const r = ffmpeg(['-ss', String(Math.max(0, t)), '-i', preview, '-frames:v', '1', '-vf', `scale=${TILE[0]}:${TILE[1]}:force_original_aspect_ratio=decrease,pad=${TILE[0]}:${TILE[1]}:(ow-iw)/2:(oh-ih)/2`, path.join(tmp, `${i + 1}.jpg`)]);
    if (r.status !== 0) throw new Error(`ffmpeg could not cut a frame at ${t} s from ${preview}: ${r.stderr.trim().split('\n').pop()}`);
  });
  const r = ffmpeg(['-framerate', '1', '-i', path.join(tmp, '%d.jpg'), '-vf', `tile=2x${Math.ceil(times.length / 2)}:padding=0`, '-frames:v', '1', '-q:v', '3', out]);
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error(`ffmpeg could not make the sheet ${out}: ${r.stderr.trim().split('\n').pop()}`);
  return out;
}

/** A content hash of the frame at second t of a video: a small grey copy, so a re-encode's noise does not matter but a changed picture does. */
export function frameHash(video, t) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-threads', '2', '-ss', String(Math.max(0, t)), '-i', video, '-frames:v', '1', '-vf', 'scale=32:18,format=gray,eq=contrast=1', '-f', 'rawvideo', '-'], { maxBuffer: 1 << 20 });
  if (r.status !== 0 || !r.stdout?.length) throw new Error(`ffmpeg could not read a frame at ${t} s from ${video}: ${String(r.stderr).trim().split('\n').pop()}`);
  // 16 grey levels per pixel
  return crypto.createHash('sha256').update(Buffer.from(Array.from(r.stdout, (v) => v >> 4))).digest('hex').slice(0, 12);
}

const readWords = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));

/** The whole check. ctx: { root, config, file, raw }. Returns { ok, note, errors, warnings, notes, waived, judged, cached }. */
export async function runWordFrames(ctx, { final = false, cache: useCache = true, range = null, say = (l) => console.log(l), call = null, previewFile = null } = {}) {
  const { root, config, file, raw } = ctx;
  if (isRecording(config, root)) throw new Error('OBS is recording; this cuts frames with ffmpeg and would make the recording stutter. Run it after yt rec stop.');
  const vf = voiceFile({ config, root });
  const timing = vf ? loadTiming(config, { voiceFile: vf }) : null;
  if (!timing) return { ok: true, note: 'no real timed voice yet, nothing to check', errors: 0, warnings: 0, notes: 0 };
  const preview = previewFile ?? findPreview({ root, config, file, raw });
  if (!preview) throw new Error('no preview for this cut; run yt cut preview --focus (yt build does)');
  const words = readWords(timing.words);
  const placed = placeVoiceOf({ config, raw }, { timing, words });
  const plan = planWordFrames({ raw, placed, previewBeats: reviewBeats(raw, placed.read), scriptWordTimes }).filter((b) => !range || (b.n >= range[0] && b.n <= range[1]));
  const dir = path.join(config.paths.output, 'wordframes');
  const cacheFile = path.join(dir, 'cache.json');
  let cache = { beats: {} };
  if (useCache && fs.existsSync(cacheFile)) { try { cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch { /* start over */ } }
  const keyed = plan.map((b) => ({ ...b, hash: beatHash(b, b.words.map((w) => frameHash(preview, w.preview))) }));
  const todo = keyed.filter((b) => !cache.beats[b.hash]);
  const callFn = call ?? ((o) => modelCallStep({ config, step: 'wordFrames', root, say, model: CHECK_MODEL, effort: 'high', ...o }).then((r) => r.text));
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-wordframes-'));
  try {
    for (let i = 0; i < todo.length; i += BATCH) {
      const batch = todo.slice(i, i + BATCH);
      const sheets = batch.map((b, k) => makeSheet(preview, b.words.map((w) => w.preview), path.join(dir, `beat-${String(b.n).padStart(3, '0')}.jpg`), path.join(tmp, `${i + k}`)));
      const text = await callFn({ system: SYSTEM, user: batchPrompt(batch), images: sheets });
      const verdicts = parseReply(jsonIn(text));
      for (const b of batch) cache.beats[b.hash] = { n: b.n, verdicts: verdicts.filter((v) => v.beat === b.n) };
      fs.writeFileSync(cacheFile, JSON.stringify(cache, null, 1));
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const flags = keyed.flatMap((b) => findings([b], cache.beats[b.hash]?.verdicts ?? [], { final }).map((f) => ({ ...f, t: b.words[0].tl, where: `beat ${b.n}${b.label ? ` ${b.label}` : ''}` })));
  const beats = raw.beats.map((r, i) => ({ n: i + 1, label: r.label ?? '', allow: [].concat(r.qa?.allow ?? []), why: r.qa?.why ?? '' }));
  const bad = checkWaivers(beats.filter((b) => b.allow.includes(RULE) || b.allow.some((a) => !a)));
  const { flags: kept, waived } = applyWaivers(flags, beats);
  const lines = [...bad.map((b) => ({ ...b, where: `beat ${b.beat}` })), ...kept];
  for (const f of lines) say(`${f.severity === 'error' ? 'error' : f.severity === 'note' ? 'note' : 'warning'}: ${f.where}: ${f.rule}: ${f.evidence}`);
  for (const l of waivedErrorLines(waived)) say(l);
  const count = (s) => lines.filter((f) => f.severity === s).length;
  const res = { ok: count('error') === 0, errors: count('error'), warnings: count('warning'), notes: count('note'), waived: waived.length, judged: todo.length, cached: keyed.length - todo.length, beats: keyed.length };
  say(`yt cut wordframes: ${res.beats} beats, ${res.judged} judged, ${res.cached} cached; ${res.errors} errors, ${res.warnings} warnings, ${res.notes} notes${res.waived ? `, ${res.waived} waived` : ''}; sheets in ${dir}`);
  return res;
}
