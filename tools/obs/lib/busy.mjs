// Is something else using OBS right now? There is one OBS and nothing locks it: another session could be
// recording, switching scenes or holding the websocket. Commands that change OBS (start and stop a
// recording, the shot test, switching scenes, setup) keep out then, unless --force; reading commands never do.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import { isRecording } from '../../../hooks/lib/context.mjs';

/** The programs with a websocket connection to OBS, from `lsof -nP -iTCP:<port> -sTCP:ESTABLISHED`. OBS's own end is left out. */
export function obsClients(lsofText, port) {
  const out = [];
  for (const line of String(lsofText).split('\n').slice(1)) {
    const cols = line.trim().split(/\s+/);
    if (cols.length < 9) continue;
    const name = cols.find((c) => c.includes('->'));
    if (!name) continue;
    const [, remote] = name.split('->');
    if (!remote?.endsWith(`:${port}`)) continue; // the local side is the port: OBS's end of a connection
    out.push({ command: cols[0], pid: Number(cols[1]) });
  }
  return out;
}

/** Plain reasons to keep out of OBS; empty when it is free. ownPids: this video's own watchdog and us. */
export function busyReasons({ clients, ownPids = [], recordingOutside }) {
  const out = [];
  for (const c of clients) if (!ownPids.includes(c.pid)) out.push(`another program is connected to OBS: ${c.command} ${c.pid}`);
  if (recordingOutside) out.push('OBS is recording, but no video of ours started it');
  return out;
}

/** The live check. port from obs.url; recordingNow() -> OBS says it records; oursRecording() -> a recording.json of ours counts. */
export async function checkBusy({ port, ownPids, recordingNow, oursRecording, run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }) }) {
  const clients = obsClients(run('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:ESTABLISHED']).stdout ?? '', port);
  const recordingOutside = (await recordingNow()) && !oursRecording();
  return busyReasons({ clients, ownPids, recordingOutside });
}

/**
 * The busy check for one video. watchPid: this video's own watchdog, never someone else. forStop: a
 * recording.json of this video counts as ours even when its watchdog died, so yt rec stop can still stop
 * our own take. recordingNow() -> OBS says it records.
 */
export async function busyFor({ config, root, watchPid = null, forStop = false, recordingFile = null, recordingNow, run }) {
  const port = Number(new URL(config.obs?.url ?? 'ws://localhost:4455').port || 4455);
  const ours = () => isRecording(config, root) || Boolean(forStop && recordingFile && existsSync(recordingFile));
  return checkBusy({ port, ownPids: [process.pid, watchPid].filter(Boolean), recordingNow, oursRecording: ours, ...(run ? { run } : {}) });
}
