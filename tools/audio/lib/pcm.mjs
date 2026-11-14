// Reading a voice file as samples and measuring a stretch of it, with ffmpeg. Used by yt audio level and calibrate.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RATE = 48000;

/** A file as 48 kHz mono float samples. */
export function decodeMono(file, rate = RATE) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(rate), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.error) throw new Error(`ffmpeg not found (brew install ffmpeg): ${r.error.message}`);
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file}: ${String(r.stderr).trim().split('\n').slice(-3).join('\n')}`);
  const b = r.stdout;
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 4)));
}

/**
 * EBU R128 integrated loudness (LUFS) of samples, from ffmpeg's ebur128 summary; null when it is silent or too short to gate.
 * The samples go through a temporary file: a pipe into ffmpeg's stdin stalled now and then.
 */
export function lufsOf(samples, rate = RATE) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-lufs-'));
  try {
    const raw = path.join(dir, 'x.f32');
    fs.writeFileSync(raw, new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength));
    const r = spawnSync('ffmpeg', ['-hide_banner', '-nostdin', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', raw, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120000 });
    if (r.error) throw new Error(`ffmpeg failed (brew install ffmpeg): ${r.error.message}`);
    const m = [...String(r.stderr).matchAll(/\bI:\s+(-?[\d.]+) LUFS/g)];
    const v = m.length ? Number(m[m.length - 1][1]) : NaN;
    return Number.isFinite(v) && v > -60 ? v : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
