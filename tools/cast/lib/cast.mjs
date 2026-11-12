// Asciicast v3 helpers: read, cut a time window, clean up for rendering.
// v3 lines after the header are [interval, code, data], interval = seconds since the previous event.
import fs from 'node:fs';
import path from 'node:path';

export function parseCast(text) {
  const lines = text.split('\n').filter(Boolean);
  const header = JSON.parse(lines[0]);
  if (header.version !== 3) throw new Error(`asciicast version ${header.version}, expected 3`);
  return { header, events: lines.slice(1).map((l) => JSON.parse(l)) };
}

export function serializeCast({ header, events }) {
  return [JSON.stringify(header), ...events.map((e) => JSON.stringify(e))].join('\n') + '\n';
}

/** Seconds since the cast started for "HH:MM[:SS]" (local time on the cast's day) or a plain number. */
export function toOffset(header, value) {
  if (value === undefined || value === null) return null;
  if (!String(value).includes(':')) return Number(value);
  const [h, m, s = 0] = String(value).split(':').map(Number);
  const start = new Date(header.timestamp * 1000);
  const at = new Date(start);
  at.setHours(h, m, s, 0);
  return (at.getTime() - start.getTime()) / 1000;
}

/**
 * Keeps the screen as it was at `from` (everything before is replayed at once) and the events up to
 * `to`. The new header's timestamp is the wall time of `from`.
 */
export function cutCast({ header, events }, from = 0, to = Infinity) {
  let t = 0;
  let last = 0;
  const out = [];
  for (const [interval, code, data] of events) {
    t += interval;
    if (t > to) break;
    if (t < from) {
      out.push([0, code, data]);
    } else {
      out.push([Number((t - Math.max(from, last)).toFixed(6)), code, data]);
      last = t;
    }
  }
  return { header: { ...header, timestamp: header.timestamp + Math.max(0, from) }, events: out };
}

// Sequences the shell and terminal integrations fill with user@host, file://host/path or folders: OSC 0, 1
// and 2 (window and icon title), 6 and 7 (document and working folder), 1337 CurrentDir= and RemoteHost=
// (iTerm2), and 633 (VS Code shell integration: Cwd=, the command line, marks). Ended by BEL or ST, or cut off
// by the next ESC (a terminal drops an unfinished one there; the ESC itself starts the next sequence).
export const TITLE_OSC = /\x1b\](?:[01267]|633|1337(?=;(?:CurrentDir|RemoteHost)=));[^\x07\x1b]*(?:\x07|\x1b\\|(?=\x1b))/g;
// an unfinished OSC at the end of an event: held for the next one (the shell's write can be split anywhere)
const OSC_START = /\x1b(?:\][0-9]*(?:;[^\x07\x1b]*)?\x1b?)?$/;

/**
 * Terminal output without the title, folder and host sequences (TITLE_OSC): the user, host and paths never
 * reach a render. A sequence split across events is dropped whole; the events keep their times.
 */
export function dropTitles(cast) {
  let held = '';
  const events = cast.events.map(([i, code, data]) => {
    if (code !== 'o') return [i, code, data];
    let s = (held + data).replace(TITLE_OSC, '');
    const tail = OSC_START.exec(s);
    held = tail ? tail[0] : '';
    if (tail) s = s.slice(0, tail.index);
    return [i, code, s];
  });
  return { header: cast.header, events };
}

/** dropTitles, and no-break spaces as plain spaces in output (fallback fonts draw them as glyphs). */
export function cleanForRender(cast) {
  const { header, events } = dropTitles(cast);
  return { header, events: events.map(([i, code, data]) => [i, code, code === 'o' ? data.replaceAll('\u00a0', ' ') : data]) };
}

/** A path with symlinks in its existing part resolved (/var and /private/var are the same folder). */
function realish(p) {
  const rest = [];
  let d = path.resolve(p);
  while (!fs.existsSync(d) && path.dirname(d) !== d) {
    rest.unshift(path.basename(d));
    d = path.dirname(d);
  }
  return path.join(fs.realpathSync(d), ...rest);
}

/** Whether `p` is in one of the video's raw folders (casts/, raw/, voice/ and the video's own list). */
export function inRawFolder(root, rawDirs, p) {
  if (!root) return false;
  const target = realish(p);
  return (rawDirs ?? ['raw', 'casts', 'voice']).some((d) => {
    const rel = path.relative(realish(path.resolve(root, d)), target);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  });
}

export function lengthOf({ events }) {
  return events.reduce((t, [i]) => t + i, 0);
}
