#!/usr/bin/env node
// yt storyboard [cut.json]   one real frame per beat with its voice line and timeline time, as an HTML
//                            page and a PNG sheet in <out>/storyboard/, plus the paper edit in the video
//                            folder. Never renders: it works on a half-built cut. Both name the cut's
//                            fingerprint, also kept in <out>/storyboard/<cut>-storyboard.json for approve.
//                            Refused while OBS records (it runs ffmpeg once per beat). A beat whose `standin` starts
//                            with "new" (a new shot not drawn yet), or a stand-in with no picture, gets a drawn stand-in
//                            tile: its plate dimmed, the shot id and framing, the purpose and the words from the note.
// yt storyboard --built [cut.json]   a contact sheet of the BUILT cut: one frame per beat from the built preview,
//                            the beat number and timeline time on each tile, one image per 12 beats, in
//                            <out>/storyboard/<cut>-built-N.png. For the critic. Never touches the approval.
// yt storyboard --draft [cut.json]   the same, then a draft video of the cut (best picture per beat, a temporary
//                            computer voice) in <out>/storyboard/<cut>-draft.mp4, and the page again with it. A plain
//                            run never makes a draft; it only shows the last one if it still matches the cut.
// yt storyboard approve --words "<the owner's words>"   record the owner's yes for the cut as it is now,
//                                                        once its storyboard was made and shown
// yt storyboard approve --night <night folder> --words "<the owner's standing words>"   an overnight build's approval of the
//                                                        cut it finished, only after an approval of the owner's own; theirs replaces it
// yt storyboard approve --clear                          void the newest approval (the undo)
// yt storyboard status                                   approved, stale (with the beats that changed), or not
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { isRecording } from '../../hooks/lib/context.mjs';
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { cutHash } from '../roughcut/lib/cut-hash.mjs';
import { readCut } from '../roughcut/lib/cut.mjs';
import { decisionsFrom, unreadDecisionLines } from '../roughcut/lib/coverage.mjs';
import { paperEdit, paperFile } from '../roughcut/lib/paper.mjs';
import { listConfig, listDir, shortOf } from '../core/lib/short.mjs';
import { motionListFor } from '../roughcut/lib/shot-beats.mjs';
import { verifyDir } from '../roughcut/verify.mjs';
import { fmtTimeline, timelineStarts } from '../roughcut/lib/timeline.mjs';
import { makeDraft, readDraft, RECORDING_MESSAGE } from './lib/draft.mjs';
import { extractFrames, planFrames } from './lib/frames.mjs';
import { withStandinTiles } from './lib/standin-tile.mjs';
import { builtPlan, builtPreview, builtTiles, chunk, sheetNames } from './lib/built.mjs';
import { pickFont, sheetHtml, sheetPng } from './lib/sheet.mjs';
import { timelinePage } from './lib/timeline-page.mjs';
import { bankFile } from '../voice/lib/bank.mjs';
import { storyboardInputsGate } from '../flow/lib/gates.mjs';
import { draftGap } from '../voice/lib/draft.mjs';
import { resolvePace } from '../core/lib/pace.mjs';
import { approvalStatus, approve, clearApproval, readSheetRecord, sheetRecordFile, writeSheetRecord } from './lib/approval.mjs';

