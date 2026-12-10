// yt cut lint: a beat whose `dur` looks like timeline seconds. `dur` is SOURCE seconds (the clip's own time); a beat at
// speed 0.5 shows twice as long on the timeline. Writing the wanted timeline length into `dur` makes the beat run past
// what was meant (ai-vs-ai-rts, round 3 beats 79/80 and 97/98, three times: dur written as timeline seconds at speed
// 0.29 to 0.6). Two checks, settings in qa.durScale (provisional):
//   dur-past-source   (problem) in + dur is longer than the source file, so the clip asks for media that is not there
//   dur-vs-voice      (warning) the beat's own voice line is read in about `words / wpm` seconds; a beat at a speed other than 1
//                     whose timeline length (dur / speed) is more than `ratio` times that, and more than `slackSec` longer,
//                     or shorter by the same measure when sped up, was most likely given timeline seconds as dur
// A beat with no voice line, a placeholder, a beat marked ownSound or one with no speed change is left alone.

const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length

/**
 * raw: the cut list as written. read: readCut(raw) (beats with inSec, durSec, speed, src), or null when it is broken.
 * fileSec(path): the length of a media file in seconds, or null. where(i): the beat's place text (rawPlacer).
 * th: qa.durScale { ratio, slackSec, wpm }. Returns { problems, warnings }.
 */
export function durScaleChecks(raw, read, { fileSec = () => null, where, th, wpm = 165 }) {
  const problems = [];
  const warnings = [];
  if (!read) return { problems, warnings };
  const rate = th.wpm ?? wpm;
  const rawBeats = Array.isArray(raw?.beats) ? raw.beats : [];
  // read.beats skips nothing, so index i is the raw beat i
  read.beats.forEach((b, i) => {
    if (b.kind !== 'clip') return;
    const len = read.media?.[b.src] ? fileSec(read.media[b.src]) : null;
    if (len && b.inSec + b.durSec > len + 1 / read.fps + 1e-6) {
      problems.push(`${where(i)}: in ${b.inSec.toFixed(1)} s plus dur ${b.durSec.toFixed(1)} s runs to ${(b.inSec + b.durSec).toFixed(1)} s, past the end of ${b.src} (${len.toFixed(1)} s). dur is source seconds: at speed ${b.speed ?? 1} it shows ${(b.durSec / (b.speed ?? 1)).toFixed(1)} s on the timeline`);
    }
    const speed = b.speed ?? 1;
    const voice = rawBeats[i]?.voice;
    if (Math.abs(speed - 1) < 0.05 || !voice || rawBeats[i]?.ownSound) return;
    const speech = (words(voice) / rate) * 60;
    const timeline = b.durSec / speed;
    if (timeline > speech * th.ratio && timeline - speech > th.slackSec) {
      warnings.push(`${where(i)}: dur ${b.durSec} s at speed ${speed} runs ${timeline.toFixed(1)} s on the timeline but its voice line reads in about ${speech.toFixed(1)} s. dur is source seconds (timeline = dur / speed): if ${timeline.toFixed(1)} s was not meant, dur should be about ${(speech * speed).toFixed(1)} s`);
    } else if (speech > timeline * th.ratio && speech - timeline > th.slackSec) {
      warnings.push(`${where(i)}: dur ${b.durSec} s at speed ${speed} runs ${timeline.toFixed(1)} s on the timeline but its voice line reads in about ${speech.toFixed(1)} s. dur is source seconds (timeline = dur / speed): the clip is much shorter than its line`);
    }
  });
  return { problems, warnings };
}
