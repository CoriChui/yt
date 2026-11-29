#!/usr/bin/env node
// yt shipped <video-id or link>   links this video's pitch to the upload (through the scout), writes
//                                  measure/shipped.json, prints when the 48 h and 7 d readings are due. The due times count from the
//                                  video's real publish time (YouTube's snippet.publishedAt, read through the scout's video-detail),
//                                  kept as publishedAt in shipped.json; if it cannot be read, nothing is written.
// yt shipped <id> --no-pitch "<why>"  for a video that never had a scout pitch: no scout call, shipped.json records pitch null and the reason
// yt shipped <id> --trimmed-end <sec>  (or just yt shipped --trimmed-end <sec> once linked) records where a trimmed upload stops, in timeline seconds (trimmedEndAt)
// yt shipped shorts/<name>/cut.json <id>  the same for a Short, in shorts/<name>/measure/shipped.json (no scout link; the long record is never touched).
//                                  Inside shorts/<name>/ the Short is the default. --trimmed-end and --clear take the same path.
// yt shipped --clear              undoes it here (the scout keeps its link until the next yt shipped)
// yt measure [shorts/<name>/cut.json] [--label 48h|7d]  (a Short reads and writes shorts/<name>/measure/, is not ranked, adds no findings)
// yt measure [--label 48h|7d]     reads the upload through the scout's video-detail and keeps the reading in
//                                  measure/<label>.json (views are the live public count from the Data API; analytics numbers keep the day they cover) (a shipped.json with no publishedAt gets it filled in here): numbers, the curve on the timeline, dips and replays by beat,
//                                  and adds its findings (each row tagged with the channel) to <outputBase>/measure-notes.jsonl, shared by all channels. It also adds one row to the channel's
//                                  ranks file; a reading taken more than 24 h after its window (or 12 h before it) is marked late (early) with its real age and is never ranked (channelPaths(config).ranks, measure-ranks.jsonl) (a rerun of the same label replaces it) and prints where the
//                                  video ranks among the channel's own earlier long videos at that label, and whether it is a breakout
// yt measure rank                 prints the whole rank table: every ranked video, and per format the count and median ratio
// yt measure ledger               adds this video's row to the channel's ledger (channelPaths(config).ledger, packaging-ledger.jsonl): the title angle, thumbnail words and hook family
//                                  that shipped, and how it did at 48 h and 7 d (a rerun replaces the row). It only reads files that already exist.
// yt measure propose              groups the findings of every video; a kind seen in two videos is a proposal,
//                                  printed and written to measure/proposals.md. Config is never changed here.
//
// The scout overwrites its tables on every run, so the dated copy lives here, in the video folder (tracked).
// Nothing here uploads or posts; the only network calls are the scout's read-only ones.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { measureClient } from './lib/client.mjs';
import { analyticsThroughFromApi, liveCountsFromApi } from './lib/live.mjs';
import { publishedAtFromApi } from './lib/published.mjs';

import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { defaultList, shortOf } from '../core/lib/short.mjs';
import { fmtTimeline } from '../roughcut/lib/timeline.mjs';
import { scoutArgsError } from '../yt/lib/dispatch.mjs';
import { findingsOf, formatProposals, mergeNotes, proposalsFrom, readNotes } from './lib/proposals.mjs';
import { buildReading, EARLY_BY_HOURS, LABELS, LATE_AFTER_HOURS, WINDOW_HOURS, labelFor, videoIdOf } from './lib/retention.mjs';
import { DEFAULT_CHANNEL, channelPaths, rowChannel, warnLegacyPaths } from '../core/lib/channel.mjs';
import { mergePackagingRow, packagingRow } from './lib/ledger.mjs';
import { ledgerRow, mergeRow, rankLines, rankOf, rankTable, readRows, yearCheck } from './lib/rank.mjs';

const DAY = 864e5;

function fail(tool, msg) {
  console.error(`yt ${tool}: ${msg}`);
  process.exit(1);
}

