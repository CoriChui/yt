// Reference strips for the reference-distance rule: a few small gray frames of one scene, as JSON in skills/motion-craft/refs/.
// A strip is cut only from this repo's own scene renders, never from outside video, and says which in `source`. Frames are
// w x h gray bytes, base64. `yt` has no command for this: node tools/roughcut/lib/ref-strip.mjs <video> <scene> <source note>
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_QA } from './qa-config.mjs';
import { FF_THREADS } from '../../core/lib/ffthreads.mjs';

export const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * The strip file of a scene (composition name, any case), or null when none is committed: `<scene>.hyperframes.json`, cut
 * from a render on the 06 stage, or `<scene>.portrait.hyperframes.json` for a portrait cut.
 */
export function stripFile(scene, { cfg = DEFAULT_QA, repo = REPO, portrait = false } = {}) {
  const name = `${String(scene).toLowerCase()}${portrait ? '.portrait' : ''}.hyperframes.json`;
  const f = path.resolve(repo, cfg.look.refDir, name);
  return fs.existsSync(f) ? f : null;
}

/**
 * The kit piece a Short beat is compared as: null for a footage beat (its picture is the recording) or a beat the Short shot
 * does not draw, else short-counter, short-standin or short-type, in that order. footage: the set of footage beat numbers.
 */
export function pieceOf(shortShot, n, footage) {
  const b = shortShot?.props?.beats?.[n];
  if (!b || footage.has(n)) return null;
  if (b.counter) return 'short-counter';
  if (b.standIn) return 'short-standin';
  if (b.type?.length) return 'short-type';
  return null;
}

/** Reads a strip file into { scene, source, w, h, frames: [{ at, gray: Uint8Array }] }, or null when it is not a valid strip. */
export function readStrip(file) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const n = j.w * j.h;
    const frames = j.frames.map((f) => ({ at: f.at, gray: new Uint8Array(Buffer.from(f.gray, 'base64')) }));
    if (!(n > 0) || !frames.length || frames.some((f) => f.gray.length !== n)) return null;
    return { scene: j.scene, source: j.source, w: j.w, h: j.h, frames };
  } catch {
    return null;
  }
}

/** Cuts `frames` gray frames, evenly through the video's length, into a strip object. */
export function cutStrip(video, { scene, source, frames = DEFAULT_QA.look.refFrames, w = DEFAULT_QA.look.refW, h = DEFAULT_QA.look.refH } = {}) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8' });
  const dur = Number(probe.stdout);
  if (!(dur > 0)) throw new Error(`cannot read the length of ${video}`);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-threads', String(FF_THREADS), '-i', video, '-vf', `fps=${frames / dur},scale=${w}:${h}:flags=area,format=gray`, '-frames:v', String(frames), '-f', 'rawvideo', '-'], { maxBuffer: 256 * 1024 * 1024 });
  const n = w * h;
  const got = Math.floor(r.stdout.length / n);
  if (r.status !== 0 || got < 1) throw new Error(`ffmpeg gave no frames from ${video}`);
  const out = [];
  for (let i = 0; i < got; i++) out.push({ at: +((i + 0.5) / got).toFixed(3), gray: r.stdout.subarray(i * n, (i + 1) * n).toString('base64') });
  return { scene, source, w, h, frames: out };
}

/** A strip as a PNG contact row, for people to look at. */
export function stripSheet(video, out, { frames = DEFAULT_QA.look.refFrames } = {}) {
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', video], { encoding: 'utf8' });
  const dur = Number(probe.stdout);
  spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', video, '-vf', `fps=${frames / dur},scale=240:-2,tile=${frames}x1`, '-frames:v', '1', out]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const all = process.argv.slice(2);
  const portrait = all.includes('--portrait');
  const [video, scene, ...note] = all.filter((a) => a !== '--portrait');
  if (!video || !scene || !note.length) {
    console.error('usage: node tools/roughcut/lib/ref-strip.mjs [--portrait] <video> <scene> <where the video came from>');
    process.exit(2);
  }
  // a portrait strip is read at the portrait shape (qaForCut): 36x64 for the default 64x36
  const L = DEFAULT_QA.look;
  const size = portrait ? { w: L.refH, h: L.refW } : { w: L.refW, h: L.refH };
  const strip = cutStrip(video, { scene, source: note.join(' '), ...size });
  const dir = path.join(REPO, L.refDir);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, scene.toLowerCase() + (portrait ? '.portrait' : '') + '.hyperframes');
  fs.writeFileSync(`${base}.json`, JSON.stringify(strip) + '\n');
  stripSheet(video, `${base}.png`);
  console.log(`${base}.json (${strip.frames.length} frames)`);
}
