#!/usr/bin/env node
// yt packaging check [cut.json]              the packaging rules on packaging/upload.json, before the owner uploads
// yt packaging chapters [cut.json] [--write]  chapter lines from the cut's scenes; --write puts them in upload.json
//
// packaging/upload.json in the video folder: { title, description: "description.md", thumbnail, thumbnailText,
// chapters, pinned, synthetic: { answer: "yes" | "no", why } }. The description and thumbnail sit next to it.
// The check reads the text off the thumbnail image (tools/roughcut/lib/ocr.mjs) and holds it to the same rules.
// Once the voice is timed (yt audio retime), the spoken disclosure is placed where its words are said.
// A cut with Epidemic Sound subscription music gets a note with the publishing condition (a problem only after
// audio.music.subscriptionUntil). The check writes a 320x180 copy of the thumbnail to <output>/packaging/ for the
// phone-size look. Nothing here uploads, publishes or posts: the owner does that.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { loadTiming, matchSpans } from '../audio/lib/retime.mjs';
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { ocrImages } from '../roughcut/lib/ocr.mjs';
import { voiceFile } from '../roughcut/lib/voice-mix.mjs';
import { chaptersFromCut } from './lib/chapters.mjs';
import { readMediaDates } from '../roughcut/lib/footage-dates.mjs';
import { checkPackaging, musicCheck, privacyWords, THUMB } from './lib/check.mjs';
import { loadMusicIndex, musicLibrary } from '../audio/lib/music-library.mjs';

const USAGE = 'usage: yt packaging check [cut.json] | chapters [cut.json] [--write]';
const TEMPLATE = 'templates/project/packaging/upload.json';

function fail(msg) {
  console.error(`yt packaging: ${msg}`);
  process.exit(1);
}

