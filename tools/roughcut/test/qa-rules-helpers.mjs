// Shared set-up for the QA rule tests: a small made-up video folder, a preview, a stand-in OCR helper.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadConfig } from '../../core/lib/project.mjs';
import { cutStampOf, writeStamp } from '../lib/stamp.mjs';
import { qa } from '../qa.mjs';

export const here = path.dirname(fileURLToPath(import.meta.url));
const fake = path.join(here, 'fixtures', 'fake-ocr.mjs');
export const ffmpegOk = spawnSync('ffmpeg', ['-version']).status === 0;
export const skip = !ffmpegOk && 'no ffmpeg';

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
};

/**
 * A video folder with a two-beat cut (3 s each), the clip and a preview of both beats. The second half of
 * the preview is `loud` dB louder than the first when given. extra: more of video.json.
 */
export function project({ video = {}, cut = {}, beats = null, loud = 0, motion = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-gate-'));
  const out = path.join(root, 'out');
  fs.writeFileSync(path.join(root, 'video.json'), JSON.stringify({ slug: 'gate', title: 'Gate try', pitch: { id: '5a3c9e21-7b4d-4f10-9c2e-8d1f0a6b2c77' }, paths: { outputBase: out }, ...video }));
  const clip = path.join(root, 'clip.mp4');
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', clip]);
  // a plain card, for the beats that stand for a motion graphic
  const card = path.join(root, 'card.mp4');
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-pix_fmt', 'yuv420p', '-shortest', card]);
  const prev = path.join(out, 'gate', 'preview');
  fs.mkdirSync(prev, { recursive: true });
  ff(['-f', 'lavfi', '-i', 'mandelbrot=s=320x180:r=30,trim=duration=6', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3',
    '-filter_complex', `[1:a]volume=-30dB[a];[2:a]volume=${-30 + loud}dB[b];[a][b]concat=n=2:v=0:a=1[o]`, '-map', '0:v', '-map', '[o]', '-pix_fmt', 'yuv420p', path.join(prev, 'cut-focus.mp4')]);
  const raw = {
    name: 'Gate try', fps: 30, width: 320, height: 180, media: { A: clip, G: card },
    beats: beats ?? [
      { scene: 'S1', label: 'One', src: 'A', in: 0, dur: 3 },
      { scene: 'S2', label: 'Two', src: 'A', in: 3, dur: 3 },
    ],
    ...cut,
  };
  const file = path.join(root, 'cut.json');
  fs.writeFileSync(file, JSON.stringify(raw));
  if (motion) fs.writeFileSync(path.join(root, 'motion.json'), JSON.stringify(motion));
  const ctx = () => ({ root, config: loadConfig(root).config, file, raw: JSON.parse(fs.readFileSync(file, 'utf8')) });
  return { root, out: path.join(out, 'gate'), clip, file, raw, ctx, write: (r) => fs.writeFileSync(file, JSON.stringify(r)) };
}

export async function gate(p, opts = {}, ocr = 'TIMER 10', box = null) {
  // the stand-in OCR says something new each call, so the read text from the last call is dropped
  fs.rmSync(path.join(p.out, 'qa', 'ocr-content-cache.json'), { force: true });
  // these tests are about the rules, not the stamp: the preview counts as made from the cut list as it is now
  const ctx = p.ctx();
  writeStamp(path.join(p.out, 'preview', 'cut-focus.mp4'), cutStampOf(ctx), { cut: p.file });
  const was = [process.env.YT_OCR_BIN, process.env.FAKE_OCR_TEXT, process.env.FAKE_OCR_BOX];
  process.env.YT_OCR_BIN = fake;
  process.env.FAKE_OCR_TEXT = ocr;
  if (box) process.env.FAKE_OCR_BOX = box;
  else delete process.env.FAKE_OCR_BOX;
  const quiet = process.stderr.write;
  process.stderr.write = () => true;
  try {
    return await qa(p.ctx(), { gate: true, ...opts });
  } finally {
    process.stderr.write = quiet;
    for (const [k, v] of [['YT_OCR_BIN', was[0]], ['FAKE_OCR_TEXT', was[1]], ['FAKE_OCR_BOX', was[2]]]) v === undefined ? delete process.env[k] : (process.env[k] = v);
  }
}


export const errors = (r) => r.flags.filter((f) => f.severity === 'error');
export const only = (r, rule) => r.flags.filter((f) => f.rule === rule);

/** Writes a preview for the project: `vf` is applied to a still picture looped for 6 s (a textured test card), with a quiet tone. */
export function writePreview(p, vf = 'null') {
  const still = path.join(p.root, 'still.png');
  if (!fs.existsSync(still)) ff(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=1', '-frames:v', '1', still]);
  ff(['-loop', '1', '-framerate', '30', '-t', '6', '-i', still, '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-vf', `${vf},scale=320:180,format=yuv420p`, '-af', 'volume=-30dB', '-shortest', path.join(p.out, 'preview', 'cut-focus.mp4')]);
}

/** A preview that is a flat dark card (320x180, 6 s) with `vf` drawn on it, and a quiet tone. */
export function writeCardPreview(p, vf = 'null') {
  ff(['-f', 'lavfi', '-i', 'color=c=0x1e1e2e:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-vf', `${vf},format=yuv420p`, '-af', 'volume=-30dB', '-shortest', path.join(p.out, 'preview', 'cut-focus.mp4')]);
}