function project(tool) {
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(tool, e.message);
  }
  if (!root) fail(tool, `run yt ${tool} in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config } = loadConfigOrExit(root, `yt ${tool}`);
  return { root, config };
}

/** Runs a scout recipe (only the ones yt may run) for the folder's channel and returns its stdout. A recipe takes its channel only from --channel, never from the folder. */
export function scout(config, args, tool, hint = '') {
  const bad = scoutArgsError(args);
  if (bad) fail(tool, bad);
  const bin = path.join(config.scout.root, 'bin', 'scout');
  const r = spawnSync(bin, ['--channel', config.channel?.id ?? DEFAULT_CHANNEL, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error) fail(tool, `could not run the scout (${bin}): ${r.error.message}`);
  if (r.status !== 0) fail(tool, `scout ${args[0]} failed: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join('\n')}${hint}`);
  return r.stdout;
}

/**
 * The video's real publish time (an ISO string). First the YouTube Data API with the channel's own login; if that fails, the
 * scout's video-detail (which reads the same field). Fails, saying so, when neither gives it: the link time is never a stand-in.
 * YT_PUBLISH_TIME_NO_API=1 skips the first (the tests use it so they never reach the network).
 */
async function publishedAtOf(config, id, tool) {
  let apiWhy = 'skipped';
  if (process.env.YT_PUBLISH_TIME_NO_API !== '1') {
    try {
      return await publishedAtFromApi(measureClient(config), id);
    } catch (e) {
      apiWhy = e.message;
    }
  }
  if (apiWhy !== 'skipped') console.error(`yt ${tool}: the YouTube Data API did not give the publish time (${apiWhy}); asking the scout`);
  let detail;
  try {
    detail = JSON.parse(scout(config, ['video-detail', id], tool, ''));
  } catch (e) {
    return fail(tool, `could not get the publish time of ${id}: the scout's video-detail did not print JSON (${e.message}). Nothing was written.`);
  }
  if (!Number.isFinite(Date.parse(detail.publishedAt ?? ''))) fail(tool, `could not get the publish time of ${id}: the scout's video-detail gave none (YouTube Data API: ${apiWhy}). Nothing was written.`);
  return detail.publishedAt;
}

/**
 * The live public counts (Data API videos.list statistics) and the last day Analytics covers, read now. Never throws: a count
 * that cannot be read comes back as liveError, in words, and the reading is then not ranked (the analytics view count is
 * never a stand-in). YT_PUBLISH_TIME_NO_API=1 skips the network (the tests); YT_LIVE_COUNTS_FAKE then supplies
 * {"views":..,"likes":..,"comments":..,"analyticsThrough":"YYYY-MM-DD"}, and without it the live count is unavailable.
 */
async function liveOf(config, id, publishedAt) {
  const now = new Date();
  if (process.env.YT_PUBLISH_TIME_NO_API === '1') {
    const fake = process.env.YT_LIVE_COUNTS_FAKE;
    if (!fake) return { live: null, liveError: 'the YouTube Data API was skipped (YT_PUBLISH_TIME_NO_API=1)', analyticsThrough: null };
    const f = JSON.parse(fake);
    return { live: { views: f.views, likes: f.likes ?? null, comments: f.comments ?? null, readAt: now.toISOString() }, liveError: null, analyticsThrough: f.analyticsThrough ?? null };
  }
  let client;
  try {
    client = measureClient(config);
  } catch (e) {
    return { live: null, liveError: e.message, analyticsThrough: null };
  }
  let live = null;
  let liveError = null;
  try {
    live = await liveCountsFromApi(client, id, now);
  } catch (e) {
    liveError = e.message;
  }
  let analyticsThrough = null;
  try {
    analyticsThrough = await analyticsThroughFromApi(client, id, publishedAt, now);
  } catch { /* stays null: printed as unknown */ }
  return { live, liveError, analyticsThrough };
}

function detailOf(config, id, tool) {
  try {
    return JSON.parse(scout(config, ['video-detail', id], tool));
  } catch (e) {
    return fail(tool, `the scout's video-detail did not print JSON: ${e.message}`);
  }
}

