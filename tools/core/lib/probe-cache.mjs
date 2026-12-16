// One memoized ffprobe for the whole foundation. A file is probed once per version (path + size + mtime): the answer is kept
// in memory, and, when a cache folder is set (the video's out/build), in probe-cache.json there, so the next process and
// the next build skip it. A changed file has a new size or mtime and is probed again. Failures are never cached.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ENTRIES = 'stream=codec_type,width,height,r_frame_rate,channels,sample_rate,pix_fmt,color_range,color_space';
const FILE = 'probe-cache.json';

let dir = process.env.YT_PROBE_CACHE_DIR || null;
let mem = new Map();
let disk = null; // key -> probe, loaded lazily from dir
let dirty = false;
let spawned = 0;
let hooked = false;

/** Where probe-cache.json lives (a video's out/build), or null for memory only. */
export function setProbeCacheDir(d) {
  if (d !== dir) { flushProbeCache(); disk = null; }
  dir = d || null;
}

export function resetProbeCache() { mem = new Map(); disk = null; dirty = false; spawned = 0; }
export const probeCacheStats = () => ({ spawned });

const fileOf = () => path.join(dir, FILE);

function loadDisk() {
  if (disk) return disk;
  disk = {};
  if (dir) {
    try {
      const j = JSON.parse(fs.readFileSync(fileOf(), 'utf8'));
      if (j && typeof j === 'object' && !Array.isArray(j)) disk = j;
    } catch { /* missing or damaged: start empty */ }
  }
  return disk;
}

/** Writes new answers to disk (merged with what another process wrote meanwhile). Quiet on any failure. */
export function flushProbeCache() {
  if (!dir || !dirty || !disk) return;
  try {
    let onDisk = {};
    try { onDisk = JSON.parse(fs.readFileSync(fileOf(), 'utf8')) ?? {}; } catch { /* none yet */ }
    const merged = { ...onDisk, ...disk };
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${fileOf()}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(merged));
    fs.renameSync(tmp, fileOf());
    dirty = false;
  } catch { /* a cache that can't be written costs only time */ }
}

function key(file) {
  const st = fs.statSync(file);
  return `${path.resolve(file)}|${st.size}|${st.mtimeMs}`;
}

/** { streams: [{ codec_type, width, height, r_frame_rate, channels, sample_rate, pix_fmt, color_range, color_space }], format: { duration } } */
export function probeFile(file) {
  if (!fs.existsSync(file)) throw new Error(`missing file: ${file}`);
  const k = key(file);
  const hit = mem.get(k) ?? loadDisk()[k];
  if (hit) { mem.set(k, hit); return hit; }
  spawned++;
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', ENTRIES, '-show_entries', 'format=duration', '-of', 'json', file], { encoding: 'utf8' });
  if (r.error) throw new Error(`ffprobe not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffprobe failed on ${file}: ${(r.stderr || '').trim()}`);
  const j = JSON.parse(r.stdout || '{}');
  const out = { streams: j.streams ?? [], format: { duration: j.format?.duration } };
  mem.set(k, out);
  if (dir) {
    loadDisk()[k] = out;
    dirty = true;
    if (!hooked) { hooked = true; process.on('exit', flushProbeCache); }
  }
  return out;
}

/** A media file's length in seconds (audio-only files too). */
export function probeDuration(file) {
  const d = Number(probeFile(file).format.duration);
  if (!Number.isFinite(d)) throw new Error(`ffprobe could not read the length of ${file}`);
  return d;
}
