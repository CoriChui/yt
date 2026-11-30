// The export a video or a Short may go up with: the one yt export check passed, for the cut list as it is now, unchanged
// since. Read by yt packaging check and yt youtube upload-private.
import fs from 'node:fs';

import { cutStampOf } from '../../roughcut/lib/stamp.mjs';
import { newestExport } from './newest.mjs';
import { exportCheckFile, exportDir, exportRecordProblem, readRecord } from './records.mjs';

/** { problem, record }: the export check's record against the cut list now and the export folder; problem is one line or null. */
export function currentExport({ root, config, raw, file }) {
  let record;
  try {
    record = readRecord(exportCheckFile(config));
  } catch (e) {
    return { problem: `${e.message}; run yt export check`, record: null };
  }
  const st = record?.file && fs.existsSync(record.file) ? fs.statSync(record.file) : null;
  const latest = newestExport(exportDir(config)).file;
  const newest = latest ? { file: latest, mtimeMs: fs.statSync(latest).mtimeMs } : null;
  const problem = exportRecordProblem({
    record, cutHash: cutStampOf({ raw, file, root }), stat: st && { size: st.size, mtimeMs: st.mtimeMs }, newest,
  });
  return { problem, record };
}
