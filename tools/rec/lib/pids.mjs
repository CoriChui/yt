// The watchdog and caffeinate pid files. A pid alone is not proof: after a crash or a reboot the
// system can give the same pid to another program, and stop would kill it. So a pid counts as ours
// only while its command line is the program we started.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import { pidAlive } from './state.mjs';

const PROGRAMS = {
  watch: /(^|\/)rec\.mjs watch$/,
  caffeinate: /^(\S*\/)?caffeinate(\s|$)/,
};

/** True when a `ps -o command=` line is the program of this kind ('watch' or 'caffeinate'). */
export function isOurProcess(command, kind) {
  return PROGRAMS[kind].test(String(command ?? '').trim());
}

export function commandOf(pid) {
  const r = spawnSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout : '';
}

/** The pid in a pid file when that process is alive and is ours, else null. */
export function readOurPid(file, kind, { alive = pidAlive, command = commandOf } = {}) {
  let pid;
  try {
    pid = Number(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  return alive(pid) && isOurProcess(command(pid), kind) ? pid : null;
}
