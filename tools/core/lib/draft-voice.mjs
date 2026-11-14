// A temporary computer voice (made for the storyboard draft and the voice-to-picture check) must never reach a
// final. One test, shared by the QA gate (rule draft-voice-in-final) and yt doctor. It reads three things:
// voice.file pointing at a draft file, a preview the gate reads that has a .draft-voice.json marker next to it,
// and a draft file the cut list names as a file (media, sound cues, voice.file).
import fs from 'node:fs';
import path from 'node:path';

import { expandHome } from './project.mjs';

// the files a draft voice leaves in <output>/audio: draft-sb-voice-*.wav (storyboard draft), draft-voice.* (audio picture --draft),
// draft-guide-* (the booth's guide readings, a local voice model reading a line for the owner to hear)
const DRAFT_NAME = /^draft-(sb-voice-|voice\.|guide-)/;
const isDraftFile = (p) => DRAFT_NAME.test(path.basename(String(p)));

/** Problems that say a draft voice is in the final: a list of plain sentences, empty when clean. */
export function draftVoiceProblems({ config, root, raw = null, previews = [] }) {
  const out = [];
  const voice = config.voice?.file ? path.resolve(root ?? '.', expandHome(config.voice.file)) : null;
  const audioDir = config.paths?.output ? path.resolve(config.paths.output, 'audio') : null;
  if (voice) {
    const inAudio = audioDir && path.dirname(voice) === audioDir && path.basename(voice).startsWith('draft-');
    if (isDraftFile(voice) || inAudio) out.push(`voice.file is a draft voice (${path.basename(voice)}), not the recording: point voice.file at the recorded voice`);
  }
  for (const p of previews) {
    try {
      if (JSON.parse(fs.readFileSync(`${p}.draft-voice.json`, 'utf8')).draftVoice === true) out.push(`${path.basename(p)} was made with a draft voice: build the preview again without a voice override`);
    } catch { /* no marker, or one that cannot be read: not a draft */ }
  }
  // only the keys that name a file: a label, voice line or note that mentions the name is text, and must never
  // block a build (the timeline step refuses this on every build, with no waiver)
  if (raw) {
    const hit = cutFiles(raw).find(isDraftFile);
    if (hit) out.push(`the cut list names a draft voice file (${path.basename(hit)})`);
  }
  return out;
}

// the file paths a cut list names: media values, sound cue files and a voice.file
function cutFiles(raw) {
  const files = [];
  if (raw.media && typeof raw.media === 'object') files.push(...Object.values(raw.media));
  if (Array.isArray(raw.sfx)) files.push(...raw.sfx.map((c) => c?.file));
  if (raw.voice && typeof raw.voice === 'object') files.push(raw.voice.file);
  return files.filter((f) => typeof f === 'string' && f);
}
