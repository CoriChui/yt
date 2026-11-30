// Does the edit have the moments of the last recording? One line for yt build when moments/moments.json is missing or older
// than the last recording yt rec stopped, else null. A video yt rec never recorded says nothing.
import fs from 'node:fs';
import path from 'node:path';

/** When a recording last stopped (ms), from the recorder's log, or null when yt rec never stopped one. */
export function lastStop(stateDir) {
  const log = path.join(stateDir, 'rec.log');
  if (!fs.existsSync(log)) return null;
  const stops = fs.readFileSync(log, 'utf8').split('\n').filter((l) => / rec: recording stopped/.test(l));
  const last = stops.length ? Date.parse(stops.at(-1).split(' ')[0]) : NaN;
  return Number.isFinite(last) ? last : null;
}

export function momentsNote(root, stateDir) {
  const last = lastStop(stateDir);
  if (last === null) return null;
  const st = fs.statSync(path.join(root, 'moments', 'moments.json'), { throwIfNoEntry: false });
  if (!st) return 'this video has a recording but no moments/moments.json; run /yt:moments';
  if (st.mtimeMs < last) return 'moments/moments.json is older than the last recording; run /yt:moments';
  return null;
}
