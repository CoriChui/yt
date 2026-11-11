// The ffmpeg and whisper-cli arguments of yt audio, built from the video's config ("audio" in
// config/defaults.json), and where its outputs may go. Pure: nothing here runs or touches a file.
import path from 'node:path';

import { expandHome } from '../../core/lib/project.mjs';
import { fixFilter, measureFilter } from './loudness.mjs';

// whisper.cpp reads 16 kHz mono 16-bit wav
const WHISPER_INPUT = ['-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le'];
const wavCodec = (out) => (/\.wav$/i.test(out) ? ['-c:a', 'pcm_s24le'] : []);

/** The gentle voice chain: config audio.cleanup in order, then audio.deess when asked. */
export function cleanupArgs(input, out, audio, { deess = false } = {}) {
  const chain = [...audio.cleanup, ...(deess ? [audio.deess] : [])].join(',');
  return ['-hide_banner', '-nostats', '-y', '-i', input, '-af', chain, ...wavCodec(out), out];
}

/** The recording as whisper.cpp wants it. */
export const whisperInputArgs = (input, wav) => ['-hide_banner', '-loglevel', 'error', '-y', '-i', input, ...WHISPER_INPUT, wav];

/** True when audio.wordTiming.dtw asks for DTW word times. */
export const dtwOn = (audio) => audio.wordTiming?.dtw === true;

/** whisper-cli with full JSON output (-ojf) to <outBase>.json. terms: glossary words for the prompt. */
export function whisperArgs(wav, outBase, audio, { model = modelPath(audio), terms = [] } = {}) {
  const args = ['-m', model, '-f', wav, '-l', audio.language, '-ojf', '-of', outBase, '-np'];
  // DTW word times: one word per segment (-ml 1 -sow); -nfa because whisper gives no DTW times with flash attention on
  if (dtwOn(audio)) args.push('-dtw', audio.wordTiming.preset ?? 'large.v3.turbo', '-nfa', '-ml', '1', '-sow');
  if (terms.length) args.push('--prompt', `Glossary: ${terms.join(', ')}.`);
  return args;
}

/** First loudness pass: measure only. */
export const measureArgs = (file, audio) => ['-hide_banner', '-nostats', '-i', file, '-af', measureFilter(audio.targetLufs, audio.peakDbtp, audio.lra), '-f', 'null', '-'];

/** Second pass: one fixed gain from the measurement, at the configured rate. */
export const fixArgs = (input, m, out, audio) => ['-hide_banner', '-nostats', '-y', '-i', input, '-af', fixFilter(m, audio.targetLufs, audio.peakDbtp, audio.lra, audio.peakMargin ?? 0.5), '-ar', String(audio.rate), ...wavCodec(out), out];

export const modelPath = (audio, root = null) => {
  const p = expandHome(audio.model);
  return root ? path.resolve(root, p) : p;
};

/** Every output of yt audio goes here. */
export const audioDir = (config) => path.join(config.paths.output, 'audio');

/**
 * Why a file may not be written, or null. Nothing is written into a raw folder of the video
 * (config paths.raw: raw, casts, voice): the recordings there are never overwritten.
 */
export function outputProblem(file, { root, config }) {
  const target = path.resolve(root, file);
  for (const dir of config.paths?.raw ?? []) {
    const raw = path.resolve(root, dir);
    if (target === raw || target.startsWith(raw + path.sep)) return `${target} is inside ${dir}/, a raw folder; yt audio never writes there (outputs go to <output>/audio)`;
  }
  return null;
}
