// Temporary captions for the timeline: the voiceover script (an .srt, config captions.srt) drawn onto a transparent video as long as the timeline, so it sits on its own
// track above the picture and lines up to the frame. Resolve's subtitle import can't be placed
// from a script (it lands after the last clip), so the captions travel as a picture instead.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { capThreads } from '../../core/lib/ffthreads.mjs';
import { fileURLToPath } from 'node:url';

import { hasWordSlotPieces, styleOf } from '../../motion/lib/short-style.mjs';
import { motionListFor } from './shot-beats.mjs';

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

/** The cache key: the captions' text and timing, the length and the look. */
export function captionKey(srtText, sec, look) {
  return crypto.createHash('sha256').update(`${look.style}|${look.width}x${look.height}@${look.fps}|${sec.toFixed(3)}|${srtText}`).digest('hex').slice(0, 16);
}

/**
 * Renders (or reuses) the caption overlay for srt as out (default: next to it, <name>-overlay.mov).
 * Returns { file, sec, width, height, fps, fresh }.
 */
export function captionOverlay(srt, sec, look, out = srt.replace(/\.srt$/i, '') + '-overlay.mov') {
  const key = captionKey(fs.readFileSync(srt, 'utf8'), sec, look);
  const keyFile = `${out}.key`;
  const info = { file: out, sec, width: look.width, height: look.height, fps: look.fps };
  if (fs.existsSync(out) && fs.existsSync(keyFile) && fs.readFileSync(keyFile, 'utf8') === key) return { ...info, fresh: false };
  const part = out.replace(/\.mov$/, '.part.mov');
  fs.mkdirSync(path.dirname(out), { recursive: true }); // a video with no output yet has no folder for it
  const r = spawnSync('ffmpeg', capThreads(captionArgs(srt, part, sec, look)), { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg (captions): ${(r.stderr || '').trim().split('\n').slice(-3).join('\n')}`);
  fs.renameSync(part, out);
  fs.writeFileSync(keyFile, key);
  return { ...info, fresh: true };
}

// ---- a Short's captions: word chunks drawn by the HyperFrames Captions scene in the video's own shorts.style ----

const here = path.dirname(fileURLToPath(import.meta.url));
const CAPTION_SCENE = [
  path.join(here, '..', '..', 'motion', 'hf', 'Captions', 'scene.mjs'),
  path.join(here, '..', '..', 'motion', 'lib', 'captions-layout.mjs'),
  path.join(here, '..', '..', 'motion', 'hf', '_shorts', 'page.mjs'),
];

/**
 * What the Captions scene draws for a Short: { props, width, height, fps }. The look is the video's shorts.style (no style
 * throws the NO_STYLE sentence), the place the kit's word slot, under the spine when the Short shot has one (opts.spine).
 */
export function shortCaptionSpec(cues, config, { spine = false, typed = false } = {}) {
  const t = config.timeline;
  const s = config.shorts;
  return {
    props: { cues, style: styleOf(config), kit: s.kit, safe: s.safeBox, spine: !!spine, ...(typed ? { typed: true } : {}), format: { width: t.width, height: t.height, fps: t.fps } },
    width: t.width, height: t.height, fps: t.fps,
  };
}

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
  const code = CAPTION_SCENE.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  const p = spec.props;
  return crypto.createHash('sha256').update(JSON.stringify([jsonText, sec.toFixed(3), p.style, p.kit, p.spine, ...(p.typed ? [true] : []), p.format, code])).digest('hex').slice(0, 16);
}

/**
 * Renders (or reuses) a Short's caption overlay from its captions.json (yt audio captions) as a transparent ProRes 4444
 * video of `sec` seconds: { file, sec, width, height, fps, fresh }, like captionOverlay. The HyperFrames engine draws it
 * (tools/motion/captions-render.mjs), in the video's own style. opts { spine, typed } as shortCaptionSpec.
 */
export function shortCaptionOverlay(jsonFile, sec, config, out, opts = {}) {
  const text = fs.readFileSync(jsonFile, 'utf8');
  const spec = shortCaptionSpec(JSON.parse(text).cues ?? [], config, opts);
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
