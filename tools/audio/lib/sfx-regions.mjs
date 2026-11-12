// Takes inside one long sound file (a pack that holds many hits in one WAV): the stretches between silences.
// Only ffmpeg's silencedetect is used; nothing looks at what the sound is.
import { spawnSync } from 'node:child_process';

import { fileSeconds } from '../../roughcut/lib/music.mjs';

const round3 = (x) => Math.round(x * 1000) / 1000;

/**
 * The takes in a file durSec long, from ffmpeg silencedetect's stderr: each take runs from a silence_end (or the start)
 * to the next silence_start (or the end). A take shorter than minTakeSec is dropped.
 */
export function parseSilence(stderr, durSec, { minTakeSec = 0.08 } = {}) {
  const takes = [];
  let cursor = 0;
  let inSilence = false;
  const add = (end) => {
    if (end - cursor >= minTakeSec) takes.push({ start: round3(cursor), end: round3(end) });
  };
  for (const m of String(stderr).matchAll(/silence_(start|end):\s*(-?[\d.]+)/g)) {
    const t = Number(m[2]);
    if (m[1] === 'start') {
      add(Math.max(t, 0));
      inSilence = true;
    } else {
      cursor = Math.max(t, 0);
      inSilence = false;
    }
  }
  if (!inSilence) add(durSec);
  return takes;
}

/** The takes in a file, [{ start, end }] in seconds; [] for a short file or one with fewer than two takes. */
export function detectRegions(file, { run = spawnSync, noiseDb = -45, minSilenceSec = 0.25, minFileSec = 4 } = {}) {
  const durSec = fileSeconds(file);
  if (!(durSec >= minFileSec)) return [];
  const r = run('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', `silencedetect=noise=${noiseDb}dB:d=${minSilenceSec}`, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`could not look for takes in ${file}: ${String(r.stderr ?? r.error?.message ?? '').trim().split('\n').slice(-2).join(' ')}`);
  const takes = parseSilence(r.stderr, durSec, {});
  return takes.length >= 2 ? takes : [];
}