function project() {
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(e.message);
  }
  if (!root) fail(`run yt packaging in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config, errors } = loadConfig(root);
  for (const e of errors) console.error(`yt packaging: config problem, defaults used: ${e}`);
  return { root, config };
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`could not read ${what} ${file}: ${e.message}`);
  }
}

const cutOf = (root, pos) => readJson(path.resolve(pos[0] ?? path.join(root, 'cut.json')), 'the cut list');
const uploadFile = (root) => path.join(root, 'packaging', 'upload.json');

/** { width, height } of an image, or null when it is missing. */
function imageSize(file) {
  if (!fs.existsSync(file)) return null;
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' });
  if (r.error) fail(`ffprobe not found (brew install ffmpeg): ${r.error.message}`);
  const m = /^(\d+)x(\d+)/.exec(r.stdout.trim());
  if (r.status !== 0 || !m) fail(`ffprobe could not read the thumbnail ${file}: ${r.stderr.trim()}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

/** The text lines on the thumbnail image (the same on-device OCR the QA gate uses): { lines, problem }. */
async function thumbnailText(file, config) {
  try {
    return { lines: (await ocrImages([file], { jobs: 1, cacheDir: config.paths.cacheDir })).get(file) ?? [], problem: null };
  } catch (e) {
    return { lines: null, problem: `could not read the text on the image: ${e.message}` };
  }
}

/** The timed voice for the disclosure check, once yt audio retime has run: { voice, problem }. */
function timedVoice(root, config, raw) {
  try {
    const t = loadTiming(config, { voiceFile: voiceFile({ root, config }) });
    if (!t) return { voice: null, problem: null };
    let words = null;
    try {
      words = t.words ? JSON.parse(fs.readFileSync(t.words, 'utf8')) : null;
    } catch {
      words = null;
    }
    return { voice: { spans: matchSpans(raw, t.spans, { config }), words, lead: t.lead ?? config.audio.lead, tail: t.tail ?? config.audio.tail }, problem: null };
  } catch (e) {
    return { voice: null, problem: e.message };
  }
}

async function check({ root, config }, argv) {
  const pos = argv.filter((a) => !a.startsWith('--'));
  const file = uploadFile(root);
  if (!fs.existsSync(file)) fail(`no packaging/upload.json in ${root}; start from the foundation's ${TEMPLATE}`);
  const upload = readJson(file, 'the upload answers');
  const dir = path.dirname(file);
  const descFile = path.resolve(dir, upload.description ?? 'description.md');
  const description = fs.existsSync(descFile) ? fs.readFileSync(descFile, 'utf8') : null;
  const thumbFile = path.resolve(dir, upload.thumbnail ?? 'thumbnail.png');
  const thumbnail = imageSize(thumbFile);
  const priv = privacyWords(config, { root });
  const ocr = thumbnail ? await thumbnailText(thumbFile, config) : { lines: null, problem: null };
  const raw = cutOf(root, pos);
  const timed = timedVoice(root, config, raw);
  const problems = checkPackaging({ upload, description, cut: raw, config, thumbnail, privacy: priv.words, thumbnailOcr: ocr.lines, voice: timed.voice, footageDates: readMediaDates(raw, config) });
  if (priv.problem) problems.push({ where: 'privacy', message: priv.problem });
  if (ocr.problem) problems.push({ where: 'thumbnail image', message: ocr.problem });
  if (timed.problem) problems.push({ where: 'voice', message: timed.problem });
  // subscription music: a note that does not block, and a problem once audio.music.subscriptionUntil has passed
  // a missing or unreadable index is a note too, so the check never passes music it could not look at
  const notes = [];
  if (Array.isArray(raw.music) && raw.music.length) {
    let entries = null;
    let why;
    try {
      entries = loadMusicIndex(musicLibrary(config))?.entries ?? null;
    } catch (e) {
      why = `the music index could not be read (${e.message})`;
    }
    const music = musicCheck({ cut: raw, config, entries, today: new Date(), base: root, ...(why ? { why } : {}) });
    notes.push(...music.notes);
    problems.push(...music.problems);
  }
  // the phone check: the thumbnail at the size a phone shows it
  let small = null;
  if (thumbnail) {
    small = path.join(config.paths.output, 'packaging', 'thumbnail-320x180.png');
    fs.mkdirSync(path.dirname(small), { recursive: true });
    const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', thumbFile, '-vf', `scale=${THUMB.width / 4}:${THUMB.height / 4}:flags=lanczos`, '-frames:v', '1', small], { encoding: 'utf8' });
    if (r.error || r.status !== 0) fail(`ffmpeg could not make the phone-size thumbnail: ${(r.stderr || String(r.error)).trim()}`);
  }
  console.log(`yt packaging check: ${path.relative(root, file)}`);
  for (const p of problems) console.log(`  ${p.where}: ${p.message}`);
  for (const n of notes) console.log(`  note: ${n}`);
  if (small) console.log(`  phone-size thumbnail: ${small}`);
  if (problems.length) {
    console.log(`  ${problems.length} problem${problems.length > 1 ? 's' : ''}: fix them and run yt packaging check again`);
    process.exit(1);
  }
  console.log('  passed: the owner may upload (agents never do)');
}

function chapters({ root, config }, argv) {
  const write = argv.includes('--write');
  const unknown = argv.filter((a) => a.startsWith('--') && a !== '--write');
  if (unknown.length) fail(`unknown option ${unknown[0]}\n${USAGE}`);
  const pos = argv.filter((a) => !a.startsWith('--'));
  const r = chaptersFromCut(cutOf(root, pos), { config });
  console.log(r.lines.join('\n'));
  for (const p of r.problems) console.log(`  problem: ${p}`);
  if (!write) return;
  if (r.problems.length) fail('not written: fix the scenes above first');
  const file = uploadFile(root);
  if (!fs.existsSync(file)) fail(`no packaging/upload.json in ${root}; start from the foundation's ${TEMPLATE}`);
  const upload = readJson(file, 'the upload answers');
  fs.writeFileSync(file, JSON.stringify({ ...upload, chapters: r.lines }, null, 2) + '\n');
  console.log(`wrote ${r.lines.length} chapters to packaging/upload.json`);
  console.log('undo: git checkout packaging/upload.json');
}

const COMMANDS = { check, chapters };

const [cmd, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, cmd ?? '')) {
  console.error(USAGE);
  process.exit(cmd ? 1 : 0);
}
await COMMANDS[cmd](project(), rest);