/**
 * Where a list's measure records live. The long video's: <root>/measure. A Short's (shorts/<name>/cut.json): its own
 * shorts/<name>/measure, so a Short run can never write the long video's shipped.json or readings.
 */
function measureScope(root, listFile) {
  let short = null;
  try {
    short = shortOf(listFile, root);
  } catch (e) {
    fail('shipped', e.message);
  }
  const dir = short ? path.join(short.dir, 'measure') : path.join(root, 'measure');
  const rel = short ? `shorts/${short.name}/measure` : 'measure';
  return { short, dir, rel, flag: short ? ` shorts/${short.name}/cut.json` : '' };
}

/** Takes a cut.json path out of the args, when one is named; else the list the folder defaults to (a Short inside shorts/<name>/). */
function takeList(root, args) {
  const i = args.findIndex((a) => !a.startsWith('--') && /(^|\/)cut\.json$/.test(a));
  if (i < 0) return defaultList(root, process.cwd());
  return path.resolve(args.splice(i, 1)[0]);
}

const shippedFile = (scope) => path.join(scope.dir, 'shipped.json');
const when = (ms) => new Date(ms).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });

async function shipped({ root, config }, argv) {
  const args = [...argv];
  const scope = measureScope(root, takeList(root, args));
  const file = shippedFile(scope);
  const shown = `${scope.rel}/shipped.json`;
  if (args.length === 1 && args[0] === '--clear') {
    if (!fs.existsSync(file)) fail('shipped', `nothing to clear: no ${shown}`);
    fs.rmSync(file);
    console.log(`cleared ${shown}${scope.short ? '' : '; the scout keeps its link until the next yt shipped'}`);
    return;
  }
  const USAGE = 'usage: yt shipped [shorts/<name>/cut.json] <video id or link> [--no-pitch "<why>"] [--trimmed-end <sec>] | yt shipped [shorts/<name>/cut.json] --trimmed-end <sec> | --clear';
  let trimmedEnd = null;
  const t = args.indexOf('--trimmed-end');
  if (t >= 0) {
    const v = args[t + 1] ?? '';
    trimmedEnd = /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;
    if (!(trimmedEnd > 0)) fail('shipped', `--trimmed-end needs the second of the timeline where the upload stops, as a number of seconds (for 5:40 write 340). ${USAGE}`);
    args.splice(t, 2);
  }
  let noPitch = null;
  const k = args.indexOf('--no-pitch');
  if (k >= 0) {
    noPitch = (args[k + 1] ?? '').trim();
    if (!noPitch || noPitch.startsWith('--')) fail('shipped', `--no-pitch needs the reason it has no scout pitch, in words. ${USAGE}`);
    args.splice(k, 2);
  }
  if (args.length === 0 && trimmedEnd !== null) {
    if (!fs.existsSync(file)) fail('shipped', `no ${shown} to set trimmedEndAt in: run yt shipped${scope.flag} <video id> first`);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), trimmedEndAt: trimmedEnd }, null, 2) + '\n');
    console.log(`set trimmedEndAt ${trimmedEnd} (${fmtTimeline(trimmedEnd)}) in ${shown}; yt measure reads the beats before it`);
    return;
  }
  if (args.length !== 1) fail('shipped', USAGE);
  const id = videoIdOf(args[0]);
  if (!id) fail('shipped', `${args[0]} is not a video id or link`);
  // the publish time first: if it cannot be read, nothing is linked and nothing is written
  const publishedAt = await publishedAtOf(config, id, 'shipped');
  const NO_PITCH_HINT = '\nIf this video never had a scout pitch, link it without one: yt shipped <video id> --no-pitch "<why>"';
  // a Short has no scout pitch of its own, and the scout keeps one link per pitch: linking would overwrite the long video's
  if (scope.short && noPitch === null) noPitch = 'a Short: the scout pitch belongs to the long video';
  if (noPitch === null) {
    const pitch = config.pitch?.id;
    if (!pitch) fail('shipped', `video.json has no pitch.id to link.${NO_PITCH_HINT}`);
    process.stdout.write(scout(config, ['shipped', pitch, id], 'shipped', NO_PITCH_HINT));
  } else {
    console.log(`no scout pitch linked: ${noPitch}`);
  }
  const at = new Date();
  const pub = Date.parse(publishedAt);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // a trim point already recorded for this same video stays unless a new one is given
  let before = {};
  try {
    before = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  const keepTrim = trimmedEnd ?? (before.videoId === id ? before.trimmedEndAt : undefined);
  fs.writeFileSync(file, JSON.stringify({ videoId: id, at: at.toISOString(), publishedAt, ...(keepTrim === undefined ? {} : { trimmedEndAt: keepTrim }), ...(noPitch === null ? {} : { pitch: null, noPitchReason: noPitch }) }, null, 2) + '\n');
  console.log(`wrote ${shown} (${id})`);
  console.log(`published ${when(pub)}; the readings count from then, not from now`);
  for (const [label, name] of [['48h', '48 h'], ['7d', '7 d']]) {
    const due = pub + WINDOW_HOURS[label] * 36e5;
    const lateAt = due + LATE_AFTER_HOURS * 36e5;
    if (at.getTime() > lateAt) console.log(`${name} window passed (it was due ${when(due)}); a reading now is late: kept with its real age, never ranked: yt measure${scope.flag} --label ${label}`);
    else console.log(`${name} reading due ${when(due)}: yt measure${scope.flag} --label ${label} (on time until ${when(lateAt)})`);
  }
  console.log(scope.short ? `undo: yt shipped${scope.flag} --clear` : 'undo: yt shipped --clear');
}

