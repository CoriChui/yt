// Chapters by the platform's rules: the first at 0:00, at least 3, each at least 10 s, in order, none
// after the video ends. The lines
// come from the cut's scenes at their timeline times (the same clock as every other report), named after the
// scene without its code ("S02 The build" -> "The build"; a bare "S03" takes its first beat's label).
import { readCut } from '../../roughcut/lib/cut.mjs';
import { fmtTimeline, timelineStarts } from '../../roughcut/lib/timeline.mjs';

export const MIN_CHAPTERS = 3;
export const MIN_CHAPTER_SEC = 10;

/** Whole seconds as the platform writes a chapter time: m:ss, or h:mm:ss past an hour. */
export function fmtChapter(sec) {
  const s = Math.floor(sec + 1e-6);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** "1:12 Title" -> { sec, title }, or null when the line does not start with a time. */
export function parseChapter(line) {
  const m = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s+(.+?)\s*$/.exec(String(line ?? ''));
  if (!m) return null;
  return { sec: Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]), title: m[4] };
}

const named = (k, c) => `chapter ${k + 1} "${c.title}" at ${fmtChapter(c.sec)}`;

/** Problems with chapter lines for a video totalSec long: [] when the platform will show them. */
export function chapterProblems(lines, totalSec) {
  const out = [];
  const parsed = [];
  lines.forEach((l, k) => {
    const c = parseChapter(l);
    if (!c) out.push(`chapter line ${k + 1} "${l}" does not start with a time (m:ss Title)`);
    else parsed.push(c);
  });
  if (out.length) return out;
  if (parsed.length < MIN_CHAPTERS) out.push(`${parsed.length} chapters; the platform needs at least ${MIN_CHAPTERS}`);
  if (parsed.length && parsed[0].sec !== 0) out.push(`the first chapter must start at 0:00, it starts at ${fmtChapter(parsed[0].sec)}`);
  parsed.forEach((c, k) => {
    if (k && c.sec <= parsed[k - 1].sec) {
      out.push(`${named(k, c)} starts before the one above it`);
      return;
    }
    if (c.sec >= totalSec) {
      out.push(`${named(k, c)} starts after the video ends at ${fmtChapter(totalSec)}`);
      return;
    }
    const end = k + 1 < parsed.length ? parsed[k + 1].sec : totalSec;
    if (end > c.sec && end - c.sec < MIN_CHAPTER_SEC) out.push(`${named(k, c)} is ${Math.round(end - c.sec)} s long; the platform needs at least ${MIN_CHAPTER_SEC} s: merge the scene or give it more time`);
  });
  return out;
}

const titleOf = (scene, firstLabel) => String(scene ?? '').replace(/^S\d+\b[\s:.-]*/i, '').trim() || String(firstLabel ?? '').trim();

/** { lines: ['0:00 Hook', ...], chapters: [{ sec, title, start }], totalSec, problems } from the cut's scenes. */
export function chaptersFromCut(raw, { config = null } = {}) {
  const starts = timelineStarts(readCut(raw, { config }));
  const chapters = [];
  raw.beats.forEach((b, i) => {
    const scene = b.scene ?? '';
    if (i && scene === (raw.beats[i - 1].scene ?? '')) return;
    chapters.push({ sec: Math.round(starts[i].start), start: starts[i].start, title: titleOf(scene, b.label), at: fmtTimeline(starts[i].start) });
  });
  const totalSec = starts.at(-1)?.end ?? 0;
  const lines = chapters.map((c) => `${fmtChapter(c.sec)} ${c.title}`);
  return { lines, chapters, totalSec, problems: chapterProblems(lines, totalSec) };
}
