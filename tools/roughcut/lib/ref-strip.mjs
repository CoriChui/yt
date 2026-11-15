// Reference strips for the reference-distance rule: a few small gray frames of one scene, as JSON in skills/motion-craft/refs/.
// A strip is cut only from this repo's own scene renders, never from outside video, and says which in `source`. Frames are
// w x h gray bytes, base64. `yt` has no command for this: node tools/roughcut/lib/ref-strip.mjs [--engine hyperframes|remotion] <video> <scene> <source note>
// (no --engine is hyperframes, the default engine of a shot: motion/lib/engine.mjs).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { shotEngine } from '../../motion/lib/engine.mjs';
import { DEFAULT_QA } from './qa-config.mjs';

export const REPO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/**
 * The strip file of a scene (composition name, any case), or null when none is committed. A shot with no engine is a
 * HyperFrames shot and reads `<scene>.hyperframes.json`, cut from a HyperFrames render; an explicit `engine: "remotion"` reads the
 * old `<scene>.json`. Its stage is not the Remotion one, so the two never share a reference.
 */
export function stripFile(scene, { cfg = DEFAULT_QA, repo = REPO, engine } = {}) {
  const name = `${String(scene).toLowerCase()}${shotEngine({ engine }) === 'remotion' ? '' : '.hyperframes'}.json`;
  const f = path.resolve(repo, cfg.look.refDir, name);
  return fs.existsSync(f) ? f : null;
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
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', video, '-vf', `fps=${frames / dur},scale=${w}:${h}:flags=area,format=gray`, '-frames:v', String(frames), '-f', 'rawvideo', '-'], { maxBuffer: 256 * 1024 * 1024 });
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
  const args = process.argv.slice(2);
  const ei = args.indexOf('--engine');
  const engine = shotEngine({ engine: ei >= 0 ? args.splice(ei, 2)[1] : undefined });
  const [video, scene, ...note] = args;
  if (!video || !scene || !note.length || !['hyperframes', 'remotion'].includes(engine)) {
    console.error('usage: node tools/roughcut/lib/ref-strip.mjs [--engine hyperframes|remotion] <video> <scene> <where the video came from>');
    process.exit(2);
  }
  const strip = cutStrip(video, { scene, source: note.join(' ') });
  const dir = path.join(REPO, DEFAULT_QA.look.refDir);
  fs.mkdirSync(dir, { recursive: true });
  const base = path.join(dir, scene.toLowerCase() + (engine === 'remotion' ? '' : '.hyperframes'));
  fs.writeFileSync(`${base}.json`, JSON.stringify(strip) + '\n');
  stripSheet(video, `${base}.png`);
  console.log(`${base}.json (${strip.frames.length} frames)`);
}
