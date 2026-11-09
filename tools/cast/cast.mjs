#!/usr/bin/env node
// yt cast video <cast> [--from T] [--to T] [--all] [--out file.mp4] [--speed N]
//
// Renders a terminal cast (<video>/casts/) to an MP4 that looks like the recording window: the theme,
// font and size in config.cast, at config.cast.fps. T is seconds into the cast or a wall-clock time
// "HH:MM[:SS]" on the cast's day. Needs agg and ffmpeg (brew install agg ffmpeg).
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isRecording } from '../../hooks/lib/context.mjs';
import { loadConfig, resolveProjectRoot } from '../core/lib/project.mjs';
import { cleanForRender, cutCast, lengthOf, parseCast, serializeCast, toOffset } from './lib/cast.mjs';
import { aggArgs, renderPlan } from './lib/render.mjs';

const USAGE = 'usage: yt cast video <cast> [--from T] [--to T] [--all] [--out file.mp4] [--speed N]';
const [sub, ...args] = process.argv.slice(2);
const usage = (msg = USAGE) => {
  console.error(msg);
  process.exit(2);
};
const fail = (msg) => {
  console.error(`yt cast video: ${msg}`);
  process.exit(1);
};
if (sub !== 'video') usage();
const opt = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const from = opt('--from');
const to = opt('--to');
const outArg = opt('--out');
const all = args.includes('--all');
if (all) args.splice(args.indexOf('--all'), 1);
const speedArg = opt('--speed') ?? '1';
const speed = Number(speedArg);
if (!/^\d+(\.\d+)?$/.test(speedArg) || !(speed > 0)) usage('yt cast video: --speed takes a positive number, like 2 or 0.5');
if (args.length !== 1) usage();

let root = null;
try {
  root = resolveProjectRoot({ cwd: process.cwd(), env: process.env });
} catch {}
const { config, errors } = loadConfig(root);
if (errors.length) fail(errors.join('\n'));
const input = path.resolve(args[0]);
if (!fs.existsSync(input)) fail(`no cast at ${input}`);
// a render is a heavy job: it would make a running recording stutter
if (root && isRecording(config, root)) fail('OBS is recording; a render would make the recording stutter. Run it after yt rec stop.');
const plan = renderPlan(lengthOf(parseCast(fs.readFileSync(input, 'utf8'))), { from, to, all }, config.cast.maxRenderSec);
if (!plan.ok) usage(`yt cast video: ${plan.error}`);
for (const tool of ['agg', 'ffmpeg']) {
  if (spawnSync('which', [tool]).status !== 0) fail(`${tool} not installed (brew install ${tool})`);
}

const cast = parseCast(fs.readFileSync(input, 'utf8'));
const a = toOffset(cast.header, from) ?? 0;
const b = toOffset(cast.header, to) ?? Infinity;
if (b <= a) fail(`--to (${b}s) must come after --from (${a}s)`);
const clip = cleanForRender(cutCast(cast, Math.max(0, a), b));
if (!clip.events.length) fail('no output in that window');

const cut = from || to ? `-${String(from ?? 'start').replaceAll(':', '')}-${String(to ?? 'end').replaceAll(':', '')}` : '';
const name = `${path.basename(input).replace(/\.cast$/, '')}${cut}.mp4`;
// in a video folder the render goes to the video's output, never next to the raw cast
const out = path.resolve(outArg ?? (root ? path.join(config.paths.output, 'casts', name) : path.join(path.dirname(input), name)));
const inRaw = (p) => root && (config.paths.raw ?? ['raw', 'casts', 'voice']).some((d) => {
  const rel = path.relative(path.resolve(root, d), p);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
});
if (out === input || inRaw(out)) fail(`${out} is in a raw folder (${(config.paths.raw ?? []).join(', ')}): raw recordings and casts are never written over. Pick another --out.`);
fs.mkdirSync(path.dirname(out), { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yt-cast-'));
try {
  fs.writeFileSync(path.join(tmp, 'clip.cast'), serializeCast(clip));
  const agg = spawnSync('agg', aggArgs(config.cast, { speed, input: path.join(tmp, 'clip.cast'), output: path.join(tmp, 'clip.gif') }), { encoding: 'utf8' });
  if (agg.status !== 0) fail(`agg failed: ${(agg.stderr || '').trim().split('\n').pop()}`);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(tmp, 'clip.gif'), '-vf', `fps=${config.cast.fps},scale=trunc(iw/2)*2:trunc(ih/2)*2`,
    '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-crf', String(config.cast.crf), '-movflags', '+faststart', out]);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
const startedAt = new Date(clip.header.timestamp * 1000).toLocaleTimeString('en-GB');
console.log(`yt cast video: ${out}\n  ${lengthOf(clip).toFixed(1)} s of terminal from ${startedAt}${speed !== 1 ? `, ${speed}x` : ''}`);