const notesFile = (config) => path.join(config.paths.outputBase, 'measure-notes.jsonl');

function propose({ root, config }) {
  const file = notesFile(config);
  // the file is shared by all channels; this channel's rows only (a row with no channel is agent-devlog's)
  const notes = readNotes(fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').filter((n) => rowChannel(n) === channelOf(config));
  const list = proposalsFrom(notes, config);
  const out = path.join(root, 'measure', 'proposals.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, formatProposals(list, { notes }));
  console.log(`yt measure propose: ${notes.length} findings from ${new Set(notes.map((n) => n.video)).size} videos (${file})`);
  for (const p of list) console.log(`  ${p.text}`);
  if (!list.length) console.log('  no kind is seen in two videos yet: one video\'s dip is a note');
  console.log(`wrote measure/proposals.md; config is not changed: the owner says yes to each proposal`);
}

const channelOf = (config) => config.channel?.id ?? DEFAULT_CHANNEL;
/** One channel data path (ranks or ledger), saying once on stderr when it is still the old one. */
function dataPath(config, key) {
  const paths = channelPaths(config);
  warnLegacyPaths(paths, undefined, [key]);
  return paths[key];
}
const ranksFile = (config) => dataPath(config, 'ranks');

/** The ledger text, or '' when there is no file yet. A bad line stops the command, naming it. */
function readLedger(config) {
  const file = ranksFile(config);
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  try {
    readRows(text);
  } catch (e) {
    fail('measure', `${file}: ${e.message}`);
  }
  return text;
}

function rank({ config }) {
  const file = ranksFile(config);
  const rows = readRows(readLedger(config));
  if (!rows.length) {
    console.log(`no readings in ${file} yet: the ledger starts with the first video measured`);
    return;
  }
  for (const line of rankTable(rows, config.measure.rank, channelOf(config))) console.log(line);
  const year = yearCheck(rows, config.measure.rank, new Date(), channelOf(config));
  if (year) console.log(year);
}

/** The packaging ledger: one row for this video from files that already exist (candidates, the hook pick, the readings). */
function packagingLedger({ root, config }) {
  const read = (rel) => {
    const file = path.join(root, rel);
    if (!fs.existsSync(file)) return null;
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      return fail('measure', `${rel} is not valid JSON (${e.message})`);
    }
  };
  const readings = { '48h': read('measure/48h.json'), '7d': read('measure/7d.json') };
  if (!readings['48h'] && !readings['7d']) fail('measure', 'no measure/48h.json or measure/7d.json: run yt measure first');
  const row = packagingRow({ candidates: read('packaging/candidates.json'), hookPick: read('hook/pick.json'), readings }, { folder: path.basename(root), channel: channelOf(config) });
  const file = dataPath(config, 'ledger');
  let text = '';
  try {
    text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    text = mergePackagingRow(text, row);
  } catch (e) {
    fail('measure', `${file}: ${e.message}`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  console.log(`yt measure ledger: ${row.folder} written to ${file}`);
  console.log(`  title angle ${row.titleAngle ?? '-'}, thumbnail words ${row.thumbnailWords ?? '-'}, hook family ${row.hookFamily ?? '-'}, ${row.lengthSec ?? '-'} s`);
  console.log(`  views at 48 h ${row.views48h ?? '-'}, at 7 d ${row.views7d ?? '-'}, click rate ${row.ctr ?? '-'}, average viewed ${row.averageViewPercentage ?? '-'}%`);
  if (row.missing.length) console.log(`  missing: ${row.missing.join(', ')}`);
}

async function measure(ctx, argv) {
  if (argv[0] === 'ledger') {
    if (argv.length > 1) fail('measure', 'usage: yt measure ledger');
    return packagingLedger(ctx);
  }
  if (argv[0] === 'rank') {
    if (argv.length > 1) fail('measure', 'usage: yt measure rank');
    return rank(ctx);
  }
  if (argv[0] === 'propose') {
    if (argv.length > 1) fail('measure', 'usage: yt measure propose');
    return propose(ctx);
  }
  const { root, config } = ctx;
  let label = null;
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--label') label = argv[++i] ?? '';
    else if (argv[i].startsWith('--')) fail('measure', `unknown option ${argv[i]}`);
    else pos.push(argv[i]);
  }
  if (label !== null && !LABELS.includes(label)) fail('measure', `--label is ${LABELS.join(' or ')}`);
  const cutFile = pos[0] ? path.resolve(pos[0]) : defaultList(root, process.cwd());
  const scope = measureScope(root, cutFile);
  const sf = shippedFile(scope);
  if (!fs.existsSync(sf)) fail('measure', `no ${scope.rel}/shipped.json: run yt shipped${scope.flag} <video id> after the owner uploads`);
  const ship = JSON.parse(fs.readFileSync(sf, 'utf8'));
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(cutFile, 'utf8'));
  } catch (e) {
    fail('measure', `could not read the cut list ${cutFile}: ${e.code === 'ENOENT' ? 'no such file' : e.message}`);
  }
  const detail = detailOf(config, ship.videoId, 'measure');
  if (ship.pitch === null) console.log(`  no scout pitch for this video: ${ship.noPitchReason ?? 'no reason recorded'}; nothing is attributed to a pitch`);
  if (!Number.isFinite(Date.parse(detail.publishedAt ?? ''))) fail('measure', `could not get the publish time of ${ship.videoId}: the scout's video-detail gave none, and the link time is not a stand-in. Nothing was written.`);
  if (ship.publishedAt !== detail.publishedAt) {
    // shipped.json written before publishedAt was kept (or with a wrong one): corrected in place, the link time stays
    fs.writeFileSync(sf, JSON.stringify({ ...ship, publishedAt: detail.publishedAt }, null, 2) + '\n');
    console.log(ship.publishedAt ? `  publish time changed from ${ship.publishedAt} to ${detail.publishedAt} in ${scope.rel}/shipped.json` : `  publish time ${detail.publishedAt} added to ${scope.rel}/shipped.json (it was linked without one; the readings count from it)`);
  }
  const { live, liveError, analyticsThrough } = await liveOf(config, ship.videoId, detail.publishedAt);
  const age = (Date.parse(detail.fetchedAt) - Date.parse(detail.publishedAt)) / 36e5;
  let reading;
  try {
    reading = buildReading(detail, { label: label ?? labelFor(age), shippedAt: ship.at, raw, config, live, liveError, analyticsThrough, trimmedEndAt: Number.isFinite(ship.trimmedEndAt) ? ship.trimmedEndAt : null });
  } catch (e) {
    fail('measure', `could not read the cut list ${cutFile}: ${e.message}`);
  }
  if (reading.trim?.source === 'auto') {
    // remembered, so the next reading and the owner see the same assumption; yt shipped --trimmed-end <sec> replaces it
    fs.writeFileSync(sf, JSON.stringify({ ...JSON.parse(fs.readFileSync(sf, 'utf8')), trimmedEndAt: reading.trim.trimmedEndAt }, null, 2) + '\n');
    console.log(`  assumed: the upload (${fmtTimeline(reading.durationSec)}) is the cut (${fmtTimeline(reading.cutSec)}) with its end trimmed at ${fmtTimeline(reading.trim.trimmedEndAt)}; recorded as trimmedEndAt ${reading.trim.trimmedEndAt} in ${scope.rel}/shipped.json. Wrong? yt shipped${scope.flag} --trimmed-end <sec>`);
  } else if (ship.trimmedEndAt !== undefined && !reading.trim) {
    console.log(`  note: ${scope.rel}/shipped.json has trimmedEndAt ${ship.trimmedEndAt} but it does not apply to this upload (${fmtTimeline(reading.durationSec)}, cut ${fmtTimeline(reading.cutSec)})`);
  }
  const out = path.join(scope.dir, `${reading.label}.json`);
  const replaced = fs.existsSync(out);
  if (replaced && reading.timing !== 'on-time') {
    let before = null;
    try {
      before = JSON.parse(fs.readFileSync(out, 'utf8'));
    } catch {}
    if (before && before.timing !== 'late' && before.timing !== 'early') fail('measure', `${scope.rel}/${reading.label}.json is an on-time reading (taken at ${before.ageHours ?? '?'} h) and this one is ${reading.timing} (${reading.ageHours} h): not replacing it. Nothing was written.`);
  }
  if (replaced && !reading.live) {
    let before = null;
    try {
      before = JSON.parse(fs.readFileSync(out, 'utf8'));
    } catch {}
    if (before?.live) fail('measure', `${scope.rel}/${reading.label}.json has a live view count (${before.live.views}, read ${before.live.readAt}) and this reading has none (${liveError}): not replacing it. Nothing was written.`);
  }
  fs.writeFileSync(out, JSON.stringify(reading, null, 2) + '\n');
  const pct = (x) => (x == null ? '-' : `${(x * 100).toFixed(1)}%`);
  console.log(`yt measure ${reading.label}: "${reading.title}" at ${reading.ageHours} h`);
  if (reading.live) console.log(`  views ${reading.live.views} public, likes ${reading.live.likes ?? '-'}, comments ${reading.live.comments ?? '-'} (live from the Data API, read ${reading.live.readAt})`);
  else console.log(`  live views: not read (${liveError}). This reading has no view count to rank on; the analytics count below is days behind and is not used. Run yt measure${scope.flag} --label ${reading.label} again.`);
  console.log(`  analytics through ${reading.analytics.through ?? 'an unknown day'} (fully processed days only; the live count is ahead of these): views ${reading.analytics.views}, average viewed ${reading.averageViewPercentage}% (${fmtTimeline(reading.averageViewDuration)})`);
  console.log(`  impressions ${reading.impressions.value} (${reading.impressions.partial ? 'partial: ' + reading.impressions.note : `${reading.impressions.days} days`}${reading.impressions.lastDay ? `, reach through ${reading.impressions.lastDay}` : ''}), click rate ${pct(reading.impressions.ctr)}`);
  if (reading.timing !== 'on-time') {
    const w = WINDOW_HOURS[reading.label];
    console.log(reading.timing === 'late'
      ? `  late: the ${reading.label.replace(/^(\d+)/, '$1 ')} window ended at ${w + LATE_AFTER_HOURS} h and this reading is at ${reading.ageHours} h. It is kept with its real age, but it is not ranked and its views are not the ${reading.label.replace(/^(\d+)/, '$1 ')} value`
      : `  early: the ${reading.label.replace(/^(\d+)/, '$1 ')} window opens at ${w - EARLY_BY_HOURS} h and this reading is at ${reading.ageHours} h. It is kept with its real age, but it is not ranked and its views are not the ${reading.label.replace(/^(\d+)/, '$1 ')} value`);
  }
  for (const d of reading.dips) console.log(`  dip at ${d.at}, beat ${d.beat} "${d.label}"${d.shows ? ` (${d.shows})` : ''}: ${d.points} points from ${d.from} to ${d.to}`);
  for (const r of reading.replays) console.log(`  replay at ${r.at}, beat ${r.beat} "${r.label}"${r.peak ? ` (peak: ${r.peak})` : ''}: up ${r.points} points`);
  for (const d of reading.endDrops) console.log(`  end drop at ${d.at}, beat ${d.beat} "${d.label}": ${d.points} points (the end screen; not a finding)`);
  if (!reading.dips.length && !reading.replays.length) console.log(`  no dip over ${config.measure.dipPoints} points and no replay rise`);
  for (const w of reading.warnings) console.log(`  warning: ${w}`);
  console.log(`${replaced ? 'replaced' : 'wrote'} ${scope.rel}/${reading.label}.json`);
  if (scope.short) {
    // a Short is not ranked against the long videos and adds no findings to the shared notes
    console.log('  a Short: not ranked against the channel\'s long videos, and no findings are added to the shared notes');
    return { reading, out };
  }
  // where this video ranks among the channel's own earlier long videos at this label; the ledger is shared by every video
  const ledger = mergeRow(readLedger(config), ledgerRow(reading, { folder: path.basename(root), format: config.format ?? null, channel: channelOf(config) }));
  fs.mkdirSync(path.dirname(ranksFile(config)), { recursive: true });
  fs.writeFileSync(ranksFile(config), ledger);
  const rows = readRows(ledger);
  const mine = rows.find((r) => r.videoId === reading.videoId && r.label === reading.label);
  for (const line of rankLines(mine, rankOf(mine, rows, config.measure.rank), config.measure.rank)) console.log(`  ${line}`);
  const year = yearCheck(rows, config.measure.rank, new Date(), channelOf(config));
  if (year) console.log(`  ${year}`);
  // the findings, for yt measure propose across videos; only when the beats line up with the upload
  if (reading.trim) {
    console.log(`  the upload is the cut with its end trimmed at ${fmtTimeline(reading.trim.trimmedEndAt)} (${reading.trim.source === 'auto' ? 'assumed from the upload length, since no trimmedEndAt was set' : 'trimmedEndAt from shipped.json'}); findings cover the beats before it`);
    for (const b of reading.trim.notInUpload) console.log(`  not in the upload: beat ${b.beat} "${b.label}" (${fmtTimeline(b.start)} to ${fmtTimeline(b.end)})`);
  }
  if (!reading.beatsLineUp) {
    console.log(`no findings noted: the upload and the cut differ by more than 1 s and it is not a clean tail trim, so the beats may not line up (${notesFile(config)} is unchanged)`);
    return { reading, out };
  }
  const findings = findingsOf(reading, { video: config.slug, raw, config });
  const nf = notesFile(config);
  fs.mkdirSync(path.dirname(nf), { recursive: true });
  fs.writeFileSync(nf, mergeNotes(fs.existsSync(nf) ? fs.readFileSync(nf, 'utf8') : '', findings, { video: config.slug, label: reading.label, channel: channelOf(config) }));
  console.log(`noted ${findings.length} finding${findings.length === 1 ? '' : 's'} in ${nf}`);
  return { reading, out };
}

export const COMMANDS = { shipped, measure };

export function main(tool, argv) {
  return COMMANDS[tool](project(tool), argv);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main('measure', process.argv.slice(2));
