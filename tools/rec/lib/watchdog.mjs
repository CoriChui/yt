// The recording watchdog, one step per interval so each step can be tested with fakes.
// Every step: is OBS still recording; agent panes back in the layout; a floating pane on screen; heavy
// jobs (about once a minute); render lag; recording speed; and for a window-capture scene, whether the
// capture stalled (window changes while OBS keeps one frame, twice in a row) or got choppy (a moving
// window but few OBS pictures a second, twice in a row). Either way the window input is repointed in
// place and a marker is dropped. Display and app captures are never sampled or repointed.
import path from 'node:path';

import { ObsError } from '../../obs/lib/obs.mjs';
import { sceneConfig } from './audio.mjs';
import { classify, createChoppy, createLag, createSpeed, createWatch, ownerFloatingOnScreen } from './watch.mjs';

const fmtRate = (r) => `${r.obs.toFixed(1)} pictures/s in OBS, window ${r.moving === null || r.moving === undefined ? 'not judged' : `changed in ${Math.round(r.moving * 100)}% of its screenshots`}`;

/**
 * d: { config, obs(requests), now() ms, log(msg), marker(name), layout(), reembed(layout) -> names, paneCasting(name),
 * heavyJobs(), sample(sceneCfg) -> { win, obs }, measureRate(sceneCfg) -> { win, obs, moving },
 * recreate(sceneCfg) -> window id, writeRate(obj), clearRecording(), ignorePrefix? }.
 */
export function createWatchdog(d) {
  const w = d.config.recording?.watch ?? {};
  const agentPanes = (d.config.recording?.panes ?? []).filter((p) => p.agent).map((p) => p.name);
  const th = { minObsPerSec: w.rateMinObsPerSec, windowMoving: w.rateWindowMoving };
  const watch = createWatch(w.stallNeeded ?? 2);
  const choppy = createChoppy(w.rateNeeded ?? 2, th);
  const speed = createSpeed(w.speedMin ?? 0.95, w.speedNeeded ?? 2);
  const lag = createLag(w.lagFrames ?? 30);
  const startedAt = d.now();
  const castWarned = new Set();
  let seenActive = false;
  let floatShown = false;
  let heavyShown = false;
  let lastHeavy = -Infinity;
  let lastRate = -Infinity;
  let scene = null;
  let goneRounds = 0;
  const GONE_ROUNDS = 3;

  async function step() {
    let st;
    try {
      [st] = await d.obs([['GetRecordStatus']]);
      goneRounds = 0;
    } catch (e) {
      // OBS quit or crashed: nothing can be recording, so after a few rounds the state is cleared and
      // the watch ends (else the hooks would block heavy jobs for good). OBS alive but out of reach
      // is an ordinary error: it may well still be recording.
      if (!(e instanceof ObsError) || d.obsRunning?.() !== false) throw e;
      if (++goneRounds < GONE_ROUNDS) return { done: false };
      d.clearRecording();
      d.log(`watch: OBS is gone (not running for ${GONE_ROUNDS} rounds), cleared the recording state, exiting`);
      return { done: true };
    }
    if (!st.outputActive) {
      // OBS takes a moment to report a new recording as active; only a recording that was seen running
      // and then stopped ends the watch (or none showing up within the start grace)
      if (seenActive || d.now() - startedAt > (w.startGraceMs ?? 30_000)) {
        d.clearRecording();
        d.log('watch: recording stopped, exiting');
        return { done: true };
      }
      return { done: false, waitMs: 1000 };
    }
    seenActive = true;
    const tc = st.outputTimecode;

    let layout = d.layout();
    const fixed = d.reembed(layout);
    if (fixed.length) {
      d.log(`watch: ${fixed.join(' and ')} pane was floating at ${tc}, put back in the layout`);
      await d.marker(`${fixed.join(' and ')} pane put back in layout`);
      layout = d.layout();
    }
    const floatNow = layout ? ownerFloatingOnScreen(layout, { ignorePrefix: d.ignorePrefix ?? null }) : false;
    if (floatNow && !floatShown) {
      d.log(`watch: floating pane on screen at ${tc}, covering the agent panes`);
      await d.marker('floating pane on screen');
    } else if (!floatNow && floatShown) d.log(`watch: floating panes hidden again at ${tc}`);
    floatShown = floatNow;
    for (const name of agentPanes) {
      if (!d.paneCasting(name) && !castWarned.has(name)) {
        d.log(`watch: the ${name} pane is not recording a terminal cast`);
        castWarned.add(name);
      }
    }

    if (d.now() - lastHeavy > (w.heavyEveryMs ?? 60_000)) {
      lastHeavy = d.now();
      const heavy = await d.heavyJobs();
      if (heavy.length && !heavyShown) {
        d.log(`watch: heavy job outside the recording at ${tc}: ${heavy.map((p) => `${path.basename(p.comm)} ${Math.round(p.cpu)}%`).join(', ')}`);
        await d.marker('heavy job running');
      }
      heavyShown = heavy.length > 0;
    }

    const [{ renderSkippedFrames }] = await d.obs([['GetStats']]);
    const burst = lag.next(renderSkippedFrames);
    if (burst.event === 'start') {
      d.log(`watch: render lag at ${tc}: ${burst.skipped} frames skipped, video stutters (machine overloaded?)`);
      await d.marker('render lag starts');
    } else if (burst.event === 'end') {
      d.log(`watch: render lag over at ${tc}: ${burst.skipped} frames skipped in all`);
      await d.marker('render lag ends');
    }
    const pace = speed.next(st.outputDuration, d.now());
    if (pace.alert) {
      d.log(`watch: recording is falling behind (${Math.round(pace.ratio * 100)}% speed at ${tc}): frames are being dropped`);
      await d.marker('recording dropping frames');
    }

    const [prog] = await d.obs([['GetCurrentProgramScene']]);
    const now = prog.currentProgramSceneName ?? prog.sceneName;
    if (now !== scene) {
      scene = now;
      watch.reset();
      choppy.reset();
      lastRate = -Infinity;
    }
    const cfg = sceneConfig(d.config, scene);
    if (cfg?.kind !== 'window') return { done: false };
    const { state, restart } = watch.next(await d.sample(cfg));
    if (restart) {
      const id = await d.recreate(cfg);
      d.log(`watch: ${cfg.name} capture stalled at ${tc}, repointed to window ${id}`);
      await d.marker(`capture restarted (${cfg.name})`);
      return { done: false };
    }
    if (state === 'stalled') d.log(`watch: ${cfg.name} looks stalled at ${tc}, checking again`);
    if (d.now() - lastRate > (w.rateEveryMs ?? 60_000)) {
      lastRate = d.now();
      const rate = await d.measureRate(cfg);
      const verdict = choppy.next(rate);
      d.writeRate({ scene: cfg.name, timecode: tc, obs: rate.obs, win: rate.win, state: verdict.state });
      if (verdict.restart) {
        const id = await d.recreate(cfg);
        d.log(`watch: ${cfg.name} capture is choppy at ${tc} (${fmtRate(rate)}), repointed to window ${id}`);
        await d.marker(`capture choppy, restarted (${cfg.name})`);
      } else if (verdict.state === 'choppy') d.log(`watch: ${cfg.name} capture looks choppy at ${tc} (${fmtRate(rate)}), checking again`);
    }
    return { done: false };
  }
  return { step };
}

