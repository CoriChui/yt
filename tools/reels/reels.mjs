#!/usr/bin/env node
// yt reels prep shorts/<name>/cut.json [--from render.mp4] [--at seconds]
//   Writes what the owner needs to post the Short as an Instagram Reel and on TikTok by hand from the phone, into
//   <output>/shorts/<name>/reels/: caption.txt (from the Short's packaging.json), cover.png (a 1080x1920 still from the
//   render) and checklist.md (send the files, the cover, the caption, the AI label when the cut marks synthetic media,
//   music safelisting), then tiktok-caption.txt and tiktok-checklist.md with the same cover. The render is the newest .mp4 or .mov in the Short's export folder, or --from. The cover frame is
//   at --at, else reels.coverAt in packaging.json, else packaging.short.coverAt (timeline seconds).
//   It refuses while the packaging file has problems (yt packaging check). No network, no API, no browser, nothing posted.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { defaultList, listConfig, shortOf } from '../core/lib/short.mjs';
import { newestExport, videoDuration } from '../export/lib/check.mjs';
import { exportDir } from '../export/lib/records.mjs';
import { privacyWords } from '../packaging/lib/check.mjs';
import { checkShortPackaging, SHORT_PACKAGING } from '../packaging/lib/short.mjs';
import { reelsCaption, reelsChecklist, tiktokCaption, tiktokChecklist } from './lib/reels.mjs';

const USAGE = 'usage: yt reels prep shorts/<name>/cut.json [--from render.mp4] [--at seconds]';
const COVER = { width: 1080, height: 1920 };

function fail(msg) {
  console.error(`yt reels: ${msg}`);
  process.exit(1);
}

function readJson(file, what) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`could not read ${what} ${file}: ${e.message}`);
  }
}

function size(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { encoding: 'utf8' });
  if (r.error) fail(`ffprobe not found (brew install ffmpeg): ${r.error.message}`);
  const m = /^(\d+)x(\d+)/.exec(r.stdout.trim());
  if (r.status !== 0 || !m) fail(`ffprobe could not read ${file}: ${r.stderr.trim()}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

function parse(argv) {
  const opts = { from: null, at: null };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--from' || a === '--at') {
      const v = argv[++i];
      if (v === undefined) fail(`${a} needs a value\n${USAGE}`);
      if (a === '--from') opts.from = path.resolve(v);
      else {
        opts.at = Number(v);
        if (!Number.isFinite(opts.at) || opts.at < 0) fail(`--at needs a number of seconds, got "${v}"`);
      }
    } else if (a.startsWith('--')) fail(`unknown option ${a}\n${USAGE}`);
    else pos.push(a);
  }
  return { opts, pos };
}

function prep(argv) {
  const { opts, pos } = parse(argv);
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(e.message);
  }
  if (!root) fail(`run yt reels in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config: base } = loadConfigOrExit(root, 'yt reels');
  const file = pos[0] ? path.resolve(pos[0]) : defaultList(root, process.cwd());
  let s;
  try {
    s = shortOf(file, root);
  } catch (e) {
    fail(e.message);
  }
  if (!s) fail(`${path.relative(root, file)} is not a Short (shorts/<name>/cut.json)\n${USAGE}`);
  const config = listConfig(base, { root, file });
  const pkFile = path.join(s.dir, SHORT_PACKAGING);
  if (!fs.existsSync(pkFile)) fail(`no ${path.relative(root, pkFile)}; write it first (docs/how-to/package-a-short.md)`);
  const doc = readJson(pkFile, 'the Short packaging file');
  const cut = readJson(file, 'the cut list');

  // the caption comes from the packaging file, so the file has to pass first
  const priv = privacyWords(base, { root });
  const problems = checkShortPackaging({ doc, cut, config, privacy: priv.words });
  if (priv.problem) problems.push({ where: 'privacy', message: priv.problem });
  if (problems.length) {
    for (const p of problems) console.log(`  ${p.where}: ${p.message}`);
    fail(`${path.relative(root, pkFile)} has ${problems.length} problem${problems.length > 1 ? 's' : ''}; fix them (yt packaging check) and run this again`);
  }

  const video = opts.from ?? (() => {
    const n = newestExport(exportDir(config));
    if (n.error) fail(`${n.error} (the Short's export folder), or pass --from render.mp4`);
    return n.file;
  })();
  if (!fs.existsSync(video)) fail(`no render at ${video}`);
  const dim = size(video);
  if (dim.width * 16 !== dim.height * 9) fail(`${video} is ${dim.width}x${dim.height}; a Reel needs 9:16 (1080x1920)`);
  const at = opts.at ?? doc.reels?.coverAt ?? config.packaging?.short?.coverAt ?? 1;
  const len = videoDuration(video);
  if (len != null && at >= len) fail(`the cover frame at ${at} s is past the end of the render (${len.toFixed(1)} s); pass --at`);

  const out = path.join(config.paths.output, 'reels');
  fs.mkdirSync(out, { recursive: true });
  const files = { video, cover: path.join(out, 'cover.png'), caption: path.join(out, 'caption.txt') };
  const vf = dim.width === COVER.width ? 'null' : `scale=${COVER.width}:${COVER.height}:flags=lanczos`;
  const r = spawnSync('taskpolicy', ['-c', 'utility', 'ffmpeg', '-v', 'error', '-y', '-threads', '8', '-ss', String(at), '-i', video, '-frames:v', '1', '-vf', vf, files.cover], { encoding: 'utf8' });
  if (r.error || r.status !== 0) fail(`ffmpeg could not cut the cover frame: ${(r.stderr || String(r.error)).trim()}`);
  fs.writeFileSync(files.caption, reelsCaption(doc));
  const checklist = path.join(out, 'checklist.md');
  fs.writeFileSync(checklist, reelsChecklist({ doc, cut, config, files }));
  const tiktok = { ...files, caption: path.join(out, 'tiktok-caption.txt') };
  fs.writeFileSync(tiktok.caption, tiktokCaption(doc));
  const tiktokList = path.join(out, 'tiktok-checklist.md');
  fs.writeFileSync(tiktokList, tiktokChecklist({ doc, cut, config, files: tiktok, at }));

  console.log(`yt reels prep: ${path.relative(root, file)}`);
  console.log(`  render: ${video}`);
  console.log(`  caption: ${files.caption}`);
  console.log(`  cover: ${files.cover} (frame at ${at} s)`);
  console.log(`  checklist: ${checklist}`);
  console.log(`  TikTok caption: ${tiktok.caption}`);
  console.log(`  TikTok checklist: ${tiktokList}`);
  console.log('  nothing posted: the owner posts from the phone');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd !== 'prep') {
  console.error(USAGE);
  process.exit(cmd ? 1 : 0);
}
prep(rest);
