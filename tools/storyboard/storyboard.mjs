#!/usr/bin/env node
// yt storyboard [cut.json]   one real frame per beat with its voice line and timeline time, as an HTML
//                            page and a PNG sheet in <out>/storyboard/, plus the paper edit in the video
//                            folder. Never renders: it works on a half-built cut.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { paperEdit } from '../roughcut/lib/paper.mjs';
import { fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { extractFrames, planFrames } from './lib/frames.mjs';
import { sheetHtml, sheetPng } from './lib/sheet.mjs';

const args = process.argv.slice(2);
const fail = (msg, code = 1) => {
  console.error(`yt storyboard: ${msg}`);
  process.exit(code);
};
if (args.some((a) => a.startsWith('-'))) fail('usage: yt storyboard [cut.json]', 2);

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config, errors } = loadConfig(root);
if (errors.length) fail(errors.join('\n'));
const file = resolve(args[0] ?? join(root, 'cut.json'));
let raw;
try {
  raw = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  fail(`could not read the cut list ${file}: ${e.message}`);
}
let shots = [];
try {
  if (existsSync(join(root, 'motion.json'))) shots = JSON.parse(readFileSync(join(root, 'motion.json'), 'utf8')).shots ?? [];
} catch {}

try {
  const dir = join(config.paths.output, 'storyboard');
  mkdirSync(dir, { recursive: true });
  const plan = planFrames(raw, { config, shots });
  const read = readCut(raw, { config });
  const starts = timelineStarts(read);
  const sb = config.storyboard ?? {};
  const tiles = extractFrames(plan, { dir: join(dir, 'frames'), width: sb.tileWidth ?? 640 }).map((p, i) => ({
    ...p,
    time: fmtTimeline(starts[i].start),
    len: starts[i].end - starts[i].start,
    label: raw.beats[i].label ?? '',
    scene: raw.beats[i].scene ?? '',
    voice: raw.beats[i].voice ?? '',
    evidence: raw.beats[i].evidence ?? '',
  }));
  const base = basename(file, '.json');
  const title = `Storyboard: ${raw.name ?? base}`;
  const html = join(dir, `${base}-storyboard.html`);
  writeFileSync(html, sheetHtml(tiles, { title, htmlDir: dir }));
  const png = join(dir, `${base}-storyboard.png`);
  sheetPng(tiles, png, { columns: sb.columns ?? 3, tileWidth: sb.tileWidth ?? 640, work: join(dir, 'work') });
  const paper = join(root, 'paper-edit.md');
  writeFileSync(paper, paperEdit(raw, { config }));
  const stand = tiles.filter((t) => t.note).length;
  console.log(`storyboard: ${tiles.length} beats, ${fmtTimeline(starts.at(-1).end)} long${stand ? `, ${stand} with a stand-in frame` : ''}`);
  console.log(`  page   ${html}`);
  console.log(`  sheet  ${png}`);
  console.log(`  paper  ${paper}`);
} catch (e) {
  fail(e.message);
}
