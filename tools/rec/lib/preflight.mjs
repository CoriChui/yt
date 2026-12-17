// rec preflight: everything that must be true before an on-camera step. Each check reads the world
// through `d`, so the whole list can be tested with fakes. Returns [{ name, ok, detail }] in order.
import path from 'node:path';

import { extraFloating } from './session.mjs';

/**
 * d: { recordStatus(), now() ms, sleep(ms), watchPid(), checkCapture() -> { scene, state }, audio() ->
 * problems, layout() -> parsed layout or null, session, agentPanes, paneRunsSomething(name) -> bool|null,
 * paneCasting(name) -> bool, wall?() -> { ok, detail }, heavyJobs() -> [{ comm, cpu }], freeGb(), minFreeGb, speedMin, caffeinateAlive() }.
 * opts: { allow, ignorePrefix } for floating panes (yt rec preflight --allow-floating, --ignore-floating).
 */
export async function runPreflight(d, opts = {}) {
  const out = [];
  const check = (name, ok, detail = '', warn = false) => out.push({ name, ok: Boolean(ok), detail, ...(warn ? { warn: true } : {}) });

  const st = await d.recordStatus();
  check('OBS is recording', st.outputActive, st.outputActive ? st.outputTimecode : 'run: yt rec start');
  if (st.outputActive) {
    const t0 = d.now();
    await d.sleep(3000);
    const ratio = ((await d.recordStatus()).outputDuration - st.outputDuration) / Math.max(1, d.now() - t0);
    check('recording at full speed', ratio >= d.speedMin, `${Math.round(ratio * 100)}%`);
  }
  const watch = d.watchPid();
  check('watchdog running', watch, watch ? '' : 'run: yt rec start');
  const live = await d.checkCapture();
  if (live.state === 'no window yet') check('capture live (not stalled)', true, `${live.scene}: window not open yet (--wait-window), open it before the shot`, true);
  else check('capture live (not stalled)', live.state !== 'stalled, recreated', `${live.scene}: ${live.state}`);
  const audio = await d.audio();
  check('OBS audio for the live scene', audio.length === 0, audio.join('; '));

  const layout = d.layout();
  check('recording session running', layout, layout ? d.session : `no zellij session ${d.session}: run yt session start`);
  for (const name of d.agentPanes) {
    // by process: zellij names the pane's own command (node running yt session pane), not asciinema
    const casting = d.paneCasting(name);
    check(`${name} pane records a terminal cast`, casting, casting ? '' : `no asciinema cast for the ${name} pane: start the session with yt session start`);
    const running = d.paneRunsSomething(name);
    check(`${name} agent running in its pane`, running === true, running ? '' : `start the agent in the ${name} pane`);
  }
  const loose = (layout?.floatingNames ?? []).filter((n) => d.agentPanes.includes(n));
  check('agent panes in the layout', layout && loose.length === 0, loose.length ? `${loose.join(', ')} floating: the watchdog puts it back within 10 s` : '');
  const extra = layout ? extraFloating(layout, opts) : 1;
  const relaxed = opts.allow || opts.ignorePrefix ? ` beyond ${[opts.allow ? `${opts.allow} allowed` : '', opts.ignorePrefix ? `${opts.ignorePrefix}* panes` : ''].filter(Boolean).join(' and ')}` : '';
  check(`no floating pane on screen${relaxed}`, layout && extra === 0, layout && extra ? 'exit the shell (hiding it brings it back with the next floating pane)' : '');

  const heavy = await d.heavyJobs();
  check('no heavy jobs outside the recording', heavy.length === 0, heavy.map((p) => `${path.basename(p.comm)} ${Math.round(p.cpu)}%`).join(', '));
  const free = d.freeGb();
  check('disk space for recording', free > d.minFreeGb, `${Math.round(free)} GB free`);
  // only for a video that turns the wall on (wall.enabled)
  if (d.wall) {
    const w = d.wall();
    check('the wall holds (tested since its settings changed)', w.ok, w.detail);
  }
  // the title and thumbnail candidates are checked and the owner has picked (a folder from before candidates only warns)
  if (d.candidates) {
    const c = d.candidates();
    check('packaging candidates checked and picked', c.ok, c.detail, c.warn);
  }
  const awake = d.caffeinateAlive();
  check('Mac kept awake (caffeinate)', awake, awake ? '' : 'run: yt rec start');
  return out;
}

/** The printed lines for preflight results: `ok  `, `warn` or `FAIL` first, then the closing line. A warning does not count as a failure. */
export function preflightLines(results) {
  const failed = results.filter((r) => !r.ok);
  const lines = results.map((r) => `${r.ok ? (r.warn ? 'warn' : 'ok  ') : 'FAIL'}  ${r.name}${r.detail ? `  (${r.detail})` : ''}`);
  lines.push(failed.length ? `preflight: ${failed.length} failed. Fix these before going on camera.` : 'preflight: all clear');
  return lines;
}
