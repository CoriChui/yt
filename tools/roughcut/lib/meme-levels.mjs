// Meme clip beats in the preview: each is held memes.maxBelowVoiceDb under the voice's peak.
// A meme cue (a sound) is held the same way inside sfxBed; this file does the clip beats.
import { peakDb } from '../../audio/lib/sfx.mjs';
import { memeSettings } from '../../meme/lib/py.mjs';

/**
 * The dB gain for each meme clip beat of a cut read by readCut: { gains: { [beatIndex]: dB }, notes }.
 * Only a clip beat with a meme id gets a gain: min(0, voicePeak - maxBelowVoiceDb - the clip's peak). A muted clip, a clip with no
 * sound, and a clip that cannot be measured (no audio stream) get none. With no voice (voicePeak not finite) nothing is changed and a note says so.
 * peakOf(file) measures a file in dB (default: ffmpeg volumedetect).
 */
export function memeBeatGains(read, { config, voicePeak, peakOf = peakDb }) {
  const memes = read.beats.map((b, i) => [b, i]).filter(([b]) => b.kind === 'clip' && b.meme !== undefined && !b.mute);
  if (!memes.length) return { gains: {}, notes: [] };
  if (!Number.isFinite(voicePeak)) return { gains: {}, notes: ['no voice to compare the memes with: their levels are as processed, not checked'] };
  const below = memeSettings(config).maxBelowVoiceDb;
  const gains = {};
  const notes = [];
  for (const [b, i] of memes) {
    // a clip with no audio stream cannot be measured (peakDb throws): it has no sound to turn down
    let peak;
    try {
      peak = peakOf(read.media[b.src]);
    } catch (e) {
      notes.push(`beat ${i + 1}${b.label ? ` "${b.label}"` : ''}: meme level not checked (${String(e.message).split('\n')[0]})`);
      continue;
    }
    if (!Number.isFinite(peak)) continue;
    const gain = Math.min(0, voicePeak - below - peak);
    gains[i] = gain;
    if (gain === 0) continue;
    notes.push(`meme ${b.meme} (beat ${i + 1}) turned down ${(-gain).toFixed(1)} dB to stay ${below} dB under the voice (peak ${peak.toFixed(1)} dB)`);
  }
  return { gains, notes };
}
