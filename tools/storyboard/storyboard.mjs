#!/usr/bin/env node
// yt storyboard [cut.json]   one real frame per beat with its voice line and timeline time, as an HTML
//                            page and a PNG sheet in <out>/storyboard/, plus the paper edit in the video
//                            folder. Never renders: it works on a half-built cut. Both name the cut's
//                            fingerprint, also kept in <out>/storyboard/<cut>-storyboard.json for approve.
//                            Refused while OBS records (it runs ffmpeg once per beat).
// yt storyboard approve --words "<the owner's words>"   record the owner's yes for the cut as it is now,
//                                                        once its storyboard was made and shown
// yt storyboard approve --clear                          void the newest approval (the undo)
// yt storyboard status                                   approved, stale (with the beats that changed), or not
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { isRecording } from '../../hooks/lib/context.mjs';
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { cutHash } from '../roughcut/lib/cut-hash.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { paperEdit } from '../roughcut/lib/paper.mjs';
import { motionListFor } from '../roughcut/lib/shot-beats.mjs';
import { verifyDir } from '../roughcut/verify.mjs';
import { fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { extractFrames, planFrames } from './lib/frames.mjs';
import { pickFont, sheetHtml, sheetPng } from './lib/sheet.mjs';
import { approvalStatus, approve, clearApproval, readSheetRecord, sheetRecordFile, writeSheetRecord } from './lib/approval.mjs';

const argv = process.argv.slice(2);
const sub = ['approve', 'status'].includes(argv[0]) ? argv[0] : null;
let args = sub ? argv.slice(1) : argv;
const fail = (msg, code = 1) => {
  console.error(`yt storyboard: ${msg}`);
  process.exit(code);
};
const USAGE = 'usage: yt storyboard [cut.json] | approve [cut.json] --words "<the owner\'s words>" | approve --clear | status [cut.json]';
let words = null;
let clear = false;
if (sub === 'approve') {
  const w = args.indexOf('--words');
  clear = args.includes('--clear');
  if (w >= 0) words = String(args[w + 1] ?? '').trim();
  if (clear === Boolean(words) || (w >= 0 && !words)) fail(USAGE, 2);
  // drop the flags and the value after --words (only when there is a --words)
  args = args.filter((a, i) => a !== '--clear' && a !== '--words' && !(w >= 0 && i === w + 1));
}
if (args.some((a) => a.startsWith('-'))) fail(USAGE, 2);

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config, errors } = loadConfig(root);
if (errors.length) fail(errors.join('\n'));
// the undo needs no cut list, so it works when the cut list is broken
if (sub === 'approve' && clear) {
  const c = clearApproval(root);
  console.log(c ? `storyboard: cleared the approval of ${c.at} ("${c.words}")` : 'storyboard: there was no approval to clear');
  process.exit(c ? 0 : 1);
}
const file = resolve(args[0] ?? join(root, 'cut.json'));
let raw;
try {
  raw = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  fail(`could not read the cut list ${file}: ${e.message}`);
}
const motion = motionListFor(file, root);
if (sub === 'approve') {
  try {
    const a = approve(root, raw, words, { config, motion: motion?.list ?? null, record: readSheetRecord(sheetRecordFile(config, file)) });
    console.log(`storyboard: approved cut ${a.hash.slice(0, 8)} with the owner's words "${words}"`);
    console.log('undo: yt storyboard approve --clear');
    process.exit(0);
  } catch (e) {
    fail(e.message);
  }
}
if (sub === 'status') {
  const s = approvalStatus(root, raw, { config, motion: motion?.list ?? null });
  if (s.state === 'broken') fail(s.message);
  if (s.state === 'approved') console.log(`storyboard: approved ${s.approval.at}, "${s.approval.words}"`);
  else if (s.state === 'stale') console.log(`storyboard: not approved any more; changed since ${s.approval.at}: ${s.changed.join(', ')}`);
  else console.log('storyboard: not approved yet');
  process.exit(0);
}

if (isRecording(config, root)) fail('OBS is recording; taking frames would make the recording stutter. Run it after yt rec stop.');
try {
  const dir = join(config.paths.output, 'storyboard');
  mkdirSync(dir, { recursive: true });
  const plan = planFrames(raw, { config, motion });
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
  const hash = cutHash(raw, { motion: motion?.list ?? null });
  const html = join(dir, `${base}-storyboard.html`);
  writeFileSync(html, sheetHtml(tiles, { title, htmlDir: dir, hash }));
  const png = join(dir, `${base}-storyboard.png`);
  sheetPng(tiles, png, { columns: sb.columns ?? 3, tileWidth: sb.tileWidth ?? 640, work: join(dir, 'work'), header: `${title}   Cut ${hash.slice(0, 8)}`, font: pickFont(config) });
  // written last: approve takes it as proof the owner could see this cut
  writeSheetRecord(sheetRecordFile(config, file), hash);
  const paper = join(root, 'paper-edit.md');
  let verify = null;
  try {
    verify = JSON.parse(readFileSync(join(verifyDir(config, file), 'report.json'), 'utf8'));
  } catch {}
  writeFileSync(paper, paperEdit(raw, { config, verify, motion: motion?.list ?? null }));
  const stand = tiles.filter((t) => t.note).length;
  console.log(`storyboard: cut ${hash.slice(0, 8)}, ${tiles.length} beats, ${fmtTimeline(starts.at(-1).end)} long${stand ? `, ${stand} with a note on the frame` : ''}`);
  console.log(`  page   ${html}`);
  console.log(`  sheet  ${png}`);
  console.log(`  paper  ${paper}`);
} catch (e) {
  fail(e.message);
}
