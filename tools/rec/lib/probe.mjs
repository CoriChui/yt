// The parts of rec that look at the real machine: OBS source screenshots, macOS window screenshots,
// ps, zellij, df. Everything here is passed into preflight and the watchdog, which hold the logic.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';

import { ObsError, repointWindow, windowRegex } from '../../obs/lib/obs.mjs';
import { listWindows } from '../../obs/lib/pidwindow.mjs';
import { readTargets, targetWindow } from '../../obs/lib/target.mjs';
import { statePaths } from './state.mjs';
import { sessionName } from '../../session/lib/session.mjs';
import { heavyOutsiders, paneIds, parseLayout } from './session.mjs';
import { RATE_WINDOW_MS, pictureRates } from './watch.mjs';

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const sh = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', timeout: 10_000 });

/** The window's bounds on screen as "x,y,w,h" (CoreGraphics, via JavaScript for Automation), or null. */
function windowBounds(id) {
  const js = `ObjC.import('CoreGraphics'); const l = ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionIncludingWindow, ${Number(id)})).js; if (!l.length) ''; else { const b = l[0].js.kCGWindowBounds.js; [b.X.js, b.Y.js, b.Width.js, b.Height.js].map(Math.round).join(','); }`;
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', js], { encoding: 'utf8', timeout: 5000 });
  const out = (r.stdout ?? '').trim();
  return /^-?\d+,-?\d+,\d+,\d+$/.test(out) ? out : null;
}

/** screencapture arguments for a window: the window itself, or the screen area it covers (shot: 'region'). */
export function shotArgs(id, cfg, file, bounds = windowBounds) {
  if (cfg?.shot === 'region') {
    const b = bounds(id);
    return b ? ['-x', `-R${b}`, '-t', 'png', file] : null;
  }
  return ['-x', '-o', `-l${id}`, '-t', 'png', file];
}

function windowPrint(id, cfg) {
  const file = `${os.tmpdir()}/yt-rec-${process.pid}.png`;
  const args = shotArgs(id, cfg, file);
  if (!args) return null;
  const r = spawnSync('screencapture', args);
  if (r.status !== 0 || !fs.existsSync(file)) return null;
  const print = sha(fs.readFileSync(file));
  fs.rmSync(file, { force: true });
  return print;
}

/** Same as windowPrint, without blocking the event loop (so OBS can be polled at the same time). */
function windowPrintAsync(args, file) {
  return new Promise((resolve) => {
    if (!args) return resolve(null);
    const p = spawn('screencapture', args, { stdio: 'ignore' });
    p.on('error', () => resolve(null));
    p.on('close', (code) => {
      let print = null;
      if (code === 0 && fs.existsSync(file)) print = sha(fs.readFileSync(file));
      fs.rmSync(file, { force: true });
      resolve(print);
    });
  });
}

const ereEscape = (s) => String(s).replace(/[.[\]()*+?{}|^$\\]/g, '\\$&');

/**
 * The pgrep -f pattern for a pane's cast: asciinema recording with the pane's title into this video's
 * casts folder. zellij reports the pane's own process (node, which runs yt session pane), so the cast
 * is found by its process instead. Scoped to the folder, so another video's pane of the same name
 * doesn't count.
 */
export function castPattern(name, castsDir) {
  return `asciinema rec .*--title ${ereEscape(name)} .*${ereEscape(castsDir)}/`;
}