/** Why OBS's current scene has no capture to check, and what to do: one sentence pair for yt rec check. */
export function notWatchedWhy(config, scene, cfg) {
  const live = config.recording?.liveScene;
  const go = live ? `switch OBS to "${live}" (recording.liveScene) and run yt rec check again` : 'switch OBS to a window capture scene from recording.scenes and run yt rec check again';
  if (!cfg) return `OBS shows the scene "${scene}", which is not in recording.scenes, so there is no capture to check. To check the terminal capture, ${go}, or add "${scene}" to recording.scenes.`;
  return `"${cfg.name}" is a ${cfg.kind} capture, not a window capture; only window captures stall, so only they are checked. To check the terminal capture, ${go}.`;
}

/**
 * One capture check of the live scene (rec start, check and preflight): two samples `gapMs` apart; a
 * stalled window capture is repointed. d: as createWatchdog, plus sleep(ms). Returns { scene, state },
 * plus why (notWatchedWhy) when the scene has no window capture to check.
 */
export async function checkCapture(d, gapMs = 3000) {
  const [prog] = await d.obs([['GetCurrentProgramScene']]);
  const scene = prog.currentProgramSceneName ?? prog.sceneName;
  const cfg = sceneConfig(d.config, scene);
  if (cfg?.kind !== 'window') return { scene, state: 'not watched', why: notWatchedWhy(d.config, scene, cfg) };
  const a = await d.sample(cfg);
  await d.sleep(gapMs);
  const b = await d.sample(cfg);
  const state = a.win === null ? 'stalled' : classify(a, b);
  if (state !== 'stalled') return { scene: cfg.name, state };
  const id = await d.recreate(cfg);
  d.log(`check: ${cfg.name} capture stalled, repointed to window ${id}`);
  return { scene: cfg.name, state: 'stalled, recreated' };
}

/**
 * checkCapture for a shot whose window opens later (yt rec start|preflight --wait-window): a missing
 * window is not an error but the state "no window yet". The recording starts with a stalled capture, and
 * the watchdog repoints it by itself once the window exists.
 */
export async function checkCaptureWaiting(d, gapMs = 3000) {
  try {
    return await checkCapture(d, gapMs);
  } catch (e) {
    const m = e instanceof ObsError ? e.message.match(/^no window matching .* for "(.+)"$/) : null;
    if (!m) throw e;
    return { scene: m[1], state: 'no window yet' };
  }
}

/**
 * Runs the watchdog until a step says done. An error in a step is logged (a repeated one once) and the
 * loop goes on: a dead watchdog would make the guards think nothing records. Three errors in a row
 * drop one marker so the edit can find the stretch.
 */
export async function runWatch(wd, { sleep, log: rawLog, marker: rawMarker, intervalMs }) {
  // a log or marker that throws (a full disk) must not end the watch either
  const log = (m) => { try { rawLog(m); } catch {} };
  const marker = async (m) => { try { await rawMarker(m); } catch {} };
  let errors = 0;
  let last = null;
  for (;;) {
    let r;
    try {
      r = await wd.step();
      errors = 0;
      last = null;
    } catch (e) {
      errors++;
      const msg = e instanceof ObsError ? e.message : String(e.stack ?? e).split('\n').slice(0, 3).join(' | ');
      if (msg !== last) log(`watch: ${msg}`);
      last = msg;
      if (errors === 3) await marker('watchdog errors');
    }
    if (r?.done) return 'done';
    await sleep(r?.waitMs ?? intervalMs);
  }
}