const argv = process.argv.slice(2);
const sub = ['approve', 'status'].includes(argv[0]) ? argv[0] : null;
let args = sub ? argv.slice(1) : argv;
const fail = (msg, code = 1) => {
  console.error(`yt storyboard: ${msg}`);
  process.exit(code);
};
const USAGE = 'usage: yt storyboard [--built | --draft] [cut.json] | approve [cut.json] --words "<the owner\'s words>" [--night <night folder>] | approve --clear | status [cut.json]';
let words = null;
let clear = false;
let night = null;
if (sub === 'approve') {
  const n = args.indexOf('--night');
  if (n >= 0) {
    night = String(args[n + 1] ?? '').trim();
    if (!night || night.startsWith('--')) fail(USAGE, 2);
    args = args.filter((_, i) => i !== n && i !== n + 1);
    const state = join(resolve(night), 'state.json');
    let s = null;
    try { s = JSON.parse(readFileSync(state, 'utf8')); } catch { /* named below */ }
    if (!s) fail(`${night} is not a night folder (no state.json): a night approval is made only during an overnight build`);
    if (s.finished) fail(`the night in ${night} is finished: approvals after it are the owner's`);
    night = resolve(night);
  }
  const w = args.indexOf('--words');
  clear = args.includes('--clear');
  if (w >= 0) words = String(args[w + 1] ?? '').trim();
  if (clear === Boolean(words) || (w >= 0 && !words)) fail(USAGE, 2);
  // drop the flags and the value after --words (only when there is a --words)
  args = args.filter((a, i) => a !== '--clear' && a !== '--words' && !(w >= 0 && i === w + 1));
}
const built = !sub && args.includes('--built');
if (built) args = args.filter((a) => a !== '--built');
const draft = !sub && !built && args.includes('--draft');
if (draft) args = args.filter((a) => a !== '--draft');
if (args.some((a) => a.startsWith('-'))) fail(USAGE, 2);

const root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
if (!root) fail('run it in a video folder (no video.json found)');
const { config: videoConfig } = loadConfigOrExit(root, 'yt storyboard');
// the undo needs no cut list, so it works when the cut list is broken. Without a list it clears the
// video's own approval; with a Short's list (approve --clear shorts/x/cut.json) the Short's.
if (sub === 'approve' && clear) {
  let dir;
  try { dir = args[0] ? listDir(resolve(args[0]), root) : root; } catch (e) { fail(e.message); }
  const c = clearApproval(dir);
  console.log(c ? `storyboard: cleared the approval of ${c.at} ("${c.words}")` : 'storyboard: there was no approval to clear');
  process.exit(c ? 0 : 1);
}
const file = resolve(args[0] ?? join(root, 'cut.json'));
// a Short (shorts/<name>/cut.json) has its own output folder and size, and its approvals live in its own folder
let config;
let approvals;
try {
  config = listConfig(videoConfig, { root, file });
  approvals = listDir(file, root);
} catch (e) {
  fail(e.message);
}
let raw;
try {
  raw = JSON.parse(readFileSync(file, 'utf8'));
} catch (e) {
  fail(`could not read the cut list ${file}: ${e.message}`);
}
const motion = motionListFor(file, root);
if (sub === 'approve') {
  try {
    if (!shortOf(file, root)) {
      const gate = storyboardInputsGate(root, videoConfig);
      if (!gate.ok) fail(`not approved yet. ${gate.message}`);
    }
    const a = approve(approvals, raw, words, { config, motion: motion?.list ?? null, record: readSheetRecord(sheetRecordFile(config, file)), night });
    console.log(night ? `storyboard: night approval of cut ${a.hash.slice(0, 8)} under the owner's standing words "${words}"; the owner's next approval replaces it` : `storyboard: approved cut ${a.hash.slice(0, 8)} with the owner's words "${words}"`);
    console.log('undo: yt storyboard approve --clear');
    if (!shortOf(file, root) && !resolvePace(videoConfig).set) console.log('pace: not picked yet; the shot check uses medium. Ask the owner (yt pace --pick <fast|medium|slow> --because "<why>")');
    process.exit(0);
  } catch (e) {
    fail(e.message);
  }
}
if (sub === 'status') {
  let s;
  try {
    s = approvalStatus(approvals, raw, { config, motion: motion?.list ?? null });
  } catch (e) {
    fail(`${join(approvals, 'storyboard', 'approvals.jsonl')} could not be read (${String(e?.message ?? e).split('\n')[0]})`);
  }
  if (s.state === 'broken') fail(s.message);
  if (s.state === 'approved') console.log(`storyboard: approved ${s.approval.at}, "${s.approval.words}"${s.approval.night ? ` (a night approval by ${s.approval.night}, not the owner's look)` : ''}`);
  else if (s.state === 'stale') console.log(`storyboard: not approved any more; changed since ${s.approval.at}: ${s.changed.join(', ')}`);
  else console.log('storyboard: not approved yet');
  process.exit(0);
}

const note = (m) => console.error(`yt storyboard: ${m}`);
// verify's rows, or null. A broken report is already named on stderr by the story numbers (analyzeCut), so it is
// left out here without a second line.
function readVerify(cfg, cutFile) {
  try {
    const rows = JSON.parse(readFileSync(join(verifyDir(cfg, cutFile), 'report.json'), 'utf8'));
    return Array.isArray(rows) ? rows : null;
  } catch {
    return null;
  }
}
// voice-draft.json, or null: the hint below only asks whether there is one, so a draft that cannot be read counts as none.
function readVoiceDraft(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, 'voice-draft.json'), 'utf8'));
  } catch {
    return null;
  }
}
// scratchpad.md as text, or null. One without a Decisions list is named once: the lane is left out.
function readScratchpad(dir) {
  const f = join(dir, 'scratchpad.md');
  if (!existsSync(f)) return null;
  try {
    const text = readFileSync(f, 'utf8');
    for (const u of unreadDecisionLines(text)) note(`${f} line ${u.line} is not read as a decision: "${u.text}"; write it as - D1 (YYYY-MM-DD HH:MM): what was decided`);
    if (!decisionsFrom(text).length) {
      note(`${f} has no Decisions list; the decisions lane is left out`);
      return null;
    }
    return text;
  } catch (e) {
    note(`${f} could not be read (${e.message.split('\n')[0]}); the decisions lane is left out`);
    return null;
  }
}
// approvalStatus, as of now. An approval file that cannot be read is one line and a 'broken' state, never a crash.
function readApproval(dir, cut, opts) {
  try {
    return approvalStatus(dir, cut, opts);
  } catch (e) {
    const f = join(dir, 'storyboard', 'approvals.jsonl');
    note(`${f} could not be read (${e.message.split('\n')[0]}); the approval line says so`);
    return { state: 'broken', approval: null, changed: [], message: 'the approval could not be read' };
  }
}