/** Everything preflight, check and the watchdog read from the machine, for one video's config. */
export function makeProbe(config, obs, root) {
  const castsDir = join(root, 'casts');
  const castPid = (name) => sh('pgrep', ['-f', castPattern(name, castsDir)]).stdout?.trim().split('\n')[0] || null;
  const session = sessionName(config);
  const agentPanes = (config.recording?.panes ?? []).filter((p) => p.agent).map((p) => p.name);
  const shot = (cfg) => ['GetSourceScreenshot', { sourceName: cfg.input, imageFormat: 'png', imageWidth: 320 }];

  const layout = () => {
    const r = sh('zellij', ['-s', session, 'action', 'dump-layout']);
    return r.status === 0 ? parseLayout(r.stdout) : null;
  };
  const zellijServerPid = () => Number(sh('pgrep', ['-f', `zellij --server .*${session}`]).stdout?.trim().split('\n')[0]) || null;
  const pf = config.recording?.preflight ?? {};

  return {
    session,
    agentPanes,
    layout,
    /** Agent panes that became floating (a stray key) go back into the layout. Returns their names. */
    reembed(l) {
      const out = (l?.floatingNames ?? []).filter((n) => agentPanes.includes(n));
      if (!out.length) return [];
      const ids = paneIds(sh('zellij', ['-s', session, 'action', 'list-panes']).stdout ?? '');
      return out.filter((name) => ids[name] && sh('zellij', ['-s', session, 'action', 'toggle-pane-embed-or-floating', '-p', ids[name]]).status === 0);
    },
    /** Heavy processes outside the recording, seen in two samples 2 s apart (a short spike doesn't count). */
    async heavyJobs() {
      const keepRoots = [zellijServerPid()].filter(Boolean);
      const sample = () => heavyOutsiders(sh('ps', ['-A', '-o', 'pid=,ppid=,%cpu=,comm=']).stdout ?? '', { keepRoots, limit: pf.heavyCpu ?? 150, ignore: pf.heavyIgnore });
      const first = sample();
      if (!first.length) return [];
      await new Promise((r) => setTimeout(r, 2000));
      const again = new Set(sample().map((p) => p.pid));
      return first.filter((p) => again.has(p.pid));
    },
    /** Is the pane's asciinema cast running? */
    paneCasting: (name) => Boolean(castPid(name)),
    /** Is an agent (or anything) running inside the pane's cast, beyond the plain shell? */
    paneRunsSomething(name) {
      const rec = castPid(name);
      if (!rec) return null;
      const shells = sh('pgrep', ['-P', rec]).stdout.trim().split('\n').filter(Boolean);
      return shells.some((pid) => sh('pgrep', ['-P', pid]).stdout.trim() !== '');
    },
    freeGb() {
      const dir = fs.existsSync(config.paths.outputBase) ? config.paths.outputBase : os.homedir();
      return Number(sh('df', ['-k', dir]).stdout?.trim().split('\n')[1]?.split(/\s+/)[3] ?? 0) / 1024 / 1024;
    },
    async sample(cfg) {
      const [{ inputSettings }, img] = await obs([['GetInputSettings', { inputName: cfg.input }], shot(cfg)]);
      return { win: inputSettings.window ? windowPrint(inputSettings.window, cfg) : null, obs: sha(img.imageData) };
    },
    /** Distinct pictures a second over a few seconds: what OBS gives and what macOS shows for the window. */
    async measureRate(cfg, ms = config.recording?.watch?.rateWindowMs ?? RATE_WINDOW_MS) {
      const [{ inputSettings }] = await obs([['GetInputSettings', { inputName: cfg.input }]]);
      const file = `${os.tmpdir()}/yt-rec-${process.pid}-r.png`;
      const winPrints = [];
      const obsPrints = [];
      const t0 = Date.now();
      const loop = async (fn, out, gap) => {
        while (Date.now() - t0 < ms) {
          out.push(await fn());
          await new Promise((r) => setTimeout(r, gap));
        }
      };
      await Promise.all([
        loop(async () => sha((await obs([shot(cfg)]))[0].imageData), obsPrints, 20),
        inputSettings.window ? loop(() => windowPrintAsync(shotArgs(inputSettings.window, cfg, file), file), winPrints, 0) : Promise.resolve(),
      ]);
      return pictureRates(winPrints, obsPrints, (Date.now() - t0) / 1000);
    },
    recreate(cfg) {
      // a scene pointed at a process's window (yt obs window --pid) is repointed by that process, not by a title pattern
      const target = readTargets(statePaths(config, root).windowTargets)[cfg.name];
      if (!target) return repointWindow(obs, cfg, windowRegex(cfg, config));
      let windowId;
      try {
        windowId = targetWindow(target, listWindows());
      } catch (e) {
        throw new ObsError(e.message);
      }
      return repointWindow(obs, cfg, null, { windowId, verifyFrame: true });
    },
  };
}
