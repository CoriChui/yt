#!/usr/bin/env node
// yt export check [file] [--json]   the owner's export from Resolve against the mix targets and the timeline it came from
//
// Without a file it takes the newest .mp4 or .mov in the export folder (export.dir, default <output>/export/). In one pass
// over the file (mixcheck's two ffmpeg scans, no third) it judges: loudness, true peak, range, the loudest 3 s, long
// silences, brief audio dropouts, and clipping (as yt audio mixcheck), the video stream's length against the newest built timeline (more
// than export.lengthTolerance off fails), and the loudness steps between beats (loudness.maxStepLu; null warns on the largest). One ok/warn/fail line each,
// timeline times only, then the summary. Any fail exits 1. The result goes to <output>/build/export-check.json, which
// yt packaging check reads. It refuses while OBS records, for a file with no audio, and with no built timeline on record.
// A Short (yt export check shorts/<name>/cut.json [file], an export file under <output>/shorts/<name>/export, or run inside
// shorts/<name>/) is judged against its own timeline (<output>/shorts/<name>/build/last-timeline.json), looks in its own
// export folder and writes its own export-check.json; the long video's records are never read or written for it.
// It never writes, re-muxes or normalizes the export.
import fs from 'node:fs';
import path from 'node:path';

import { isRecording } from '../../hooks/lib/context.mjs';
import { judgeMix, measureMix } from '../audio/lib/mixcheck.mjs';
import { loadConfigOrExit, resolveProjectRoot } from '../core/lib/project.mjs';
import { defaultList, listConfig, shortOfFile } from '../core/lib/short.mjs';
import { judgeDraft, judgeLength, judgeSkipped, judgeSteps, newestExport, summary, videoDuration } from './lib/check.mjs';
import { exportCheckFile, exportDir, lastTimelineFile, readImportReport, readRecord, timelinePending, writeRecord } from './lib/records.mjs';

const USAGE = 'usage: yt export check [shorts/<name>/cut.json] [export.mp4|mov] [--json]';
const RECORDING = 'OBS is recording; this measures sound with ffmpeg and would make the recording stutter. Run it after yt rec stop.';

function fail(msg) {
  console.error(`yt export: ${String(msg).replace(/\s*\n\s*/g, ' ')}`);
  process.exit(1);
}

function project() {
  let root;
  try {
    root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
  } catch (e) {
    fail(e.message);
  }
  if (!root) fail(`run yt export in a video folder (no video.json in ${process.cwd()} or above)`);
  const { config } = loadConfigOrExit(root, 'yt export');
  return { root, config };
}

const isCutList = (a) => /(^|\/)cut\.json$/.test(a);

/**
 * The config this check runs on. A Short (a named shorts/<name>/cut.json, an export file under its export folder, or
 * the cwd inside shorts/<name>/) gets its own: its timeline record, export folder and check record, so the long
 * video's are neither read nor written. Anything else is the video's config as before.
 */
function listScope(root, config, pos) {
  const named = pos.find(isCutList);
  const rest = pos.filter((a) => !isCutList(a));
  if (named && pos.filter(isCutList).length > 1) fail(USAGE);
  let file = named ? path.resolve(named) : null;
  if (!file && rest[0]) file = shortOfFile(path.resolve(rest[0]), { root, output: config.paths.output });
  if (!file) file = defaultList(root, process.cwd());
  try {
    return { config: listConfig(config, { root, file }), rest };
  } catch (e) {
    return fail(e.message);
  }
}

function check({ root, config: videoConfig }, argv) {
  const json = argv.includes('--json');
  const unknown = argv.filter((a) => a.startsWith('--') && a !== '--json');
  if (unknown.length) fail(`unknown option ${unknown[0]}; ${USAGE}`);
  const scope = listScope(root, videoConfig, argv.filter((a) => !a.startsWith('--')));
  const config = scope.config;
  const pos = scope.rest;
  if (pos.length > 1) fail(USAGE);
  if (isRecording(config, root)) fail(RECORDING);
  let timeline;
  try {
    timeline = readRecord(lastTimelineFile(config));
  } catch (e) {
    fail(e.message);
  }
  if (!timeline) fail(`no built timeline on record (${lastTimelineFile(config)}); run yt build first`);
  const pending = timelinePending(timeline, readImportReport(timeline));
  if (pending) fail(pending);
  let file;
  if (pos[0]) {
    file = path.resolve(pos[0]);
    if (!fs.existsSync(file)) fail(`no such file: ${file}`);
  } else {
    const pick = newestExport(exportDir(config));
    if (pick.error) fail(pick.error);
    file = pick.file;
  }
  const a = config.audio;
  let m;
  try {
    m = measureMix(file, a, a.mixcheck);
  } catch (e) {
    fail(e.message);
  }
  const checks = judgeMix(m, a, a.mixcheck);
  // a draft timeline (yt build --draft) is checked as usual, but never passes, so packaging never takes it
  if (timeline.draft) checks.unshift(judgeDraft(timeline));
  // steps left out of a build on the owner's words are listed, not passed over
  if (timeline.skipped?.steps?.length) checks.unshift(judgeSkipped(timeline));
  if (!m.silent) {
    checks.push(judgeLength(videoDuration(file) ?? m.duration, timeline, config.export?.lengthTolerance));
    checks.push(judgeSteps(m.frames, timeline, config.loudness?.maxStepLu ?? null, config.loudness?.windowSec ?? 3));
  }
  const pass = !checks.some((c) => c.level === 'fail');
  const st = fs.statSync(file);
  writeRecord(exportCheckFile(config), {
    file, size: st.size, mtimeMs: st.mtimeMs, cutHash: timeline.cutHash, timelineName: timeline.timelineName, ...(timeline.draft ? { draft: true } : {}),
    pass, warnings: checks.filter((c) => c.level === 'warn').length, checkedAt: new Date().toISOString(), checks,
  });
  if (json) {
    console.log(JSON.stringify({ file, pass, timeline: timeline.timelineName, checks: checks.map(({ text, ...c }) => c) }, null, 2));
  } else {
    for (const c of checks) console.log(`${c.level.padEnd(4)}  ${c.text}`);
    console.log(summary({ checks, file, timelineName: timeline.timelineName }));
  }
  process.exitCode = pass ? 0 : 1;
}

const COMMANDS = { check };

const [cmd, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(COMMANDS, cmd ?? '')) {
  console.error(USAGE);
  process.exit(cmd ? 1 : 0);
}
COMMANDS[cmd](project(), rest);