if (isRecording(config, root)) fail(RECORDING_MESSAGE);
if (built) {
  try {
    const pv = builtPreview({ config, file, raw, root });
    if (pv.problem) fail(pv.problem);
    const dir = join(config.paths.output, 'storyboard');
    mkdirSync(dir, { recursive: true });
    const sb = config.storyboard ?? {};
    const width = sb.builtTileWidth ?? sb.tileWidth ?? 640;
    const items = extractFrames(builtPlan(raw, { config, previewFile: pv.file }), { dir: join(dir, 'frames'), width });
    const base = basename(file, '.json');
    const parts = chunk(builtTiles(items).map((t) => ({ ...t, compact: true })), sb.sheetBeats ?? 12);
    const names = sheetNames(dir, base, parts.length);
    const hash = cutHash(raw, { motion: motion?.list ?? null, fps: config?.timeline?.fps ?? null });
    parts.forEach((tiles, i) => sheetPng(tiles, names[i], { columns: sb.builtColumns ?? sb.columns ?? 3, tileWidth: width, work: join(dir, `work-built-${i + 1}`), header: `Built cut: ${raw.name ?? base}   Cut ${hash.slice(0, 8)}   beats ${tiles[0].beat} to ${tiles.at(-1).beat}`, font: pickFont(config) }));
    const missing = items.filter((t) => !t.image).length;
    console.log(`storyboard --built: cut ${hash.slice(0, 8)}, ${items.length} beats in ${parts.length} image${parts.length === 1 ? '' : 's'} (${fmtTimeline(timelineStarts(readCut(raw, { config })).at(-1).end)} long)${missing ? `, ${missing} frame(s) could not be taken` : ''}`);
    for (const n of names) console.log(`  sheet  ${n}`);
    process.exit(0);
  } catch (e) {
    fail(e.message);
  }
}
try {
  // the page, made from what is on disk now (the draft included when it is current)
  const buildPage = ({ quiet = false } = {}) => {
    const draftNow = readDraft(config, file);
    const dir = join(config.paths.output, 'storyboard');
    mkdirSync(dir, { recursive: true });
    // a new shot not drawn yet (standin "new ...") or a stand-in with no picture gets a drawn stand-in tile, never an old frame
    const plan = withStandinTiles(planFrames(raw, { config, motion }), { cut: raw, root, config, dir: join(dir, 'standins'), font: pickFont(config) });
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
    const hash = cutHash(raw, { motion: motion?.list ?? null, fps: config?.timeline?.fps ?? null });
    const html = join(dir, `${base}-storyboard.html`);
    // side files, each read here and handed over as plain data. A broken one is one stderr line and is left out.
    const verify = readVerify(config, file);
    const scratchpad = readScratchpad(root);
    const approval = readApproval(approvals, raw, { config, motion: motion?.list ?? null });
    // a timeline that cannot be built is one warning and a page without it; the cards are never lost
    const timeline = timelinePage(raw, { config, file, root, htmlDir: dir, motion: motion?.list ?? null, frames: tiles, verify, approval, scratchpad, draft: draftNow });
    writeFileSync(html, sheetHtml(tiles, { title, htmlDir: dir, hash, timeline }));
    const png = join(dir, `${base}-storyboard.png`);
    sheetPng(tiles, png, { columns: sb.columns ?? 3, tileWidth: sb.tileWidth ?? 640, work: join(dir, 'work'), header: `${title}   Cut ${hash.slice(0, 8)}`, font: pickFont(config) });
    // written last: approve takes it as proof the owner could see this cut
    writeSheetRecord(sheetRecordFile(config, file), hash);
    const paper = paperFile(file, root);
    writeFileSync(paper, paperEdit(raw, { config, verify, motion: motion?.list ?? null }));

    if (quiet) return;
    const stand = tiles.filter((t) => t.note).length;
    const drawn = tiles.filter((t) => t.kind === 'standin-tile').length;
    console.log(`storyboard: cut ${hash.slice(0, 8)}, ${tiles.length} beats, ${fmtTimeline(starts.at(-1).end)} long${stand ? `, ${stand} with a note on the frame` : ''}${drawn ? `, ${drawn} new shot${drawn === 1 ? '' : 's'} drawn as stand-in tiles` : ''}`);
    console.log(`  page   ${html}`);
    console.log(`  sheet  ${png}`);
    console.log(`  paper  ${paper}`);
    const gap = shortOf(file, root) ? null : draftGap(raw, config, readVoiceDraft(root), existsSync(bankFile(config)));
    if (gap) console.log(gap);
    if (!shortOf(file, root) && !resolvePace(videoConfig).set) console.log('  pace   not picked: show the owner fast, medium and slow with your pick (yt pace --pick <level> --because "<why>"); the shot check uses medium until then');
  };
  buildPage();
  if (draft) {
    const r = await makeDraft({ root, config, file, raw, motion }, {});
    for (const n of r.notes) note(n);
    console.log(`draft: ${r.dest}`);
    // once more, so the one command ends with a page that knows the new draft
    buildPage({ quiet: true });
  }
} catch (e) {
  // a cut the reader rejects: the problems, then one line saying where to see them all
  fail(/cut list problems/.test(e.message) && !/yt cut lint/.test(e.message) ? `${e.message.trimEnd()}\n  run yt cut lint` : e.message);
}
