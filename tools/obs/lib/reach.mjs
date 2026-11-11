// Why OBS can't be reached. Inside a sandbox the port can be blocked while OBS records happily, so
// "not running" is only said when the OBS process is really gone.
import { spawnSync } from 'node:child_process';
import net from 'node:net';

/** One TCP connect: { ok: true } or { ok: false, code } (ECONNREFUSED, EPERM, ..., TIMEOUT). */
export function tcpConnect(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port });
    const done = (r) => {
      clearTimeout(timer);
      sock.destroy();
      resolve(r);
    };
    const timer = setTimeout(() => done({ ok: false, code: 'TIMEOUT' }), timeoutMs);
    sock.once('connect', () => done({ ok: true }));
    sock.once('error', (e) => done({ ok: false, code: e.code ?? 'ERROR' }));
  });
}

/**
 * true, false, or null when it can't tell. macOS names the process "OBS" and pgrep matches case, so the
 * name is matched without case. A pgrep that fails some other way (a sandbox) is "can't tell".
 */
export function obsProcessRunning(run = (cmd, args) => spawnSync(cmd, args)) {
  const r = run('pgrep', ['-xi', 'obs']);
  if (r.error) return null;
  if (r.status === 0) return true;
  if (r.status === 1) return false;
  return null;
}

const MESSAGES = {
  'not-running': 'OBS is not running',
  'websocket-off': 'OBS is running but its websocket server is off (OBS > Tools > WebSocket Server Settings)',
  blocked: "can't reach OBS from here (a sandbox may block the port). This says nothing about whether OBS is recording.",
};

/** { ok: true } or { ok: false, why: 'not-running' | 'websocket-off' | 'blocked', message }. */
export async function reach(url, { connect = tcpConnect, obsRunning = () => obsProcessRunning() } = {}) {
  const u = new URL(url);
  const r = await connect(u.hostname, Number(u.port || 4455));
  if (r.ok) return { ok: true };
  let why;
  const running = obsRunning();
  if (r.code === 'EPERM' || r.code === 'EACCES' || running === null) why = 'blocked';
  else if (running === false) why = 'not-running';
  else why = r.code === 'ECONNREFUSED' ? 'websocket-off' : 'blocked';
  return { ok: false, why, message: MESSAGES[why] };
}
