// Is something else using OBS right now? There is one OBS and nothing locks it: another session could be
// recording, switching scenes or holding the websocket. Commands that change OBS (start and stop a
// recording, the shot test, switching scenes, setup) keep out then, unless --force; reading commands never do.
import { spawnSync } from 'node:child_process';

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
