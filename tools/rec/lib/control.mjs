// rec start, stop and status as functions of their context, so every path can be tested with a fake
// OBS. ctx: { config, obs(requests), state (the state dir), alive(pid), spawnWatch() -> pid,
// watchPid() -> live pid or null, caffeinate: { start, stop }, kill(pid), now(), sleep(ms) }.
// Each returns { ok, lines }; the caller prints the lines.
import { rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { audioProblems, sceneConfig, shellArg } from './audio.mjs';
import { appendLog, clearRecording, lastLogLines, lastShotTest, readRecording, writeRecording } from './state.mjs';

const START_POLLS = 20; // x 250 ms for OBS to report the new recording
const STOP_POLLS = 240; // x 500 ms for OBS to finish writing a long file
// 2026-11-02, after 3 h: the first StopRecord only stopped the Source Record copy and the main file
// kept growing; a second StopRecord stopped it. So if the timecode still moves 10 s after the stop,
// ask again, once. The timecode is sampled at poll 18 and compared at poll 20.
const STOP_SAMPLE_AT = 18;
const STOP_RETRY_AT = 20;

const status_ = async (obs) => (await obs([['GetRecordStatus']]))[0];
const programScene = async (obs) => {
  const [r] = await obs([['GetCurrentProgramScene']]);
  return r.currentProgramSceneName ?? r.sceneName;
};
const log = (ctx, msg) => appendLog(ctx.state, msg, ctx.now);

/** The recording state, the watchdog and caffeinate, all ended. */
function clearAll(ctx) {
  clearRecording(ctx.state);
  const pid = ctx.watchPid();
  if (pid) ctx.kill(pid);
  rmSync(join(ctx.state, 'watch.pid'), { force: true });
  ctx.caffeinate.stop();
}

/**
 * OBS's record status, or null when OBS is gone: then nothing can be recording, so the state is
 * cleared (else the hooks would block heavy jobs for good). OBS alive but out of reach throws: the
 * state stays, since it may well be recording.
 */
async function statusOrGone(ctx, lines) {
  try {
    return await status_(ctx.obs);
  } catch (e) {
    if (ctx.obsRunning?.() !== false) throw e;
    clearAll(ctx);
    log(ctx, 'rec: OBS is not running, cleared the recording state');
    lines.push('rec: OBS is not running: cleared the recording state, the watchdog and caffeinate');
    return null;
  }
}

/** What must hold before recording starts: the scene's audio, and a passing shot test for it. */
async function startProblems(ctx, scene) {
  const cfg = sceneConfig(ctx.config, scene);
  if (!cfg) return [`scene ${scene} is not in recording.scenes, so it has no audio or shot test to check`];
  const out = await audioProblems(ctx.obs, cfg);
  const shot = lastShotTest(ctx.state, cfg.name);
  if (!shot) out.push(`no yt rec test for scene ${cfg.name} yet: run yt rec test ${shellArg(cfg.name)}, or use --force`);
  else if (!shot.ok) out.push(`the last yt rec test for ${cfg.name} failed (${(shot.lines ?? []).join('; ')}): fix it and test again, or use --force`);
  return out;
}

export async function start(ctx, { force = false } = {}) {
  const { obs, config } = ctx;
  const lines = [];
  const scene = await programScene(obs);
  const want = config.recording?.liveScene;
  if (want && scene.toLowerCase() !== want.toLowerCase()) lines.push(`rec: live scene is ${scene}, not ${want}`);
  if (ctx.checkCapture) {
    const live = await ctx.checkCapture(2000);
    if (live.state === 'stalled, recreated') lines.push(`rec: ${live.scene} capture was stalled, repointed it`);
    if (live.state === 'no window yet') lines.push(`rec: WARNING the window for "${live.scene}" does not exist yet (--wait-window): recording with a stalled capture. The watchdog repoints it when the window opens; check it with yt rec check.`);
  }
  const problems = await startProblems(ctx, scene);
  let st = await status_(obs);
  // OBS already records (started from its own window): always take it over, so the hooks and the
  // watchdog know; the problems are only warnings then
  if (st.outputActive && problems.length) lines.push(`rec: already recording, so the watchdog started anyway. Fix these: ${problems.join('; ')}`);
  else if (problems.length && !force) return { ok: false, lines: [...lines, 'rec: not starting:', ...problems.map((p) => `  ${p}`)] };
  else if (problems.length) lines.push(`rec: starting anyway (--force): ${problems.join('; ')}`);
  let startedAt;
  if (!st.outputActive) {
    await obs([['StartRecord']]);
    for (let i = 0; i < START_POLLS && !(st = await status_(obs)).outputActive; i++) await ctx.sleep(250);
    if (!st.outputActive) return { ok: false, lines: [...lines, 'rec: asked OBS to record, but it does not say it is recording'] };
    startedAt = ctx.now().toISOString();
    log(ctx, 'rec: recording started');
  } else {
    startedAt = new Date(ctx.now().getTime() - (st.outputDuration ?? 0)).toISOString();
    log(ctx, 'rec: start: already recording, checked the watchdog');
  }
  ctx.caffeinate.start();
  const watchPid = ctx.watchPid() ?? ctx.spawnWatch();
  writeRecording(ctx.state, { startedAt, watchPid, scene, video: config.slug });
  await ctx.sleep(1500);
  const after = await status_(obs);
  lines.push(`rec: recording ${after.outputActive ? 'on' : 'NOT on'} (${after.outputTimecode}), watchdog ${ctx.alive(watchPid) ? 'running' : 'NOT running'}`);
  return { ok: after.outputActive, lines };
}

export async function stop(ctx) {
  const { obs } = ctx;
  const lines = [];
  const st = await statusOrGone(ctx, lines);
  if (!st) return { ok: true, lines };
  if (st.outputActive) {
    const [{ outputPath }] = await obs([['StopRecord']]);
    let stopped = false;
    let retried = false;
    let earlier = st.outputTimecode;
    for (let i = 0; i < STOP_POLLS && !stopped; i++) {
      await ctx.sleep(500);
      const now = await status_(obs);
      stopped = !now.outputActive;
      if (i === STOP_SAMPLE_AT) earlier = now.outputTimecode;
      // a stop that is only finishing the file keeps a frozen timecode; a moving one was ignored
      if (!stopped && !retried && i === STOP_RETRY_AT && now.outputTimecode !== earlier) {
        retried = true;
        log(ctx, 'rec: main recording still running 10 s after stop, asking OBS again');
        await obs([['StopRecord']]).catch(() => {});
      }
    }
    log(ctx, `rec: recording ${stopped ? 'stopped' : 'stop requested, still active'}, ${outputPath}`);
    if (!stopped) {
      // still recording: keep the state and the watchdog, so the hooks keep blocking heavy jobs
      lines.push(`rec: asked OBS to stop, but it still says recording after 2 min (${outputPath}). Stop it in OBS, then run yt rec stop again.`);
      return { ok: false, lines };
    }
    lines.push(`rec: stopped, ${outputPath}`);
    // the raw recording is closed now: lock it against an accidental delete
    if (ctx.protect && outputPath) lines.push(`rec: ${ctx.protect(outputPath).line}`);
    lines.push('rec: next, run /yt:moments, so the edit has the moments of this recording');
  } else lines.push('rec: was not recording');
  clearAll(ctx);
  return { ok: true, lines };
}

export async function status(ctx) {
  const { obs } = ctx;
  const lines = [];
  const rec = readRecording(ctx.state, { alive: ctx.alive });
  const st = await statusOrGone(ctx, lines);
  if (!st) return { ok: true, lines };
  if (rec.stale && st.outputActive) {
    // OBS still records: the file stays (it is our take), but the watchdog has to come back
    lines.push(`rec: the watchdog died while OBS records: run yt rec start to bring it back (watchdog ${rec.state.watchPid} is gone)`);
  } else if (rec.stale) {
    clearRecording(ctx.state);
    const msg = `cleared a stale recording.json (watchdog ${rec.state.watchPid} is gone)`;
    log(ctx, `rec: ${msg}`);
    lines.push(`rec: ${msg}`);
  }
  const scene = await programScene(obs);
  let pace = '';
  if (st.outputActive) {
    const t0 = ctx.now().getTime();
    await ctx.sleep(3000);
    const st2 = await status_(obs);
    const wall = Math.max(1, ctx.now().getTime() - t0);
    pace = ` · speed ${Math.round(((st2.outputDuration - st.outputDuration) / wall) * 100)}%`;
  }
  const watch = ctx.watchPid();
  let rate = '';
  try {
    const r = JSON.parse(readFileSync(join(ctx.state, 'rec-rate.json'), 'utf8'));
    if (st.outputActive && watch) rate = ` · capture ${r.state} (${r.obs.toFixed(1)}/s in OBS, ${Number(r.win).toFixed(1)}/s window, ${r.scene} at ${r.timecode})`;
  } catch {}
  lines.push(`recording ${st.outputActive ? `on, ${st.outputTimecode}` : 'off'}${pace} · scene ${scene} · watchdog ${watch ? 'running' : 'off'}${rate}`);
  lines.push(...lastLogLines(ctx.state, 3));
  return { ok: true, lines };
}
