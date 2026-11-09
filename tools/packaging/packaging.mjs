#!/usr/bin/env node
// yt packaging check [cut.json]              the packaging rules on packaging/upload.json, before the owner uploads
// yt packaging chapters [cut.json] [--write]  chapter lines from the cut's scenes; --write puts them in upload.json
//
// packaging/upload.json in the video folder: { title, description: "description.md", thumbnail, thumbnailText,
// chapters, pinned, synthetic: { answer: "yes" | "no", why } }. The description and thumbnail sit next to it.
// The check writes a 320x180 copy of the thumbnail to <output>/packaging/ for the phone-size look. Nothing
// here uploads, publishes or posts: the owner does that.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { chaptersFromCut } from './lib/chapters.mjs';
import { checkPackaging, privacyWords, THUMB } from './lib/check.mjs';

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

function check({ root, config }, argv) {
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
  const problems = checkPackaging({ upload, description, cut: cutOf(root, pos), config, thumbnail, privacy: priv.words });
  if (priv.problem) problems.push({ where: 'privacy', message: priv.problem });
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
COMMANDS[cmd](project(), rest);
