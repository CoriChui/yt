// The records behind yt export check. `yt cut timeline` writes <output>/build/last-timeline.json for the main cut (the
// timeline's name, its length in whole frames, each beat's place on it and the cut stamp). `yt export check` writes
// <output>/build/export-check.json (pass or fail, the file's path, size and mtime, the cut stamp), and `yt packaging check`
// reads it. The owner exports into export.dir (default <output>/export/).
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { judgeReport, parseReport } from '../../roughcut/lib/resolve-click.mjs';

/** The folder the owner exports into: export.dir, relative to the video's output folder unless absolute. */
export const exportDir = (config) => path.resolve(config.paths.output, expandHome(config.export?.dir ?? 'export'));
export const lastTimelineFile = (config) => path.join(config.paths.output, 'build', 'last-timeline.json');
export const exportCheckFile = (config) => path.join(config.paths.output, 'build', 'export-check.json');

const round3 = (n) => Math.round(n * 1000) / 1000;

/**
 * The record of a built timeline. beatFrames: each beat's length in whole frames, as the timeline lays them. imported:
 * false when the timeline is built but not yet in Resolve (the build writes it so; the import marks it), left out on an
 * older record. report: the Resolve import report the menu script writes, which also shows an import done by hand.
 */
export function timelineRecord({ timelineName, fps, beatFrames, labels = [], cutHash, list, now = new Date(), imported, report, draft = false }) {
  let at = 0;
  const beats = beatFrames.map((f, i) => {
    const b = { n: i + 1, label: labels[i] ?? '', start: round3(at / fps), end: round3((at + f) / fps) };
    at += f;
    return b;
  });
  return {
    timelineName, fps, frames: at, totalSec: round3(at / fps), beats, cutHash, list, builtAt: now.toISOString(),
    ...(imported === undefined ? {} : { imported }), ...(report ? { report } : {}), ...(draft ? { draft: true } : {}),
  };
}

/**
 * Marks last-timeline.json imported when it is the record of timelineName. actual: the name Resolve gave it, when the
 * import renamed it because Resolve already had that name; the record then takes it and keeps the built one as builtName.
 * Returns whether it did.
 */
export function markTimelineImported(config, timelineName, now = new Date(), actual = null) {
  const file = lastTimelineFile(config);
  const rec = readRecord(file);
  if (!rec || rec.timelineName !== timelineName) return false;
  const renamed = actual && actual !== timelineName ? { timelineName: actual, builtName: timelineName } : {};
  writeRecord(file, { ...rec, ...renamed, imported: true, importedAt: now.toISOString() });
  return true;
}

/**
 * Why the export check cannot use the timeline record yet, or null. A record marked imported: false is pending until it is
 * marked, or until the import report (report: { text, mtimeMs } or null) is a clean import of that timeline written after
 * the build (the owner ran the menu script by hand). A record with no flag predates this and counts as imported.
 */
export function timelinePending(rec, report) {
  if (rec?.imported !== false) return null;
  if (report && report.mtimeMs >= Date.parse(rec.builtAt ?? 0)) {
    const r = parseReport(report.text);
    // a renamed import (Resolve already had the name) is still the import of this timeline
    const ofThis = r.timeline === rec.timelineName || r.renamedFrom === rec.timelineName;
    if (ofThis && !judgeReport(r, { expected: rec.timelineName }).length) return null;
  }
  return `the newest built timeline "${rec.timelineName}" is not in Resolve yet (its import is pending); import it (yt build --resolve, or Workspace > Scripts in Resolve), export it and ${RUN}`;
}

/** The import report next to a record, as timelinePending reads it, or null. */
export function readImportReport(rec) {
  if (!rec?.report || !fs.existsSync(rec.report)) return null;
  return { text: fs.readFileSync(rec.report, 'utf8'), mtimeMs: fs.statSync(rec.report).mtimeMs };
}

/** A JSON record, or null when the file is missing. An unreadable one is a plain Error naming the file. */
export function readRecord(file) {
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`could not read ${file}: ${e.message}`);
  }
}

export function writeRecord(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

const RUN = 'run yt export check';

/**
 * What stops packaging on the export check's record, or null for a fresh pass. record: export-check.json (null when there
 * is none); cutHash: the stamp of the cut list now; stat: { size, mtimeMs } of the checked file now, or null when it is
 * gone; newest: the newest export in the export folder as { file, mtimeMs }, or null. Only an export newer than the
 * checked file was at check time counts, so a checked file outside the folder, or older files in it, are fine. Every
 * problem ends with the one command to run.
 */
export function exportRecordProblem({ record, cutHash, stat, newest = null }) {
  if (!record) return `no export check on record; export the timeline from Resolve into the export folder and ${RUN}`;
  if (record.draft) return `the checked export is of the draft timeline "${record.timelineName}", which never counts as final; build without --draft (yt build --resolve), export that timeline and ${RUN}`;
  if (!record.pass) return `the last export check failed (${record.file}); fix it in Resolve, export again and ${RUN}`;
  if (record.cutHash !== cutHash) return `the export was checked for an older cut (the cut list changed since); build, export the new timeline and ${RUN}`;
  if (!stat) return `the checked export ${record.file} is gone; ${RUN}`;
  if (stat.size !== record.size || stat.mtimeMs !== record.mtimeMs) return `${record.file} changed since it was checked; ${RUN}`;
  if (newest && newest.mtimeMs > record.mtimeMs && path.resolve(newest.file) !== path.resolve(record.file)) return `a newer export ${newest.file} is not checked; ${RUN}`;
  return null;
}
