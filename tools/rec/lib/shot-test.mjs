// yt rec test: the 10-second picture and sound test before a new kind of shot. It records the scene for
// a few seconds, then measures the file: distinct pictures a second (a frozen or black capture has
// almost none) and the volume of every audio track the scene should record. Never claim a source
// records sound without measuring it.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { ObsError, resolveScene } from '../../obs/lib/obs.mjs';
import { sceneConfig, shellArg } from './audio.mjs';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/**
 * m: { fps, distinctPerSec, tracks: [{ index (1-based), meanDb, maxDb }] }; expect: { tracks: [1, 2] };
 * th: { minDistinctPerSec, silentDb }. Returns { ok, lines }.
 */
export function judgeShot(m, expect, th) {
  const lines = [];
  let ok = true;
  if (!m.fps) {
    ok = false;
    lines.push('FAIL  no picture: the file has no video track');
  } else if (m.distinctPerSec < th.minDistinctPerSec) {
    ok = false;
    lines.push(`FAIL  the picture is still or frozen: ${m.distinctPerSec.toFixed(1)} distinct pictures a second (needs ${th.minDistinctPerSec}). Make the window move during the test, or check the capture.`);
  } else lines.push(`ok    pictures: ${m.distinctPerSec.toFixed(1)} distinct a second at ${m.fps} fps`);
  for (const n of expect.tracks ?? []) {
    const t = m.tracks.find((x) => x.index === n);
    if (!t) {
      ok = false;
      lines.push(`FAIL  track ${n} is missing: the file has ${plural(m.tracks.length, 'audio track')}`);
    } else if (t.maxDb < th.silentDb) {
      ok = false;
      lines.push(`FAIL  track ${n} is silent (max ${Math.round(t.maxDb)} dB): this scene records no sound`);
    } else lines.push(`ok    track ${n}: max ${Math.round(t.maxDb)} dB, mean ${Math.round(t.meanDb)} dB`);
  }
  return { ok, lines };
}

const TERMINAL_APPS = ['ghostty', 'terminal', 'iterm', 'kitty', 'alacritty', 'wezterm', 'warp', 'hyper'];

/**
 * A window capture of a terminal app keeps recording a covered window only while the app draws. Chrome
 * does; Ghostty does not (its capture froze while hidden, 2026-12-17). So a window scene aimed at a
 * terminal gets a warning: the terminal on camera comes from the asciinema cast (yt cast video), and
 * this test measured only whatever was in the window. Returns a warning line or null.
 */
export function terminalWarning(cfg, config) {
  if (cfg.kind !== 'window') return null;
  const app = String(config.recording?.terminalApp ?? '').split('/').pop().replace(/\.app$/i, '').toLowerCase();
  const names = [...new Set([...TERMINAL_APPS, ...(app ? [app] : [])])];
  const hay = `${cfg.window ?? ''} ${cfg.input ?? ''}`.toLowerCase();
  const hit = names.find((n) => hay.includes(n)) ?? (String(cfg.window ?? '').includes('{session}') ? app || 'terminal' : null);
  if (!hit) return null;
  return `warn  "${cfg.name}" captures a terminal app (${hit}): it stops drawing while another window covers it, so its capture freezes. This test only measured what was in the window. Take the terminal from the asciinema cast (yt cast video), not from OBS.`;
}

