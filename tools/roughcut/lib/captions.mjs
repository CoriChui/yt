// Temporary captions for the timeline: the voiceover script (an .srt, config captions.srt) drawn onto a transparent video as long as the timeline, so it sits on its own
// track above the picture and lines up to the frame. Resolve's subtitle import can't be placed
// from a script (it lands after the last clip), so the captions travel as a picture instead.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { capThreads } from '../../core/lib/ffthreads.mjs';
import { fileURLToPath } from 'node:url';

import { blockBeats, textOf } from '../../motion/lib/short-block.mjs';
import { shortTiming } from '../../motion/lib/short-props.mjs';
import { hasWordSlotPieces, styleOf } from '../../motion/lib/short-style.mjs';
import { motionListFor } from './shot-beats.mjs';
import { runParallel } from './run-parallel.mjs';

// look: config "captions" { width, height, fps, style }. style is a libass force_style string; libass
// sizes are in a 288-line space (13 is about 49 px on 1080), with a box behind the text for reading
// over footage.

/** ffmpeg filter path escaping for the subtitles filter (':' and '\' and quotes are special). */
const filterPath = (p) => p.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, "\\'");

/** ffmpeg arguments: a transparent ProRes 4444 video of sec seconds with the captions burned in. */
export function captionArgs(srt, out, sec, look) {
  return [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=black@0.0:s=${look.width}x${look.height}:r=${look.fps}:d=${sec.toFixed(3)},format=yuva444p`,
    '-vf', `subtitles='${filterPath(srt)}':force_style='${look.style}':alpha=1`,
    '-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le',
    out,
  ];
}

/** The cache key of one piece: the cues' text and times inside it, its length and the look. */
export function captionKey(srtText, sec, look) {
  return crypto.createHash('sha256').update(`${look.style}|${look.width}x${look.height}@${look.fps}|${sec.toFixed(3)}|${srtText}`).digest('hex').slice(0, 16);
}

/** The cues of an srt: [{ start, end, text }] in seconds. */
export function parseSrt(text) {
  const time = (t) => { const m = /(\d+):(\d+):(\d+)[,.](\d+)/.exec(t); return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4].padEnd(3, '0').slice(0, 3) / 1000; };
  const cues = [];
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, b] = lines[i].split('-->');
    cues.push({ start: time(a), end: time(b), text: lines.slice(i + 1).join('\n') });
  }
  return cues;
}

const stamp = (sec) => {
  const ms = Math.round(sec * 1000);
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
const srtOf = (cues) => cues.map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.end)}\n${c.text}\n`).join('\n');

export const CHUNK_SEC = 30;

/**
 * The overlay split into pieces of chunkSec seconds (whole frames, the last one shorter): [{ start, sec, frames, cues, key }].
 * Each piece's cues are cut at its edges and timed from its own start, and its key is those cues, its length and the look,
 * never an absolute time, so a change in one place leaves every other piece's key alone.
 */
export function chunkPlan(cues, sec, look, chunkSec = CHUNK_SEC) {
  const total = Math.max(1, Math.ceil(sec * look.fps - 1e-6));
  const per = Math.max(1, Math.round(chunkSec * look.fps));
  const plan = [];
  for (let f = 0; f < total; f += per) {
    const frames = Math.min(per, total - f);
    const start = f / look.fps;
    const len = frames / look.fps;
    const mine = cues
      .filter((c) => c.end > start + 1e-6 && c.start < start + len - 1e-6)
      .map((c) => ({ start: +(Math.max(c.start, start) - start).toFixed(3), end: +(Math.min(c.end, start + len) - start).toFixed(3), text: c.text }));
    plan.push({ start, sec: len, frames, cues: mine, key: captionKey(srtOf(mine), len, look) });
  }
  return plan;
}

/**
 * Renders (or reuses) the caption overlay for srt as out (default: next to it, <name>-overlay.mov), in chunks: each piece
 * of the timeline is its own file under <out>.chunks/<key>.mov, only the pieces with new cues are drawn (side by side),
 * and the pieces are joined without re-encoding. The picture is the same as one render.
 * Returns { file, sec, width, height, fps, fresh, chunks, rendered }.
 */
export function captionOverlay(srt, sec, look, out = srt.replace(/\.srt$/i, '') + '-overlay.mov', { chunkSec = CHUNK_SEC, parallel = 4 } = {}) {
  const plan = chunkPlan(parseSrt(fs.readFileSync(srt, 'utf8')), sec, look, chunkSec);
  const key = captionKey(plan.map((c) => c.key).join(','), sec, look);
  const keyFile = `${out}.key`;
  const info = { file: out, sec, width: look.width, height: look.height, fps: look.fps, chunks: plan.length };
  if (fs.existsSync(out) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === key) return { ...info, fresh: false, rendered: 0 };
  const dir = `${out}.chunks`;
  fs.mkdirSync(dir, { recursive: true }); // a video with no output yet has no folder for it
  const file = (c) => path.join(dir, `${c.key}.mov`);
  const todo = [...new Map(plan.filter((c) => !fs.existsSync(file(c))).map((c) => [c.key, c])).values()];
  const jobs = todo.map((c) => {
    const chunkSrt = path.join(dir, `${c.key}.srt`);
    fs.writeFileSync(chunkSrt, srtOf(c.cues));
    // pts below d: half a frame short of the length keeps exactly c.frames frames
    return { cmd: 'ffmpeg', args: capThreads(captionArgs(chunkSrt, path.join(dir, `${c.key}.part.mov`), c.sec - 0.5 / look.fps, look)) };
  });
  const results = runParallel(jobs, parallel);
  results.forEach((r, i) => {
    const c = todo[i];
    fs.rmSync(path.join(dir, `${c.key}.srt`), { force: true });
    if (r.status !== 0) throw new Error(`ffmpeg (captions): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
    fs.renameSync(path.join(dir, `${c.key}.part.mov`), file(c));
  });
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, plan.map((c) => `file '${file(c).replace(/'/g, "'\\''")}'`).join('\n') + '\n');
  const part = out.replace(/\.mov$/, '.part.mov');
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', part], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (captions join): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(part, out);
  fs.writeFileSync(keyFile, key);
  // pieces no plan uses any more
  const keep = new Set(plan.map((c) => `${c.key}.mov`).concat('list.txt'));
  for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.rmSync(path.join(dir, f), { force: true });
  return { ...info, fresh: true, rendered: todo.length };
}

// ---- a Short's captions: word chunks drawn by the HyperFrames Captions scene in the video's own shorts.style ----

const here = path.dirname(fileURLToPath(import.meta.url));
const CAPTION_SCENE = [
  path.join(here, '..', '..', 'motion', 'hf', 'Captions', 'scene.mjs'),
  path.join(here, '..', '..', 'motion', 'lib', 'captions-layout.mjs'),
  path.join(here, '..', '..', 'motion', 'hf', '_shorts', 'page.mjs'),
];
// the text block's code, hashed only when the block is on, so no other Short's overlay key moves
const BLOCK_SCENE = [
  path.join(here, '..', '..', 'motion', 'hf', '_shorts', 'block.mjs'),
  path.join(here, '..', '..', 'motion', 'lib', 'short-block.mjs'),
];

/**
 * What the Captions scene draws for a Short: { props, width, height, fps }. The look is the video's shorts.style (no style
 * throws the NO_STYLE sentence), the place the kit's word slot, under the spine when the Short shot has one (opts.spine).
 */
export function shortCaptionSpec(cues, config, { spine = false, typed = false, block = null } = {}) {
  const t = config.timeline;
  const s = config.shorts;
  const style = styleOf(config);
  // the text block draws the spoken chunks and the word bar from the words' own times, not the cues
  const text = block && textOf(style) ? { block, ...(config.motionStyle ? { motionStyle: config.motionStyle } : {}) } : {};
  return {
    props: { cues, style, kit: s.kit, safe: s.safeBox, spine: !!spine, ...(typed ? { typed: true } : {}), format: { width: t.width, height: t.height, fps: t.fps }, ...text },
    width: t.width, height: t.height, fps: t.fps,
  };
}

/**
 * The beats the text block reads for a Short's overlay (lib/short-block.mjs blockBeats: each beat's timeline span and the
 * Short shot's type lines as its key phrases), or null when the style does not use the block. raw: the Short's cut list.
 */
export function shortBlock(cutFile, root, config, raw = JSON.parse(fs.readFileSync(cutFile, 'utf8'))) {
  if (!textOf(config.shorts?.style)) return null;
  const short = (motionListFor(cutFile, root)?.list?.shots ?? []).find((sh) => sh.composition === 'Short');
  return { beats: blockBeats(shortTiming(raw, raw.fps ?? config.timeline.fps), short?.props?.beats ?? {}) };
}

/** What a Short's overlay is placed by: { spine, typed, block } (block null unless the style uses the text block). */
export const shortCaptionOpts = (cutFile, root, config, raw) => ({ spine: shortSpine(cutFile, root), typed: shortTyped(cutFile, root), block: shortBlock(cutFile, root, config, raw) });

/** Whether the Short shot of a Short's motion list draws a spine (the captions then sit under it). */
export function shortSpine(cutFile, root) {
  const shots = motionListFor(cutFile, root)?.list?.shots ?? [];
  return shots.some((sh) => sh.composition === 'Short' && sh.props?.spine);
}

/** Whether the Short shot of a Short's motion list has a type column or counter (the captions then sit in the caption slot). */
export function shortTyped(cutFile, root) {
  return hasWordSlotPieces((motionListFor(cutFile, root)?.list?.shots ?? []).find((sh) => sh.composition === 'Short'))
}

/** The cache key of a Short's caption overlay: the cues, the length, the style, the kit, the spine and the scene code. */
export function shortCaptionKey(jsonText, sec, spec) {
  const p = spec.props;
  const code = [...CAPTION_SCENE, ...(p.block ? BLOCK_SCENE : [])].map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const block = p.block ? [{ beats: p.block.beats, motionStyle: p.motionStyle ?? null }] : [];
  return crypto.createHash('sha256').update(JSON.stringify([jsonText, sec.toFixed(3), p.style, p.kit, p.spine, ...(p.typed ? [true] : []), p.format, code, ...block])).digest('hex').slice(0, 16);
}

/**
 * Renders (or reuses) a Short's caption overlay from its captions.json (yt audio captions) as a transparent ProRes 4444
 * video of `sec` seconds: { file, sec, width, height, fps, fresh }, like captionOverlay. The HyperFrames engine draws it
 * (tools/motion/captions-render.mjs), in the video's own style. opts { spine, typed } as shortCaptionSpec.
 */
export function shortCaptionOverlay(jsonFile, sec, config, out, opts = {}) {
  const text = fs.readFileSync(jsonFile, 'utf8');
  const json = JSON.parse(text);
  const spec = shortCaptionSpec(json.cues ?? [], config, { ...opts, block: opts.block ? { ...opts.block, words: json.words ?? [] } : null });
  const key = shortCaptionKey(text, sec, spec);
  const keyFile = `${out}.key`;
  const info = { file: out, sec, width: spec.width, height: spec.height, fps: spec.fps };
  if (fs.existsSync(out) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === key) return { ...info, fresh: false };
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const specFile = `${out}.spec.json`;
  fs.writeFileSync(specFile, JSON.stringify({ ...spec, seconds: +sec.toFixed(3), out }));
  const r = spawnSync(process.execPath, [path.join(here, '..', '..', 'motion', 'captions-render.mjs'), specFile], { encoding: 'utf8' });
  fs.rmSync(specFile, { force: true });
  if (r.status !== 0) throw new Error(`the Short's captions overlay did not render: ${(r.stderr || r.stdout || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.writeFileSync(keyFile, key);
  return { ...info, fresh: true };
}
