// speed-note: a beat whose speed yt audio tighten or retime set (cut list `speedBy`) and that plays well off normal speed.
// Game footage sped up looks different, and slowed down shows less each second, so a reviewer and the honesty pass are told.
// Beats: { n, speed, speedBy }. The limits are qa.speedNote (below 0.9, above 1.1). An info note, never an error.
import { DEFAULT_QA } from './qa-config.mjs';

export function checkSpeedNotes(beats, th = DEFAULT_QA.speedNote) {
  const out = [];
  for (const b of beats) {
    const speed = b.speed ?? 1;
    if (!b.speedBy || !(speed > th.above || speed < th.below)) continue;
    const dir = speed > 1 ? 'faster' : 'slower';
    out.push({ beat: b.n, rule: 'speed-note', severity: 'info', evidence: `beat ${b.n} plays at speed ${speed} (${b.speedBy.by} set it), ${dir} than the recording${speed > 1 ? ': what happens in it looks quicker than it was' : ': less of the recording shows each second'}; say so in the voice or the description if the viewer could take it for real time` });
  }
  return out;
}