const run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** Measures a recording with ffprobe and ffmpeg. */
export function measureClip(file) {
  const probe = JSON.parse(run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,r_frame_rate:format=duration', '-of', 'json', file]).stdout || '{}');
  const streams = probe.streams ?? [];
  const video = streams.find((s) => s.codec_type === 'video');
  const duration = Number(probe.format?.duration) || 0;
  let fps = null;
  let distinctPerSec = 0;
  if (video) {
    const [a, b] = String(video.r_frame_rate).split('/').map(Number);
    fps = b ? Math.round((a / b) * 100) / 100 : a;
    // mpdecimate drops frames that barely differ from the one before; what is left is distinct
    const r = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-vf', 'mpdecimate', '-f', 'null', '-progress', 'pipe:1', '-']);
    const frames = [...r.stdout.matchAll(/^frame=(\d+)/gm)].map((x) => Number(x[1])).at(-1) ?? 0;
    distinctPerSec = duration ? frames / duration : 0;
  }
  const audio = streams.filter((s) => s.codec_type === 'audio');
  const tracks = audio.map((_, k) => {
    const r = run('ffmpeg', ['-v', 'info', '-nostats', '-i', file, '-map', `0:a:${k}`, '-af', 'volumedetect', '-f', 'null', '-']);
    const num = (key) => Number(r.stderr.match(new RegExp(`${key}:\\s*(-?[\\d.]+|-inf) dB`))?.[1]?.replace('-inf', '-200') ?? -200);
    return { index: k + 1, meanDb: num('mean_volume'), maxDb: num('max_volume') };
  });
  return { fps, distinctPerSec, duration, tracks };
}

/** Waits until OBS has finished writing the file (its size stops changing). */
export async function fileSettled(file, sleep, tries = 40) {
  let last = -1;
  for (let i = 0; i < tries; i++) {
    let size = -1;
    try {
      size = statSync(file).size;
    } catch {}
    if (size > 0 && size === last) return true;
    last = size;
    await sleep(500);
  }
  return false;
}

/**
 * ctx: { config, obs(requests), state (dir), sleep(ms), now(), fileReady(file) -> bool, measure(file) }.
 * Refuses while OBS records. Returns { ok, lines }; the result goes to rec-tests.jsonl for rec start.
 */
export async function runShotTest(ctx, sceneName, { seconds = 10 } = {}) {
  const cfg = sceneConfig(ctx.config, sceneName);
  if (!cfg) throw new ObsError(`no scene "${sceneName}" in recording.scenes (have: ${Object.keys(ctx.config.recording?.scenes ?? {}).join(', ')})`);
  const [st] = await ctx.obs([['GetRecordStatus']]);
  if (st.outputActive) return { ok: false, lines: ['rec test: OBS is recording: stop it first (yt rec stop). The test makes its own short recording.'] };
  const [{ scenes }] = await ctx.obs([['GetSceneList']]);
  const [prog] = await ctx.obs([['GetCurrentProgramScene']]);
  const before = prog.currentProgramSceneName ?? prog.sceneName;
  const target = resolveScene(scenes, cfg.name);
  await ctx.obs([['SetCurrentProgramScene', { sceneName: target }]]);
  let outputPath = null;
  let recording = false;
  try {
    await ctx.obs([['StartRecord']]);
    recording = true;
    await ctx.sleep(seconds * 1000);
    [{ outputPath }] = await ctx.obs([['StopRecord']]);
    recording = false;
    for (let i = 0; i < 60 && (await ctx.obs([['GetRecordStatus']]))[0].outputActive; i++) await ctx.sleep(500);
  } finally {
    // an interrupted test never leaves OBS recording with no state file and no watchdog
    if (recording) await ctx.obs([['StopRecord']]).catch(() => {});
    if (before && before !== target) await ctx.obs([['SetCurrentProgramScene', { sceneName: before }]]).catch(() => {});
  }
  if (!(await ctx.fileReady(outputPath))) return { ok: false, lines: [`rec test: OBS did not finish writing ${outputPath}`] };
  const t = ctx.config.recording?.test ?? {};
  const warn = terminalWarning(cfg, ctx.config);
  const verdict = judgeShot(ctx.measure(outputPath), { tracks: cfg.tracks ?? [] }, { minDistinctPerSec: t.minDistinctPerSec ?? 5, silentDb: t.silentDb ?? -60 });
  mkdirSync(ctx.state, { recursive: true });
  appendFileSync(join(ctx.state, 'rec-tests.jsonl'), JSON.stringify({ at: ctx.now().toISOString(), scene: cfg.name, ok: verdict.ok, lines: verdict.lines.filter((l) => l.startsWith('FAIL')).map((l) => l.replace(/^FAIL\s+/, '')), file: outputPath }) + '\n');
  return {
    ok: verdict.ok,
    lines: [`rec test: ${cfg.name}, ${seconds} s, kept at ${outputPath}`, ...verdict.lines, ...(warn ? [warn] : []), verdict.ok ? `rec test: ${cfg.name} passed` : `rec test: ${cfg.name} FAILED. Fix it and run yt rec test ${shellArg(cfg.name)} again.`],
  };
}
